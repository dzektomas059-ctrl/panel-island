import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AudioState,
  ActiveDownloadState,
  BluetoothDevice,
  CharacterReaction,
  ChatThread,
  ClipboardItem,
  DockCommandPayload,
  DockSnapshotPayload,
  DragShiftResultPayload,
  IslandSettings,
  IslandTabId,
  LauncherShortcut,
  LiveEventCard,
  MediaTrackState,
  NoteFolder,
  ReminderItem,
  SelectionOverlayMode,
  SettingsSectionId,
  ShelfItem,
  SystemControlsState,
  SystemMetrics,
  TimerState,
  WeatherCity,
  WeatherForecast,
} from './types/island';
import { resolveLocale, TRANSLATIONS } from './i18n/translations';
import {
  applyAudioSessionPatch,
  applyControlsOptimisticPatch,
  applySettingsPatch,
  buildDragShiftPreviewResult,
  computeDockTimerRemaining,
  computeIslandHitAndPull,
  DEFAULT_DOCK_WIDGETS,
  formatFileSizeDelta,
  formatUptimeLabel,
  mergeMissingHotkeys,
  mergeUniqueById,
  normalizeDockTheme,
  normalizeDockWidgets,
  resolveActivePillState,
  shallowEqualMedia,
  shallowEqualMetrics,
  shouldHoverOpenIsland,
  shouldScheduleAutoCloseOnDomLeave,
  toggleDockWidget,
  type IslandRect,
} from './lib/pureLogic';
import { bridge, isTauriRuntime } from './lib/bridge';
import { acquireRecordingStreamOrFallback, captureWebDisplayOrFallback } from './lib/webCapture';
import { LiquidEdgeCanvas } from './components/LiquidEdgeCanvas';
import { IslandSurface } from './components/IslandSurface';
import { CollapsedPill } from './components/CollapsedPill';
import { PanelHeader } from './components/PanelHeader';
import { HomeTab } from './components/tabs/HomeTab';
import { ClipboardTab } from './components/tabs/ClipboardTab';
import { ShelfTab } from './components/tabs/ShelfTab';
import { TextTab } from './components/tabs/TextTab';
import { ChatTab } from './components/tabs/ChatTab';
import { NoteTab } from './components/tabs/NoteTab';
import { WeatherTab } from './components/tabs/WeatherTab';
import { ControlsTab } from './components/tabs/ControlsTab';
import { CommandBar } from './components/CommandBar';
import { ScreenOverlay } from './components/ScreenOverlay';
import { WallpaperOverlay } from './components/WallpaperOverlay';
import { SettingsModal } from './components/SettingsModal';
import { BottomDock } from './components/BottomDock';
import { AllWidgetsModal } from './components/dock/AllWidgetsModal';
import { DragShiftOverlay } from './components/DragShiftOverlay';

const DEFAULT_MEDIA: MediaTrackState = {
  id: 'track-idle',
  sourceApp: 'Плеер',
  title: '',
  artist: '',
  coverUrl: '',
  accentColor: '#6E87FF',
  isPlaying: false,
  positionSec: 0,
  durationSec: 0,
  volume: 62,
};

const DEMO_COVER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E11D64"/><stop offset="100%" stop-color="#4C1D95"/></linearGradient></defs><rect width="120" height="120" rx="20" fill="url(#g)"/><circle cx="60" cy="60" r="30" fill="rgba(255,255,255,0.14)"/><circle cx="60" cy="60" r="10" fill="rgba(8,9,12,0.55)"/></svg>'
)}`;

const WEB_DEMO_MEDIA: MediaTrackState = {
  id: 'demo-midnight',
  sourceApp: 'Spotify',
  title: 'Midnight Drive',
  artist: 'Neon Harbor',
  coverUrl: DEMO_COVER_SVG,
  accentColor: '#E11D64',
  isPlaying: false,
  positionSec: 42,
  durationSec: 215,
  volume: 62,
};

const DEFAULT_METRICS: SystemMetrics = {
  cpuPct: 18,
  ramPct: 48,
  ramUsedGb: 7.6,
  ramTotalGb: 16,
  gpuPct: 14,
  netDownMbps: 2.2,
  netUpKbps: 165,
  batteryPct: 82,
  batteryStatus: 'discharging',
  batteryRemainingMin: 245,
  headphoneName: 'WH-1000XM4',
  headphonePct: 80,
  micInUse: false,
  camInUse: false,
  hostname: 'DESKTOP',
};

const FALLBACK_CITY: WeatherCity = {
  id: 'city-moscow',
  name: 'Москва',
  country: 'RU',
  lat: 55.7558,
  lon: 37.6173,
};

const FALLBACK_CONTROLS: SystemControlsState = {
  wifiEnabled: false,
  wifiSsid: '',
  wifiNetworks: [],
  bluetoothEnabled: false,
  bluetoothDevices: [],
  windowsDarkTheme: true,
  vpnConnected: false,
  vpnProvider: 'VPN',
  vpnCountry: '',
  vpnIp: '',
  monitors: [],
};

const FALLBACK_AUDIO: AudioState = {
  masterVolume: 62,
  muted: false,
  micMuted: false,
  activeDeviceId: '',
  devices: [],
  sessions: [],
  inputDevices: [],
  selectedInputId: '',
};

const FALLBACK_SETTINGS: IslandSettings = {
  language: 'ru',
  theme: 'dark',
  accentColor: '#6E87FF',
  scalePct: 100,
  collapsedOpacity: 96,
  expandedOpacity: 98,
  autoStart: false,
  hideInFullscreen: true,
  peekOverFullscreen: false,
  showInCaptures: true,
  gpuAcceleration: true,
  autoHide: false,
  throughMode: false,
  notchMode: false,
  hoverOpenDelayMs: 105,
  showSeconds: false,
  character: 'liquid',
  characterScale: 100,
  keepLiquidEdgeWithCharacter: true,
  holidayMode: 'off',
  holidaySnowOnScreen: false,
  holidayGarland: true,
  musicPillStyle: 'compact',
  lyricsEnabled: true,
  liveEvents: {
    liquid_default: true,
    clock_battery: true,
    music: true,
    system_load: true,
    timer: true,
    privacy_mic_cam: true,
    voice_to_text: true,
    screen_record: true,
    download: true,
    shelf_files: true,
    character: true,
    holiday: true,
  },
  clipboardLimit: 200,
  clipboardRetentionDays: 30,
  clipboardAutoPaste: true,
  clipboardIgnoredApps: ['KeePassXC.exe', '1Password.exe', 'Bitwarden.exe'],
  enabledTabs: ['home', 'clipboard', 'shelf', 'text', 'chat', 'note', 'weather', 'controls'],
  homeShowPlayer: true,
  homeShowVolume: true,
  homeShowActions: true,
  homeShowLauncher: true,
  githubRepo: 'exuupery/island',
  dockTheme: 'midnight',
  dockWidgets: DEFAULT_DOCK_WIDGETS,
  ai: {
    provider: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    hasKey: false,
    proxyUrl: '',
    webMode: 'island',
  },
  stt: {
    provider: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'whisper-large-v3-turbo',
    useAiKey: true,
    hasKey: false,
    language: 'auto',
    autoPaste: true,
  },
  hotkeys: [
    { id: 'toggle_island', action: 'Показать / скрыть остров', keys: 'Ctrl+Alt+Space' },
    { id: 'command_bar', action: 'Командная строка', keys: 'Alt+Space' },
    { id: 'ai_chat', action: 'Чат ИИ', keys: 'Ctrl+Alt+A' },
    { id: 'voice_to_text', action: 'Голос в текст', keys: 'Ctrl+Alt+D' },
    { id: 'clipboard', action: 'История буфера', keys: 'Ctrl+Alt+V' },
    { id: 'screenshot_region', action: 'Скриншот области', keys: 'Ctrl+Alt+S' },
    { id: 'screenshot_full', action: 'Скриншот экрана', keys: 'Ctrl+Alt+Shift+S' },
    { id: 'ocr', action: 'Текст с экрана (OCR)', keys: 'Ctrl+Alt+O' },
    { id: 'qr_scan', action: 'QR-код с экрана', keys: 'Ctrl+Alt+Q' },
    { id: 'color_picker', action: 'Пипетка', keys: 'Ctrl+Alt+C' },
    { id: 'screen_record', action: 'Запись экрана', keys: 'Ctrl+Alt+R' },
    { id: 'plain_paste', action: 'Вставить чистый текст', keys: 'Ctrl+Alt+Shift+V' },
    { id: 'mic_mute', action: 'Микрофон вкл/выкл', keys: 'Ctrl+Alt+M' },
    { id: 'wallpaper_picker', action: 'Сменить обои', keys: 'Ctrl+Alt+W' },
  ],
};

function matchesShortcut(e: KeyboardEvent, bindingStr: string): boolean {
  const parts = bindingStr
    .split('+')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return false;
  const needCtrl = parts.includes('ctrl') || parts.includes('control');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift) return false;

  const keyToken = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta', 'super'].includes(p));
  if (!keyToken) return false;
  if (keyToken === 'space') return e.code === 'Space' || e.key === ' ';
  if (keyToken.length === 1) {
    return e.key.toLowerCase() === keyToken || e.code.toLowerCase() === `key${keyToken}`;
  }
  return e.key.toLowerCase() === keyToken || e.code.toLowerCase() === keyToken;
}

export default function App() {
  const isTauri = isTauriRuntime();
  const isSettingsWindow =
    typeof window !== 'undefined' && window.location.search.includes('window=settings');
  const isDockWindow =
    typeof window !== 'undefined' && window.location.search.includes('window=dock');
  const isAuxiliaryWindow = isSettingsWindow || isDockWindow;
  const initialSectionParam =
    typeof window !== 'undefined'
      ? ((new URLSearchParams(window.location.search).get('section') as SettingsSectionId | null) || 'general')
      : 'general';

  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<IslandTabId>('home');
  const [visitedTabs, setVisitedTabs] = useState<Partial<Record<IslandTabId, boolean>>>({ home: true });
  const [settingsOpen, setSettingsOpen] = useState(isSettingsWindow);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(initialSectionParam);
  const [commandOpen, setCommandOpen] = useState(false);
  const [allWidgetsOpen, setAllWidgetsOpen] = useState(false);
  const [overlayMode, setOverlayMode] = useState<SelectionOverlayMode | null>(null);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [dragshiftPreviewOpen, setDragshiftPreviewOpen] = useState(false);

  const [settings, setSettings] = useState<IslandSettings | null>(null);
  const [controls, setControls] = useState<SystemControlsState | null>(null);
  const [audio, setAudio] = useState<AudioState | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardItem[]>([]);
  const [shelf, setShelf] = useState<ShelfItem[]>([]);
  const [notes, setNotes] = useState<NoteFolder[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [shortcuts, setShortcuts] = useState<LauncherShortcut[]>([]);
  const [cities, setCities] = useState<WeatherCity[]>([]);
  const [activeCity, setActiveCity] = useState<WeatherCity | null>(null);
  const [forecast, setForecast] = useState<WeatherForecast | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<{ id: number; text: string } | null>(null);
  const [osLocale, setOsLocale] = useState<string | undefined>(undefined);
  const [prefersLight, setPrefersLight] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: light)').matches
      : false
  );

  const [textDraft, setTextDraft] = useState('');
  const [media, setMedia] = useState<MediaTrackState>(isTauri ? DEFAULT_MEDIA : WEB_DEMO_MEDIA);
  const [mediaSessions, setMediaSessions] = useState<MediaTrackState[]>([]);
  const [metrics, setMetrics] = useState<SystemMetrics>(DEFAULT_METRICS);
  const [timer, setTimer] = useState<TimerState>({
    label: 'Таймер',
    totalSec: 25 * 60,
    remainingSec: 25 * 60,
    running: false,
    endTimeMs: null,
  });

  const [islandHidden, setIslandHidden] = useState(false);
  const [autoHideAwake, setAutoHideAwake] = useState(false);
  const [reaction, setReaction] = useState<CharacterReaction>('idle');
  const [activeCard, setActiveCard] = useState<LiveEventCard | null>(null);
  const [cardHovered, setCardHovered] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [taskMgrData, setTaskMgrData] = useState<{
    hostname?: string;
    cpuCount?: number;
    memUsedPct?: number;
    totalMemGb?: number;
    uptimeSec?: number;
    processes?: Array<{ pid: number; name: string; cpu: number; mem: number }>;
  } | null>(null);

  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceRms, setVoiceRms] = useState(0);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [screenRecording, setScreenRecording] = useState(false);
  const [screenRecordSec, setScreenRecordSec] = useState(0);
  const [download, setDownload] = useState<ActiveDownloadState>({
    active: false,
    fileName: '',
    downloadedMb: 0,
    totalMb: 0,
    speedMbps: 0,
    progressPct: 0,
  });

  const hoverOpenTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const autoHideSleepTimerRef = useRef<number | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceSecTimerRef = useRef<number | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenTimerRef = useRef<number | null>(null);
  const screenRecordStopExtraRef = useRef<() => void>(() => {});
  const isLightThemeRef = useRef(false);
  const bodyHitRef = useRef<HTMLDivElement | null>(null);
  const pullTargetRef = useRef({ active: false, strength: 0, localX: 120 });
  const wakeSurfaceRef = useRef<() => void>(() => {});
  const dismissedReminderIdsRef = useRef<Set<string>>(new Set());
  const cachedRectRef = useRef<IslandRect | null>(null);
  const isAnimatingRef = useRef(false);
  const pendingMetricsRef = useRef<SystemMetrics | null>(null);
  const pendingMediaRef = useRef<MediaTrackState | null>(null);
  const pendingSessionsRef = useRef<MediaTrackState[] | null>(null);
  const lastControlsFetchRef = useRef<number>(0);
  const lastAudioFetchRef = useRef<number>(0);
  const coverCacheRef = useRef<Map<string, string>>(new Map());
  const processCursorMoveRef = useRef<(x: number, y: number) => void>(() => {});
  const scheduleAutoCloseRef = useRef<() => void>(() => {});
  const scheduleAutoHideSleepRef = useRef<() => void>(() => {});
  const clearTimersRef = useRef<() => void>(() => {});
  const readyNotifiedRef = useRef(false);

  const settingsRef = useRef<IslandSettings | null>(null);
  settingsRef.current = settings;
  const controlsRef = useRef<SystemControlsState | null>(null);
  controlsRef.current = controls;
  const audioRef = useRef<AudioState | null>(null);
  audioRef.current = audio;
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const forecastRef = useRef(forecast);
  forecastRef.current = forecast;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const mediaSessionsRef = useRef(mediaSessions);
  mediaSessionsRef.current = mediaSessions;

  const stateRefs = useRef({
    expanded: false,
    pinned: false,
    islandHidden: false,
    autoHide: false,
    throughMode: false,
    hoverOpenDelayMs: 105,
    scalePct: 100,
    modalOpen: false,
    hasActiveCard: false,
  });
  stateRefs.current = {
    expanded,
    pinned,
    islandHidden,
    autoHide: Boolean(settings?.autoHide),
    throughMode: Boolean(settings?.throughMode),
    hoverOpenDelayMs: settings?.hoverOpenDelayMs ?? 105,
    scalePct: settings?.scalePct ?? 100,
    modalOpen: settingsOpen || commandOpen || allWidgetsOpen || Boolean(overlayMode) || Boolean(taskMgrData) || wallpaperOpen,
    hasActiveCard: Boolean(activeCard),
  };

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  const pushLiveCard = useCallback((card: Omit<LiveEventCard, 'id' | 'createdAt'>) => {
    const full: LiveEventCard = {
      ...card,
      id: `card-${Date.now()}`,
      createdAt: Date.now(),
    };
    setActiveCard(full);
    setCardHovered(false);
    setReaction('attention');
    window.setTimeout(() => setReaction('idle'), 2000);
  }, []);

  const openSettings = useCallback(
    (section: SettingsSectionId = 'general') => {
      if (isTauri) {
        bridge.openLazySettingsWindow(section).catch(() => {});
      } else {
        setSettingsSection(section);
        setSettingsOpen(true);
      }
    },
    [isTauri]
  );

  // Bootstrap initial state from SQLite/Rust backend
  useEffect(() => {
    let mounted = true;
    bridge
      .bootstrap()
      .then((data) => {
        if (!mounted) return;
        const rawSettings = data.settings || FALLBACK_SETTINGS;
        setSettings({
          ...rawSettings,
          hotkeys: mergeMissingHotkeys(rawSettings.hotkeys, FALLBACK_SETTINGS.hotkeys),
        });
        setControls(data.controls || FALLBACK_CONTROLS);
        setAudio(data.audio || FALLBACK_AUDIO);
        const now = Date.now();
        lastControlsFetchRef.current = now;
        lastAudioFetchRef.current = now;
        if (data.osLocale) setOsLocale(data.osLocale);
        setClipboard(data.clipboard || []);
        setShelf(data.shelf || []);
        setNotes(data.notes || []);
        setReminders(data.reminders || []);
        setShortcuts(data.shortcuts || []);
        setCities(data.cities || []);
        setChatThreads(data.chatThreads || []);
        const firstCity = data.cities?.[0] || FALLBACK_CITY;
        setActiveCity(firstCity);
        setLoaded(true);
      })
      .catch(() => {
        if (!mounted) return;
        setSettings((p) => p ?? FALLBACK_SETTINGS);
        setControls((p) => p ?? FALLBACK_CONTROLS);
        setAudio((p) => p ?? FALLBACK_AUDIO);
        setActiveCity((p) => p ?? FALLBACK_CITY);
        setLoaded(true);
        showToast('Не удалось прочитать настройки — показаны значения по умолчанию');
      });
    return () => {
      mounted = false;
    };
  }, [showToast]);

  // Signal native Windows overlay to show only after the first transparent frame is painted
  useEffect(() => {
    if (!isTauri || isSettingsWindow || !loaded || readyNotifiedRef.current) return;
    let raf1 = 0;
    let raf2 = 0;
    const fireReady = () => {
      if (!readyNotifiedRef.current) {
        readyNotifiedRef.current = true;
        if (isDockWindow) {
          bridge.notifyDockReady().catch(() => {});
        } else {
          bridge.notifyIslandReady().catch(() => {});
        }
      }
    };
    const safetyTimer = window.setTimeout(fireReady, 50);
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(fireReady);
    });
    return () => {
      window.clearTimeout(safetyTimer);
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [isDockWindow, isSettingsWindow, isTauri, loaded]);

  const handleToggleTimer = useCallback(() => {
    setTimer((prev) => {
      const nextRun = !prev.running;
      const rem = computeDockTimerRemaining(prev);
      return {
        ...prev,
        running: nextRun,
        remainingSec: rem,
        endTimeMs: nextRun ? Date.now() + rem * 1000 : null,
      };
    });
  }, []);

  const handleResetTimer = useCallback(() => {
    setTimer((prev) => ({
      ...prev,
      running: false,
      remainingSec: prev.totalSec,
      endTimeMs: null,
    }));
  }, []);

  const applyMetricsSafely = useCallback((next: SystemMetrics) => {
    if (isAnimatingRef.current) {
      pendingMetricsRef.current = next;
      return;
    }
    setMetrics((prev) => (shallowEqualMetrics(prev, next) ? prev : next));
  }, []);

  const normalizeMediaCover = useCallback((track: MediaTrackState): MediaTrackState => {
    if (!track.title) return track;
    const key = `${track.id || ''}|${track.title}|${track.artist || ''}`;
    const cache = coverCacheRef.current;
    if (track.coverUrl) {
      const existing = cache.get(key);
      if (existing === track.coverUrl) {
        return { ...track, coverUrl: existing };
      }
      if (cache.size >= 50) {
        const firstKey = cache.keys().next().value;
        if (firstKey !== undefined) cache.delete(firstKey);
      }
      cache.set(key, track.coverUrl);
      return track;
    }
    const cached = cache.get(key);
    return cached ? { ...track, coverUrl: cached } : track;
  }, []);

  const applyMediaSafely = useCallback(
    (activeTrack: MediaTrackState, sessions?: MediaTrackState[]) => {
      const normalizedTrack = normalizeMediaCover(activeTrack);
      const normalizedSessions = sessions ? sessions.map(normalizeMediaCover) : undefined;
      if (isAnimatingRef.current) {
        pendingMediaRef.current = normalizedTrack;
        if (normalizedSessions) pendingSessionsRef.current = normalizedSessions;
        return;
      }
      if (normalizedSessions) {
        setMediaSessions((prev) => {
          if (
            prev.length === normalizedSessions.length &&
            prev.every((p, idx) => shallowEqualMedia(p, normalizedSessions[idx]))
          ) {
            return prev;
          }
          return normalizedSessions;
        });
      }
      setMedia((prev) => (shallowEqualMedia(prev, normalizedTrack) ? prev : normalizedTrack));
    },
    [normalizeMediaCover]
  );

  const handleAnimatingChange = useCallback((animating: boolean) => {
    isAnimatingRef.current = animating;
    if (!animating) {
      if (pendingMetricsRef.current) {
        const m = pendingMetricsRef.current;
        pendingMetricsRef.current = null;
        setMetrics((prev) => (shallowEqualMetrics(prev, m) ? prev : m));
      }
      if (pendingMediaRef.current) {
        const track = pendingMediaRef.current;
        const sessions = pendingSessionsRef.current;
        pendingMediaRef.current = null;
        pendingSessionsRef.current = null;
        if (sessions) {
          setMediaSessions((prev) => {
            if (prev.length === sessions.length && prev.every((p, idx) => shallowEqualMedia(p, sessions[idx]))) {
              return prev;
            }
            return sessions;
          });
        }
        setMedia((prev) => (shallowEqualMedia(prev, track) ? prev : track));
      }
    }
  }, []);

  // Auto-dismiss transient notification cards after 6s (paused on hover; urgent alerts remain until clicked)
  useEffect(() => {
    if (!activeCard || cardHovered) return;
    if (activeCard.type === 'reminder' || activeCard.type === 'timer_done' || activeCard.type === 'headphones_low') {
      return;
    }
    const delayMs = activeCard.type === 'dragshift_done' ? 10000 : 6000;
    const id = window.setTimeout(() => {
      setActiveCard((cur) => (cur?.id === activeCard.id ? null : cur));
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [activeCard, cardHovered]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (ev: MediaQueryListEvent) => setPrefersLight(ev.matches);
    setPrefersLight(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync HTML .dark class with theme setting
  const isLightTheme = useMemo(() => {
    if (!settings) return prefersLight;
    if (settings.theme === 'light') return true;
    if (settings.theme === 'dark') return false;
    return controls ? !controls.windowsDarkTheme : prefersLight;
  }, [settings, controls, prefersLight]);
  isLightThemeRef.current = isLightTheme;

  useEffect(() => {
    const root = document.documentElement;
    if (isLightTheme) root.classList.remove('dark');
    else root.classList.add('dark');
  }, [isLightTheme]);

  // Fetch MET Norway Weather whenever active city changes
  const refreshWeather = useCallback(
    async (city: WeatherCity) => {
      setWeatherLoading(true);
      try {
        const fc = await bridge.getWeatherForecast(city);
        setForecast(fc);
        if (fc.rainInNextHour) {
          pushLiveCard({
            type: 'rain_warning',
            title: `${fc.city.name}: скоро осадки`,
            subtitle: fc.rainSummary,
            accentColor: '#6E87FF',
            actionLabel: 'Ок',
          });
        }
      } catch {
        // Keep previous forecast if offline
      } finally {
        setWeatherLoading(false);
      }
    },
    [pushLiveCard]
  );

  useEffect(() => {
    if (!isAuxiliaryWindow && activeCity) {
      refreshWeather(activeCity);
    }
  }, [activeCity?.id, isAuxiliaryWindow]);

  // Poll real Windows SMTC media session + Sutemi Music fallback every 500ms in Tauri
  const refreshSmtcNow = useCallback(() => {
    if (!isTauri || isAuxiliaryWindow || stateRefs.current.islandHidden) return;
    Promise.all([bridge.getSmtcMedia(), bridge.getSmtcSessions()])
      .then(([activeTrack, sessions]) => {
        const sessionList = Array.isArray(sessions) ? sessions : [];
        const nextTrack = activeTrack && activeTrack.title ? activeTrack : DEFAULT_MEDIA;
        applyMediaSafely(nextTrack, sessionList);
      })
      .catch(() => {});
  }, [applyMediaSafely, isAuxiliaryWindow, isTauri]);

  const switchMediaSession = useCallback(() => {
    if (!isTauri) return;
    if (mediaSessions.length <= 1) {
      refreshSmtcNow();
      return;
    }
    const curIdx = mediaSessions.findIndex((s) => s.id === media.id);
    const next = mediaSessions[(curIdx + 1) % mediaSessions.length];
    if (!next) return;
    bridge
      .switchSmtcSession(next.id)
      .then((switched) => {
        if (switched && switched.title) {
          applyMediaSafely(switched);
        } else {
          refreshSmtcNow();
        }
      })
      .catch(() => refreshSmtcNow());
  }, [applyMediaSafely, isTauri, media.id, mediaSessions, refreshSmtcNow]);

  useEffect(() => {
    if (!isTauri || isAuxiliaryWindow) return;
    refreshSmtcNow();
    const id = window.setInterval(refreshSmtcNow, 3800);
    return () => {
      window.clearInterval(id);
    };
  }, [isAuxiliaryWindow, isTauri, refreshSmtcNow]);

  // Smart metrics polling: ONLY when Controls tab is open OR system_load / privacy pill needs updates
  useEffect(() => {
    if (!settings || isAuxiliaryWindow || islandHidden) return;
    const needsMetrics =
      (expanded && activeTab === 'controls') ||
      (!expanded && (settings.liveEvents.system_load || settings.liveEvents.privacy_mic_cam));
    if (!needsMetrics) return;

    const poll = () => {
      bridge.getSystemMetrics().then(applyMetricsSafely).catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 2000);
    return () => window.clearInterval(id);
  }, [
    expanded,
    activeTab,
    islandHidden,
    settings?.liveEvents.system_load,
    settings?.liveEvents.privacy_mic_cam,
    isAuxiliaryWindow,
    applyMetricsSafely,
  ]);

  // Mark visited tabs for lazy keep-alive mounting
  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  // Refresh live Windows/OS controls and Core Audio mixer state when opening Controls or Home tab (4s TTL cache)
  useEffect(() => {
    if (!loaded || isAuxiliaryWindow || !expanded) return;
    const now = Date.now();
    if (activeTab === 'controls') {
      if (now - lastControlsFetchRef.current < 4000) return;
      lastControlsFetchRef.current = now;
      bridge
        .getSystemControls(false)
        .then((fresh) => {
          lastControlsFetchRef.current = Date.now();
          setControls(fresh);
        })
        .catch(() => {});
    } else if (activeTab === 'home') {
      if (now - lastAudioFetchRef.current < 4000) return;
      lastAudioFetchRef.current = now;
      bridge
        .getAudioState()
        .then((fresh) => {
          lastAudioFetchRef.current = Date.now();
          setAudio(fresh);
        })
        .catch(() => {});
    }
  }, [activeTab, expanded, isAuxiliaryWindow, loaded]);

  // Unified global cursor hit-testing (DOM + Tauri Win32 cursor-move):
  // - Tight collapsed bounds + 105ms hover-intent dwell (instant open on click)
  // - Generous expanded hysteresis (22px buffer + 240ms leave delay) so edge sweeps never flicker
  useEffect(() => {
    if (isAuxiliaryWindow) return;
    const clearHoverOpen = () => {
      if (hoverOpenTimerRef.current !== null) {
        window.clearTimeout(hoverOpenTimerRef.current);
        hoverOpenTimerRef.current = null;
      }
    };
    const clearCloseTimer = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
    const clearAutoHideSleep = () => {
      if (autoHideSleepTimerRef.current !== null) {
        window.clearTimeout(autoHideSleepTimerRef.current);
        autoHideSleepTimerRef.current = null;
      }
    };
    const clearAllTimers = () => {
      clearHoverOpen();
      clearCloseTimer();
      clearAutoHideSleep();
    };
    clearTimersRef.current = clearAllTimers;

    const scheduleAutoHideSleep = () => {
      if (!stateRefs.current.autoHide || autoHideSleepTimerRef.current !== null) return;
      autoHideSleepTimerRef.current = window.setTimeout(() => {
        autoHideSleepTimerRef.current = null;
        if (!stateRefs.current.expanded) {
          setAutoHideAwake(false);
        }
      }, 650);
    };
    scheduleAutoHideSleepRef.current = scheduleAutoHideSleep;

    const blurIslandFocus = () => {
      const active = document.activeElement as HTMLElement | null;
      if (active && bodyHitRef.current?.contains(active)) {
        active.blur();
      }
    };

    const scheduleAutoClose = () => {
      if (closeTimerRef.current !== null) return;
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        const st = stateRefs.current;
        if (st.expanded && !st.pinned && !st.modalOpen && !st.islandHidden) {
          blurIslandFocus();
          setExpanded(false);
        }
      }, 240);
    };
    scheduleAutoCloseRef.current = scheduleAutoClose;

    const readBodyRect = (): IslandRect | null => {
      if (cachedRectRef.current && cachedRectRef.current.width > 0) {
        return cachedRectRef.current;
      }
      const el = bodyHitRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width > 0) {
        cachedRectRef.current = {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      }
      return cachedRectRef.current;
    };

    const processCursorMove = (clientX: number, clientY: number) => {
      const st = stateRefs.current;
      const wasPullActive = pullTargetRef.current.active;
      if (st.modalOpen || st.islandHidden) {
        pullTargetRef.current.active = false;
        pullTargetRef.current.strength = 0;
        if (wasPullActive) {
          wakeSurfaceRef.current();
        }
        clearAllTimers();
        return;
      }

      const rect = readBodyRect();
      if (!rect) return;

      const hitMargin = st.expanded ? 22 : 6;
      const { insideBody, pullActive, pullStrength, pullLocalX } = computeIslandHitAndPull({
        clientX,
        clientY,
        rect,
        expanded: st.expanded,
        scalePct: st.scalePct,
        earWidth: st.expanded ? 16 : 14,
        hitMargin,
      });

      pullTargetRef.current.active = pullActive;
      pullTargetRef.current.strength = pullStrength;
      pullTargetRef.current.localX = pullLocalX;
      if (pullActive || wasPullActive) {
        wakeSurfaceRef.current();
      }

      if (st.autoHide && !st.expanded) {
        const atTopWakeStrip =
          clientY >= -2 &&
          clientY <= 18 &&
          clientX >= rect.left - 32 &&
          clientX <= rect.right + 32;
        if (insideBody || atTopWakeStrip) {
          clearAutoHideSleep();
          setAutoHideAwake(true);
        } else {
          scheduleAutoHideSleep();
        }
      }

      if (insideBody) {
        clearCloseTimer();
        if (st.hasActiveCard) {
          clearHoverOpen();
        }
        if (
          shouldHoverOpenIsland({
            insideBody: true,
            expanded: st.expanded,
            throughMode: st.throughMode,
            modalOpen: st.modalOpen,
            hasActiveCard: st.hasActiveCard,
          }) &&
          hoverOpenTimerRef.current === null
        ) {
          const dwellMs = Math.max(40, st.hoverOpenDelayMs);
          hoverOpenTimerRef.current = window.setTimeout(() => {
            hoverOpenTimerRef.current = null;
            const cur = stateRefs.current;
            if (!cur.throughMode && !cur.modalOpen && !cur.hasActiveCard && !cur.islandHidden) {
              setExpanded(true);
            }
          }, dwellMs);
        }
      } else {
        clearHoverOpen();
        if (st.expanded && !st.pinned) {
          scheduleAutoClose();
        }
      }
    };
    processCursorMoveRef.current = processCursorMove;

    const onWindowMouseMove = (e: MouseEvent) => {
      processCursorMove(e.clientX, e.clientY);
    };

    const onDocumentMouseLeave = () => {
      if (isTauri) {
        // Win32 WS_EX_TRANSPARENT transitions emit synthetic WM_MOUSELEAVE while the cursor
        // stays inside the Island; actual cursor exits are tracked by the native hit-test loop.
        return;
      }
      const wasPullActive = pullTargetRef.current.active;
      pullTargetRef.current.active = false;
      pullTargetRef.current.strength = 0;
      if (wasPullActive) {
        wakeSurfaceRef.current();
      }
      clearHoverOpen();
      const st = stateRefs.current;
      if (st.autoHide && !st.expanded) {
        scheduleAutoHideSleep();
      }
      if (
        shouldScheduleAutoCloseOnDomLeave({
          isTauri,
          expanded: st.expanded,
          pinned: st.pinned,
          modalOpen: st.modalOpen,
          islandHidden: st.islandHidden,
        })
      ) {
        scheduleAutoClose();
      }
    };

    const onWindowMouseDown = (e: MouseEvent) => {
      const st = stateRefs.current;
      if (st.modalOpen || st.islandHidden) return;
      const bodyEl = bodyHitRef.current;
      if (bodyEl && e.target instanceof Node && bodyEl.contains(e.target)) return;

      clearAllTimers();
      const wasPullActive = pullTargetRef.current.active;
      pullTargetRef.current.active = false;
      pullTargetRef.current.strength = 0;
      if (wasPullActive) {
        wakeSurfaceRef.current();
      }
      blurIslandFocus();
      if (st.expanded && !st.pinned) {
        setExpanded(false);
      }
    };

    const onResize = () => {
      cachedRectRef.current = null;
    };

    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    document.addEventListener('mouseleave', onDocumentMouseLeave);
    window.addEventListener('mousedown', onWindowMouseDown);
    window.addEventListener('resize', onResize);
    return () => {
      clearAllTimers();
      window.removeEventListener('mousemove', onWindowMouseMove);
      document.removeEventListener('mouseleave', onDocumentMouseLeave);
      window.removeEventListener('mousedown', onWindowMouseDown);
      window.removeEventListener('resize', onResize);
    };
  }, [isAuxiliaryWindow]);

  useEffect(() => {
    if (!settings?.autoHide) {
      if (autoHideSleepTimerRef.current !== null) {
        window.clearTimeout(autoHideSleepTimerRef.current);
        autoHideSleepTimerRef.current = null;
      }
      setAutoHideAwake(false);
    }
  }, [settings?.autoHide]);

  // SSE listener for Phone Share live updates in Web preview
  useEffect(() => {
    if (isTauri || isAuxiliaryWindow) return;
    const es = new EventSource('/api/phone/events');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'shelf_added' && Array.isArray(msg.items)) {
          setShelf((prev) => mergeUniqueById(msg.items, prev));
          if (msg.source === 'phone') {
            showToast(`Получено файлов с телефона: ${msg.items.length}`);
            setReaction('file');
            window.setTimeout(() => setReaction('idle'), 1500);
          }
        } else if (msg.type === 'phone_clipboard' && msg.item) {
          setClipboard((prev) => mergeUniqueById([msg.item], prev));
          showToast('Текст с телефона добавлен в буфер');
        }
      } catch {
        /* ignore */
      }
    };
    return () => es.close();
  }, [isAuxiliaryWindow, isTauri, showToast]);

  // Timer completion alarm (isolated from per-second App re-renders)
  useEffect(() => {
    if (!timer.running || isAuxiliaryWindow) return;
    const targetEndMs = timer.endTimeMs ?? Date.now() + timer.remainingSec * 1000;
    const delayMs = Math.max(0, targetEndMs - Date.now());
    const id = window.setTimeout(() => {
      pushLiveCard({
        type: 'timer_done',
        title: timer.label,
        subtitle: `Время вышло · ${Math.round(timer.totalSec / 60)} мин`,
        accentColor: '#F5A623',
        actionLabel: 'Готово',
        secondaryLabel: 'Ещё раз',
      });
      setTimer((prev) => ({ ...prev, running: false, remainingSec: 0, endTimeMs: null }));
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [timer.running, timer.endTimeMs, timer.label, timer.totalSec, timer.remainingSec, isAuxiliaryWindow, pushLiveCard]);

  // Check due reminders every 15s
  useEffect(() => {
    if (isAuxiliaryWindow) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const due = reminders.find(
        (r) =>
          !r.completed &&
          !dismissedReminderIdsRef.current.has(r.id) &&
          r.dueAt <= now &&
          (!r.snoozedUntil || r.snoozedUntil <= now)
      );
      if (due && (!activeCard || activeCard.payload?.reminderId !== due.id)) {
        pushLiveCard({
          type: 'reminder',
          title: due.text,
          subtitle: 'Напоминание',
          accentColor: '#F5A623',
          actionLabel: 'Готово',
          secondaryLabel: '+10 мин',
          payload: { reminderId: due.id },
        });
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [reminders, activeCard, isAuxiliaryWindow, pushLiveCard]);

  // Handlers
  const updateSettings = useCallback(
    (patch: Partial<IslandSettings>) => {
      const prev = settingsRef.current;
      if (!prev) return;
      const next = applySettingsPatch(prev, patch);
      setSettings(next);
      bridge
        .saveSettings(patch)
        .then((saved) => {
          if (saved && typeof saved.language === 'string') {
            setSettings(saved);
          }
          if (typeof patch.autoStart === 'boolean') {
            showToast(
              patch.autoStart
                ? 'Автозапуск вместе с Windows включён'
                : 'Автозапуск вместе с Windows отключён'
            );
          } else if (typeof patch.gpuAcceleration === 'boolean') {
            const loc = resolveLocale(next.language, osLocale);
            showToast(TRANSLATIONS[loc].settings.gpuRestartNotice);
          }
        })
        .catch((err) => {
          setSettings(prev);
          const msg = err instanceof Error ? err.message : String(err);
          showToast(msg || 'Не удалось сохранить настройку');
        });
    },
    [osLocale, showToast]
  );

  const updateControls = useCallback(
    (patch: Partial<SystemControlsState>) => {
      const prev = controlsRef.current;
      if (!prev) return;
      const optimistic = applyControlsOptimisticPatch(prev, patch);
      setControls(optimistic);
      lastControlsFetchRef.current = Date.now();
      bridge
        .updateControls(patch)
        .then((authoritative) => {
          if (authoritative && typeof authoritative.wifiEnabled === 'boolean') {
            lastControlsFetchRef.current = Date.now();
            setControls(authoritative);
          }
        })
        .catch((err) => {
          setControls(prev);
          const msg = err instanceof Error ? err.message : String(err);
          showToast(msg || 'Не удалось применить системную настройку');
        });
    },
    [showToast]
  );

  const refreshControls = useCallback(
    (forceBt = false) => {
      lastControlsFetchRef.current = Date.now();
      bridge
        .getSystemControls(forceBt)
        .then((fresh) => {
          lastControlsFetchRef.current = Date.now();
          setControls(fresh);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : 'Не удалось обновить устройства');
        });
    },
    [showToast]
  );

  const handleConnectWifi = useCallback(
    (ssid: string) => {
      const prev = controlsRef.current;
      bridge
        .connectWifiNetwork(ssid)
        .then((fresh) => {
          lastControlsFetchRef.current = Date.now();
          setControls(fresh);
          showToast(`Wi-Fi: ${fresh.wifiSsid || ssid}`);
        })
        .catch((err) => {
          if (prev) setControls(prev);
          showToast(err instanceof Error ? err.message : `Не удалось подключиться к ${ssid}`);
        });
    },
    [showToast]
  );

  const handleConnectBluetoothDevice = useCallback(
    (dev: BluetoothDevice) => {
      if (isTauri) {
        bridge
          .openBluetoothSettings()
          .then(() => showToast(`Управление «${dev.name}» открыто в параметрах Windows`))
          .catch((err) => showToast(err instanceof Error ? err.message : 'Не удалось открыть Bluetooth'));
        return;
      }
      const cur = controlsRef.current;
      if (!cur) return;
      updateControls({
        bluetoothEnabled: true,
        bluetoothDevices: cur.bluetoothDevices.map((d) =>
          d.id === dev.id ? { ...d, connected: !d.connected } : d
        ),
      });
    },
    [isTauri, showToast, updateControls]
  );

  const handleOpenBluetoothSettings = useCallback(() => {
    bridge.openBluetoothSettings().catch((err) => {
      showToast(err instanceof Error ? err.message : 'Не удалось открыть параметры Bluetooth');
    });
  }, [showToast]);

  const handleOpenTaskManager = useCallback(() => {
    bridge
      .openTaskManager()
      .then((res) => {
        if (res.mode === 'tauri') {
          showToast('Диспетчер задач запущен');
        } else {
          setTaskMgrData(res);
        }
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Не удалось запустить Диспетчер задач');
      });
  }, [showToast]);

  const refreshAudio = useCallback(() => {
    lastAudioFetchRef.current = Date.now();
    bridge
      .getAudioState()
      .then((fresh) => {
        lastAudioFetchRef.current = Date.now();
        setAudio(fresh);
      })
      .catch(() => {});
  }, []);

  const updateAudio = useCallback(
    (patch: Partial<AudioState>) => {
      const prev = audioRef.current;
      if (!prev) return;
      const optimistic = { ...prev, ...patch };
      setAudio(optimistic);
      lastAudioFetchRef.current = Date.now();
      bridge
        .updateAudio(patch)
        .then((authoritative) => {
          if (authoritative && typeof authoritative.masterVolume === 'number') {
            lastAudioFetchRef.current = Date.now();
            setAudio(authoritative);
          }
        })
        .catch((err) => {
          setAudio(prev);
          showToast(err instanceof Error ? err.message : 'Не удалось изменить параметры звука');
        });
    },
    [showToast]
  );

  const handleSessionVolumeChange = useCallback(
    (pid: number, volume: number, muted?: boolean) => {
      const prev = audioRef.current;
      if (!prev) return;
      setAudio(applyAudioSessionPatch(prev, pid, volume, muted));
      bridge
        .setAudioSessionVolume(pid, volume, muted)
        .then((fresh) => {
          if (fresh && Array.isArray(fresh.sessions)) {
            setAudio(fresh);
          }
        })
        .catch(() => {});
    },
    []
  );

  const handleCleanClipboard = useCallback(async () => {
    try {
      const txt = await bridge.readSystemClipboardText();
      if (!txt) {
        showToast('Буфер пуст или текст недоступен');
        return;
      }
      const cleaned = txt.replace(/\s+/g, ' ').trim();
      await bridge.pasteIntoActiveWindow(cleaned);
      showToast('Буфер очищен от форматирования');
    } catch {
      showToast('Не удалось очистить буфер');
    }
  }, [showToast]);

  const finishDictationResult = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) {
        showToast('Речь не распознана');
        return;
      }
      navigator.clipboard?.writeText(cleaned).catch(() => {});
      bridge
        .addClipboardItem({
          kind: 'text',
          content: cleaned,
          previewText: cleaned,
          sourceApp: 'Voice to Text',
        })
        .then((created) => setClipboard((prev) => mergeUniqueById([created], prev)));
      if (settings?.stt.autoPaste) {
        bridge.pasteIntoActiveWindow(cleaned).catch(() => {});
      }
      pushLiveCard({
        type: 'dictated_text',
        title: cleaned,
        subtitle: settings?.stt.autoPaste ? 'Вставлено и сохранено в буфер' : 'Текст в буфере',
        accentColor: '#22C55E',
        actionLabel: 'Вставить',
      });
    },
    [pushLiveCard, settings?.stt.autoPaste, showToast]
  );

  const stopVoiceDictation = useCallback(
    async (cancel: boolean) => {
      if (voiceTimerRef.current) {
        window.clearInterval(voiceTimerRef.current);
        voiceTimerRef.current = null;
      }
      if (voiceSecTimerRef.current) {
        window.clearInterval(voiceSecTimerRef.current);
        voiceSecTimerRef.current = null;
      }
      if (voiceAudioCtxRef.current) {
        voiceAudioCtxRef.current.close().catch(() => {});
        voiceAudioCtxRef.current = null;
      }

      setVoiceRecording(false);
      setVoiceRms(0);
      setVoiceElapsedSec(0);

      if (isTauri) {
        try {
          const wavB64 = await bridge.stopVoiceCapture(cancel);
          if (cancel || !wavB64) return;
          showToast('Распознаём речь...');
          const res = await bridge.transcribeAudio(wavB64, 'audio/wav');
          if (!res.ok) {
            if (res.error === 'NO_STT_KEY') {
              showToast('Задайте API-ключ в Настройках → Голос в текст');
              openSettings('voice');
            } else {
              showToast(res.error || 'Ошибка распознавания речи');
            }
            return;
          }
          finishDictationResult(res.text || '');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Ошибка записи с микрофона');
        }
        return;
      }

      // Web MediaRecorder path
      const recorder = voiceRecorderRef.current;
      voiceRecorderRef.current = null;

      if (!recorder || recorder.state === 'inactive') {
        voiceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        voiceStreamRef.current = null;
        return;
      }

      await new Promise<void>((resolve) => {
        recorder.onstop = async () => {
          voiceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
          voiceStreamRef.current = null;
          const chunks = voiceChunksRef.current;
          voiceChunksRef.current = [];
          if (cancel || chunks.length === 0) {
            resolve();
            return;
          }
          try {
            const mimeType = recorder.mimeType || 'audio/webm';
            const blob = new Blob(chunks, { type: mimeType });
            const base64 = await new Promise<string>((resB64, rejB64) => {
              const reader = new FileReader();
              reader.onload = () => {
                const str = String(reader.result || '');
                const idx = str.indexOf(',');
                resB64(idx >= 0 ? str.slice(idx + 1) : str);
              };
              reader.onerror = () => rejB64(new Error('Ошибка чтения аудио'));
              reader.readAsDataURL(blob);
            });
            showToast('Распознаём речь...');
            const res = await bridge.transcribeAudio(base64, mimeType);
            if (!res.ok) {
              if (res.error === 'NO_STT_KEY') {
                showToast('Задайте API-ключ в Настройках → Голос в текст');
                openSettings('voice');
              } else {
                showToast(res.error || 'Ошибка распознавания речи');
              }
            } else {
              finishDictationResult(res.text || '');
            }
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Ошибка транскрибации');
          }
          resolve();
        };
        recorder.stop();
      });
    },
    [finishDictationResult, isTauri, openSettings, showToast]
  );

  const toggleVoiceDictation = useCallback(async () => {
    if (voiceRecording) {
      await stopVoiceDictation(false);
      return;
    }

    if (isTauri) {
      try {
        await bridge.startVoiceCapture();
        setVoiceRecording(true);
        setVoiceElapsedSec(0);
        voiceSecTimerRef.current = window.setInterval(() => {
          setVoiceElapsedSec((s) => s + 1);
        }, 1000);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось открыть микрофон');
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Браузер не поддерживает запись с микрофона');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.start();
      voiceRecorderRef.current = recorder;

      const ctx = new AudioContext();
      voiceAudioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      setVoiceRecording(true);
      setVoiceElapsedSec(0);
      voiceTimerRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setVoiceRms(Math.min(1, avg / 90));
      }, 80);
      voiceSecTimerRef.current = window.setInterval(() => {
        setVoiceElapsedSec((s) => s + 1);
      }, 1000);
    } catch {
      showToast('Доступ к микрофону отклонён браузером');
    }
  }, [isTauri, showToast, stopVoiceDictation, voiceRecording]);

  const openOverlayClean = useCallback((mode: SelectionOverlayMode) => {
    clearTimersRef.current();
    setPinned(false);
    setExpanded(false);
    setWallpaperOpen(false);
    setOverlayMode(mode);
  }, []);

  const openWallpaperGallery = useCallback(() => {
    clearTimersRef.current();
    setPinned(false);
    setExpanded(false);
    setCommandOpen(false);
    setOverlayMode(null);
    setWallpaperOpen(true);
  }, []);

  const toggleScreenRecord = useCallback(async () => {
    if (screenRecording) {
      if (screenTimerRef.current) {
        window.clearInterval(screenTimerRef.current);
        screenTimerRef.current = null;
      }
      screenRecorderRef.current?.stop();
      setScreenRecording(false);
      setScreenRecordSec(0);
      showToast('Запись экрана сохранена на Полку');
      return;
    }
    try {
      const { stream, stopExtra } = await acquireRecordingStreamOrFallback({
        isLightTheme: isLightThemeRef.current,
      });
      screenRecordStopExtraRef.current = stopExtra;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        screenRecordStopExtraRef.current();
        screenRecordStopExtraRef.current = () => {};
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: 'video/webm' });
        const file = new File([blob], `screen_${Date.now()}.webm`, { type: 'video/webm' });
        const uploaded = await bridge.uploadShelfFiles([file], 'pc');
        setShelf((prev) => mergeUniqueById(uploaded, prev));
      };
      recorder.start();
      screenRecorderRef.current = recorder;
      setScreenRecording(true);
      setExpanded(false);
      setPinned(false);
      screenTimerRef.current = window.setInterval(() => {
        setScreenRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      showToast('Доступ к записи экрана отклонён');
    }
  }, [screenRecording, showToast]);

  const handleFullscreenShot = useCallback(async () => {
    clearTimersRef.current();
    setPinned(false);
    setExpanded(false);

    if (isTauri) {
      await new Promise((r) => window.setTimeout(r, 190));
      try {
        const res = await bridge.captureFullscreen();
        const created = await bridge.addClipboardItem({
          kind: 'image',
          content: `Скриншот ${res.width}×${res.height}`,
          previewText: `Скриншот экрана ${res.width}×${res.height}`,
          imageUrl: res.dataUrl,
          filePath: res.filePath,
          sourceApp: 'Island Capture',
        });
        setClipboard((prev) => mergeUniqueById([created], prev));
        pushLiveCard({
          type: 'screenshot',
          title: 'Скриншот готов',
          subtitle: `В буфере и в папке · ${res.width}×${res.height}`,
          imageUrl: res.dataUrl,
          accentColor: '#22C55E',
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось сделать скриншот');
      }
      return;
    }

    try {
      const { canvas } = await captureWebDisplayOrFallback({
        isLightTheme: isLightThemeRef.current,
      });
      const url = canvas.toDataURL('image/png');
      const created = await bridge.addClipboardItem({
        kind: 'image',
        content: `Скриншот ${canvas.width}×${canvas.height}`,
        previewText: `Скриншот экрана ${canvas.width}×${canvas.height}`,
        imageUrl: url,
        sourceApp: 'Island Capture',
      });
      setClipboard((prev) => mergeUniqueById([created], prev));
      pushLiveCard({
        type: 'screenshot',
        title: 'Скриншот готов',
        subtitle: `В буфере и в папке · ${canvas.width}×${canvas.height}`,
        imageUrl: url,
        accentColor: '#22C55E',
      });
    } catch {
      showToast('Не удалось сделать скриншот');
    }
  }, [isTauri, pushLiveCard, showToast]);

  const dispatchActionById = useCallback(
    (id: string) => {
      switch (id) {
        case 'toggle_island':
          if (isTauri) {
            bridge.setIslandHidden(!stateRefs.current.islandHidden).catch(() => {});
          } else {
            setIslandHidden((prev) => {
              const next = !prev;
              clearTimersRef.current();
              pullTargetRef.current.active = false;
              pullTargetRef.current.strength = 0;
              if (next) {
                setPinned(false);
                setExpanded(false);
                setCommandOpen(false);
              }
              return next;
            });
          }
          break;
        case 'command_bar':
          setIslandHidden(false);
          setCommandOpen((o) => !o);
          break;
        case 'ai_chat':
          setIslandHidden(false);
          setExpanded(true);
          setActiveTab('chat');
          break;
        case 'voice_to_text':
          setIslandHidden(false);
          toggleVoiceDictation();
          break;
        case 'clipboard':
          setIslandHidden(false);
          setExpanded(true);
          setActiveTab('clipboard');
          break;
        case 'screenshot_region':
          openOverlayClean('region_screenshot');
          break;
        case 'screenshot_full':
          handleFullscreenShot();
          break;
        case 'ocr':
          openOverlayClean('ocr');
          break;
        case 'qr_scan':
          openOverlayClean('qr_scan');
          break;
        case 'color_picker':
          openOverlayClean('color_picker');
          break;
        case 'screen_record':
          setIslandHidden(false);
          toggleScreenRecord();
          break;
        case 'plain_paste':
          handleCleanClipboard();
          break;
        case 'mic_mute':
          if (audio) {
            updateAudio({ micMuted: !audio.micMuted });
            showToast(audio.micMuted ? 'Микрофон включён' : 'Микрофон выключен');
          }
          break;
        case 'wallpaper_picker':
          setIslandHidden(false);
          openWallpaperGallery();
          break;
        default:
          break;
      }
    },
    [
      audio,
      handleCleanClipboard,
      handleFullscreenShot,
      isTauri,
      openOverlayClean,
      openWallpaperGallery,
      showToast,
      toggleScreenRecord,
      toggleVoiceDictation,
      updateAudio,
    ]
  );

  // Tauri real-time event subscriptions (clipboard, phone share, downloads, voice RMS, settings sync, global hotkeys)
  useEffect(() => {
    if (!isTauri) return;
    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        const reg = <T,>(event: string, cb: (payload: T) => void) =>
          listen<T>(event, (ev) => cb(ev.payload)).then((u) => {
            if (cancelled) u();
            else unlisteners.push(u);
          });

        await Promise.all([
          reg<IslandSettings>('island://settings-updated', (next) => {
            setSettings({
              ...next,
              hotkeys: mergeMissingHotkeys(next.hotkeys, FALLBACK_SETTINGS.hotkeys),
            });
          }),
          reg<LauncherShortcut[]>('island://shortcuts-updated', (nextShortcuts) => {
            if (Array.isArray(nextShortcuts)) {
              setShortcuts(nextShortcuts);
            }
          }),
          reg<SystemControlsState>('island://controls-updated', (nextControls) => {
            if (nextControls && typeof nextControls.windowsDarkTheme === 'boolean') {
              setControls(nextControls);
            }
          }),
          reg<AudioState>('island://audio-updated', (nextAudio) => {
            if (nextAudio && typeof nextAudio.masterVolume === 'number') {
              setAudio(nextAudio);
            }
          }),
          reg<ClipboardItem>('island://clipboard-added', (item) => {
            if (!isAuxiliaryWindow) {
              setClipboard((prev) => mergeUniqueById([item], prev));
            }
          }),
          reg<{ source?: string; items?: ShelfItem[] }>('island://shelf-added', (payload) => {
            if (!isAuxiliaryWindow && Array.isArray(payload?.items)) {
              setShelf((prev) => mergeUniqueById(payload.items!, prev));
              if (payload.source === 'phone') {
                showToast(`Получено файлов с телефона: ${payload.items.length}`);
                setReaction('file');
                window.setTimeout(() => setReaction('idle'), 1500);
              }
            }
          }),
          reg<ClipboardItem>('island://phone-clipboard', (item) => {
            if (!isAuxiliaryWindow && item) {
              setClipboard((prev) => mergeUniqueById([item], prev));
              showToast('Текст с телефона добавлен в буфер');
            }
          }),
          reg<ActiveDownloadState & { completed?: boolean }>('island://download-state', (st) => {
            if (isAuxiliaryWindow || !st) return;
            if (st.completed) {
              setDownload({
                active: false,
                fileName: '',
                filePath: undefined,
                folderPath: undefined,
                downloadedMb: 0,
                totalMb: 0,
                speedMbps: 0,
                progressPct: 0,
              });
              pushLiveCard({
                type: 'download_done',
                title: st.fileName,
                subtitle: `Загрузка завершена · ${st.totalMb.toFixed(1)} МБ`,
                accentColor: '#22C55E',
                actionLabel: 'Открыть в папке',
                payload: {
                  filePath: st.filePath,
                  folderPath: st.folderPath,
                },
              });
            } else {
              setDownload({
                active: Boolean(st.active),
                fileName: st.fileName || '',
                filePath: st.filePath,
                folderPath: st.folderPath,
                downloadedMb: st.downloadedMb || 0,
                totalMb: st.totalMb || 0,
                speedMbps: st.speedMbps || 0,
                progressPct: st.progressPct || 0,
              });
            }
          }),
          reg<DragShiftResultPayload>('island://dragshift-result', (res) => {
            if (isAuxiliaryWindow || !res?.outputName) return;
            const sizeDelta = formatFileSizeDelta(res.beforeBytes, res.afterBytes);
            const countPrefix = res.inputCount > 1 ? `${res.inputCount} ф. · ` : '';
            pushLiveCard({
              type: 'dragshift_done',
              title: res.outputName,
              subtitle: `Готово · ${res.actionLabel} · ${countPrefix}${sizeDelta}`,
              accentColor: '#22C55E',
              actionLabel: 'Открыть',
              secondaryLabel: 'В папку',
              payload: {
                outputPath: res.outputPath,
                folderPath: res.folderPath,
                createdPaths: res.createdPaths,
              },
            });
            setReaction('done');
            window.setTimeout(() => setReaction('idle'), 1600);
          }),
          reg<{ error?: string }>('island://dragshift-error', (payload) => {
            if (isAuxiliaryWindow) return;
            showToast(payload?.error || 'Не удалось обработать файлы в DragShift');
          }),
          reg<{ rms: number }>('island://voice-rms', (payload) => {
            if (!isAuxiliaryWindow && typeof payload?.rms === 'number') {
              setVoiceRms(payload.rms);
            }
          }),
          reg<{ id: string }>('island://hotkey', (payload) => {
            if (!isAuxiliaryWindow && payload?.id) {
              dispatchActionById(payload.id);
            }
          }),
          reg<{ hidden: boolean }>('island://visibility', (payload) => {
            if (isAuxiliaryWindow || typeof payload?.hidden !== 'boolean') return;
            clearTimersRef.current();
            pullTargetRef.current.active = false;
            pullTargetRef.current.strength = 0;
            if (payload.hidden) {
              setPinned(false);
              setExpanded(false);
              setCommandOpen(false);
            }
            setIslandHidden(payload.hidden);
          }),
          reg<{ x: number; y: number; inZone: boolean }>('island://cursor-move', (payload) => {
            if (isAuxiliaryWindow || !payload) return;
            if (payload.inZone) {
              processCursorMoveRef.current(payload.x, payload.y);
            } else {
              const wasPullActive = pullTargetRef.current.active;
              pullTargetRef.current.active = false;
              pullTargetRef.current.strength = 0;
              if (wasPullActive) {
                wakeSurfaceRef.current();
              }
              const st = stateRefs.current;
              if (st.autoHide && !st.expanded) {
                scheduleAutoHideSleepRef.current();
              }
              if (st.expanded && !st.pinned && !st.modalOpen && !st.islandHidden) {
                scheduleAutoCloseRef.current();
              }
            }
          }),
          reg<MediaTrackState>('island://external-media-updated', (extMedia) => {
            if (!isSettingsWindow && extMedia?.title) {
              applyMediaSafely(extMedia);
            }
          }),
          reg<{ active?: MediaTrackState | null; sessions?: MediaTrackState[] }>(
            'island://media-updated',
            (payload) => {
              if (
                isSettingsWindow ||
                (!isDockWindow && stateRefs.current.islandHidden) ||
                !payload
              ) {
                return;
              }
              const sessionList = Array.isArray(payload.sessions) ? payload.sessions : [];
              const nextTrack = payload.active && payload.active.title ? payload.active : DEFAULT_MEDIA;
              applyMediaSafely(nextTrack, sessionList);
            }
          ),
          reg<SystemMetrics>('island://metrics-updated', (nextMetrics) => {
            if (isDockWindow && nextMetrics && typeof nextMetrics.cpuPct === 'number') {
              applyMetricsSafely(nextMetrics);
            }
          }),
          reg<NoteFolder[]>('island://notes-updated', (nextNotes) => {
            if (!isSettingsWindow && Array.isArray(nextNotes)) {
              setNotes(nextNotes);
            }
          }),
          reg<DockSnapshotPayload>('island://dock-snapshot', (snap) => {
            if (!isDockWindow || !snap) return;
            if (snap.timer) setTimer(snap.timer);
            if (snap.forecast !== undefined) setForecast(snap.forecast);
            if (Array.isArray(snap.notes)) setNotes(snap.notes);
            if (snap.metrics) applyMetricsSafely(snap.metrics);
            if (snap.media) applyMediaSafely(snap.media, snap.mediaSessions);
            if (snap.audio) setAudio(snap.audio);
            if (snap.controls) setControls(snap.controls);
          }),
          reg<Record<string, unknown>>('island://dock-request-snapshot', () => {
            if (isAuxiliaryWindow) return;
            bridge
              .syncDockSnapshot({
                timer: timerRef.current,
                forecast: forecastRef.current,
                notes: notesRef.current,
                metrics: metricsRef.current,
                media: mediaRef.current,
                mediaSessions: mediaSessionsRef.current,
                audio: audioRef.current ?? undefined,
                controls: controlsRef.current ?? undefined,
              })
              .catch(() => {});
          }),
          reg<DockCommandPayload>('island://dock-command', (cmd) => {
            if (isAuxiliaryWindow || !cmd) return;
            if (cmd.kind === 'open_tab') {
              clearTimersRef.current();
              setIslandHidden(false);
              setExpanded(true);
              setActiveTab(cmd.tab);
            } else if (cmd.kind === 'timer_toggle') {
              handleToggleTimer();
            } else if (cmd.kind === 'timer_reset') {
              handleResetTimer();
            } else if (cmd.kind === 'open_command_bar') {
              setIslandHidden(false);
              setCommandOpen(true);
            } else if (cmd.kind === 'open_all_widgets') {
              setIslandHidden(false);
              setAllWidgetsOpen(true);
            } else if (cmd.kind === 'media_switch_session') {
              switchMediaSession();
            }
          }),
        ]);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [
    applyMediaSafely,
    applyMetricsSafely,
    dispatchActionById,
    handleResetTimer,
    handleToggleTimer,
    isAuxiliaryWindow,
    isDockWindow,
    isSettingsWindow,
    isTauri,
    pushLiveCard,
    showToast,
    switchMediaSession,
  ]);

  // Seed initial metrics & media once in standalone Dock window, then rely solely on Rust/main events
  useEffect(() => {
    if (!isTauri || !isDockWindow) return;
    bridge.getSystemMetrics().then(applyMetricsSafely).catch(() => {});
    Promise.all([bridge.getSmtcMedia(), bridge.getSmtcSessions()])
      .then(([track, sessions]) => {
        if (track && track.title) applyMediaSafely(track, sessions);
      })
      .catch(() => {});
  }, [applyMediaSafely, applyMetricsSafely, isDockWindow, isTauri]);

  // Push timer, forecast, notes, audio & controls updates from main Island to standalone Dock window via events
  useEffect(() => {
    if (!isTauri || isAuxiliaryWindow || !loaded) return;
    bridge
      .syncDockSnapshot({
        timer,
        forecast,
        notes,
        audio: audio ?? undefined,
        controls: controls ?? undefined,
        mediaSessions,
      })
      .catch(() => {});
  }, [audio, controls, forecast, isAuxiliaryWindow, isTauri, loaded, mediaSessions, notes, timer]);

  // Dynamic keyboard shortcuts in Web preview & Escape closing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSettingsWindow) {
          bridge.closeLazySettingsWindow().catch(() => {});
        } else if (dragshiftPreviewOpen) {
          setDragshiftPreviewOpen(false);
        } else if (allWidgetsOpen) {
          setAllWidgetsOpen(false);
        } else if (wallpaperOpen) {
          setWallpaperOpen(false);
        } else if (overlayMode) {
          setOverlayMode(null);
        } else if (taskMgrData) {
          setTaskMgrData(null);
        } else if (commandOpen) {
          setCommandOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (expanded && !pinned) {
          setExpanded(false);
        }
        return;
      }

      if (isAuxiliaryWindow || !settings) return;
      const target = e.target as HTMLElement | null;
      const typingInInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (
        !isTauri &&
        !typingInInput &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        e.code === 'KeyD'
      ) {
        e.preventDefault();
        setExpanded(false);
        setDragshiftPreviewOpen((prev) => !prev);
        return;
      }

      for (const hk of settings.hotkeys) {
        if (matchesShortcut(e, hk.keys)) {
          if (typingInInput && hk.id !== 'command_bar' && hk.id !== 'toggle_island') continue;
          // In Tauri desktop runtime, global-shortcut handles toggle_island cleanly
          if (isTauri && hk.id === 'toggle_island') return;
          e.preventDefault();
          dispatchActionById(hk.id);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allWidgetsOpen, commandOpen, dispatchActionById, dragshiftPreviewOpen, expanded, isAuxiliaryWindow, isSettingsWindow, isTauri, overlayMode, pinned, settings, settingsOpen, taskMgrData, wallpaperOpen]);

  const activePillState = useMemo(
    () =>
      settings
        ? resolveActivePillState({
            settings,
            voiceRecording,
            screenRecording,
            download,
            timer,
            metrics,
            media,
            shelfCount: shelf.length,
          })
        : 'liquid_default',
    [download, media, metrics, screenRecording, settings, shelf.length, timer, voiceRecording]
  );

  const panelWidth = 800;
  const panelHeight = 448;
  const collapsedWidth = activeCard
    ? activeCard.type === 'dragshift_done'
      ? 510
      : 470
    : activePillState === 'system_load'
      ? 460
      : activePillState === 'timer'
        ? 330
        : activePillState === 'download'
          ? 340
          : activePillState === 'music' && settings?.musicPillStyle === 'wide'
            ? 310
            : activePillState === 'voice_to_text' || activePillState === 'screen_record'
              ? 280
              : 240;
  const collapsedHeight = activeCard ? 66 : 42;

  // Keep cached target bounding box fresh whenever target dimensions or scale change (zero getBoundingClientRect in mousemove)
  useLayoutEffect(() => {
    const refreshCachedRect = () => {
      const el = bodyHitRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0) {
        cachedRectRef.current = {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      }
    };
    cachedRectRef.current = null;
    refreshCachedRect();
    const el = bodyHitRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      refreshCachedRect();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded, expanded, collapsedWidth, collapsedHeight, settings?.scalePct, islandHidden]);

  const handleExpandImmediate = useCallback(() => {
    clearTimersRef.current();
    setExpanded(true);
  }, []);

  const handleDismissCard = useCallback((id: string) => {
    setActiveCard((c) => {
      if (c?.id === id && c.type === 'reminder' && c.payload?.reminderId) {
        dismissedReminderIdsRef.current.add(String(c.payload.reminderId));
      }
      return c?.id === id ? null : c;
    });
  }, []);

  const handleCardMouseEnter = useCallback(() => setCardHovered(true), []);
  const handleCardMouseLeave = useCallback(() => setCardHovered(false), []);

  const handleCardAction = useCallback(
    (card: LiveEventCard, secondary?: boolean, actionKey?: 'open' | 'folder' | 'undo') => {
      if (card.type === 'reminder' && card.payload?.reminderId) {
        const rid = String(card.payload.reminderId);
        if (secondary) {
          bridge.updateReminder(rid, { snoozedUntil: Date.now() + 10 * 60_000 });
          setReminders((prev) =>
            prev.map((r) => (r.id === rid ? { ...r, snoozedUntil: Date.now() + 10 * 60_000 } : r))
          );
        } else {
          bridge.updateReminder(rid, { completed: true });
          setReminders((prev) => prev.map((r) => (r.id === rid ? { ...r, completed: true } : r)));
        }
      } else if (card.type === 'timer_done' && secondary) {
        setTimer((prev) => ({
          ...prev,
          remainingSec: prev.totalSec,
          running: true,
          endTimeMs: Date.now() + prev.totalSec * 1000,
        }));
      } else if (card.type === 'color_picker' && card.colorHex) {
        navigator.clipboard?.writeText(card.colorHex).catch(() => {});
        showToast(`Цвет ${card.colorHex} скопирован`);
      } else if (card.type === 'dictated_text') {
        bridge.pasteIntoActiveWindow(card.title).catch(() => {});
      } else if (card.type === 'download_done') {
        const filePath = typeof card.payload?.filePath === 'string' ? card.payload.filePath : undefined;
        const folderPath = typeof card.payload?.folderPath === 'string' ? card.payload.folderPath : undefined;
        bridge.revealInFolder(filePath, folderPath).catch((err) => {
          showToast(err instanceof Error ? err.message : 'Не удалось открыть папку загрузок');
        });
      } else if (card.type === 'dragshift_done') {
        const outputPath = typeof card.payload?.outputPath === 'string' ? card.payload.outputPath : '';
        const folderPath = typeof card.payload?.folderPath === 'string' ? card.payload.folderPath : undefined;
        const createdPaths = Array.isArray(card.payload?.createdPaths)
          ? card.payload.createdPaths.filter((p): p is string => typeof p === 'string')
          : outputPath
            ? [outputPath]
            : [];

        if (actionKey === 'undo') {
          if (createdPaths.length > 0) {
            bridge
              .dragshiftUndo(createdPaths)
              .then(() => {
                showToast('Файл отправлен в корзину');
              })
              .catch((err) => {
                showToast(err instanceof Error ? err.message : 'Не удалось отменить действие');
              });
          }
        } else if (actionKey === 'folder' || secondary) {
          if (!isTauri) {
            showToast(`Папка (превью): ${folderPath || outputPath}`);
          } else {
            bridge.revealInFolder(outputPath || undefined, folderPath).catch((err) => {
              showToast(err instanceof Error ? err.message : 'Не удалось открыть папку');
            });
          }
        } else if (outputPath) {
          if (!isTauri) {
            showToast(`Открытие «${card.title}» доступно в Windows .exe`);
          } else {
            bridge.dragshiftOpenFile(outputPath).catch((err) => {
              showToast(err instanceof Error ? err.message : 'Не удалось открыть файл');
            });
          }
        }
      }
      setActiveCard(null);
    },
    [isTauri, showToast]
  );

  const handleFilesDropped = useCallback(async (files: FileList) => {
    const added = await bridge.uploadShelfFiles(Array.from(files), 'pc');
    setShelf((prev) => mergeUniqueById(added, prev));
    setExpanded(true);
    setActiveTab('shelf');
  }, []);

  const handleTogglePin = useCallback(() => {
    setPinned((prev) => {
      const nextPin = !prev;
      if (!nextPin) setExpanded(false);
      return nextPin;
    });
  }, []);

  const handleOpenSettingsGeneral = useCallback(() => {
    openSettings('general');
  }, [openSettings]);

  // Sync window hit-test dimensions & dynamic window size with Rust overlay thread
  useEffect(() => {
    if (!isTauri || isAuxiliaryWindow || !settings) return;
    bridge
      .syncIslandWindowState({
        expanded,
        modalOpen: settingsOpen || commandOpen || allWidgetsOpen || Boolean(overlayMode) || Boolean(taskMgrData) || wallpaperOpen,
        throughMode: settings.throughMode,
        hasLiveCard: Boolean(activeCard),
        collapsedWidth,
        collapsedHeight,
        scalePct: settings.scalePct,
      })
      .catch(() => {});
  }, [
    activeCard,
    allWidgetsOpen,
    collapsedHeight,
    collapsedWidth,
    commandOpen,
    expanded,
    isAuxiliaryWindow,
    isTauri,
    overlayMode,
    settings,
    settingsOpen,
    taskMgrData,
    wallpaperOpen,
  ]);

  // Allow keyboard input when CommandBar, WallpaperOverlay, AllWidgetsModal, or editable inputs inside expanded Island are active
  useEffect(() => {
    if (!isTauri || isAuxiliaryWindow) return;
    if (commandOpen || wallpaperOpen || allWidgetsOpen) {
      bridge.setWindowInteractiveFocus(true).catch(() => {});
    } else if (!expanded && !overlayMode) {
      bridge.setWindowInteractiveFocus(false).catch(() => {});
    }
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        bridge.setWindowInteractiveFocus(true).catch(() => {});
      }
    };
    window.addEventListener('focusin', onFocusIn);
    return () => window.removeEventListener('focusin', onFocusIn);
  }, [allWidgetsOpen, commandOpen, expanded, isAuxiliaryWindow, isTauri, overlayMode, wallpaperOpen]);

  if (!loaded || !settings || !controls || !audio || !activeCity) {
    if (isSettingsWindow) {
      const loadingLoc = resolveLocale('system', osLocale);
      return (
        <div className="w-screen h-screen bg-transparent p-2 flex items-center justify-center">
          <div
            data-tauri-drag-region=""
            className={`w-full h-full rounded-[22px] border shadow-2xl flex flex-col items-center justify-center gap-3 ${
              isLightTheme
                ? 'bg-[#F5F7FC] border-slate-900/12 text-[#0D111A]'
                : 'bg-[#0E1016] border-[rgba(200,220,255,0.12)] text-[#F2F5FB]'
            }`}
          >
            <div
              className={`w-12 h-6 rounded-full border ${
                isLightTheme ? 'bg-[#0D111A] border-slate-900/20' : 'bg-[#08090C] border-white/20'
              } animate-pulse`}
            />
            <span className={`text-[13px] ${isLightTheme ? 'text-slate-600' : 'text-[#858EA3]'}`}>
              {TRANSLATIONS[loadingLoc].settings.loadingSettings}
            </span>
          </div>
        </div>
      );
    }
    if (isTauri) {
      return null;
    }
    return (
      <div className="min-h-screen flex items-center justify-center text-sm bg-[#08090C] text-[#F2F5FB]">
        Загрузка Island...
      </div>
    );
  }

  // Standalone Bottom Dock Island Window (?window=dock) renders ONLY the Bottom Dock
  if (isDockWindow) {
    return (
      <BottomDock
        shortcuts={shortcuts}
        controls={controls}
        audio={audio}
        notes={notes}
        timer={timer}
        metrics={metrics}
        media={media}
        mediaSessions={mediaSessions}
        forecast={forecast}
        dockTheme={normalizeDockTheme(settings.dockTheme)}
        dockWidgets={normalizeDockWidgets(settings.dockWidgets)}
        locale={resolveLocale(settings.language, osLocale)}
        isLightTheme={isLightTheme}
        accentColor={settings.accentColor}
        standaloneWindow={true}
        onNotify={showToast}
        onUpdateDockTheme={(th) => updateSettings({ dockTheme: th })}
        onUpdateDockWidgets={(ws) => updateSettings({ dockWidgets: ws })}
      />
    );
  }

  const locale = resolveLocale(settings.language, osLocale);
  const t = TRANSLATIONS[locale];

  // Standalone lazy Settings Window (?window=settings) renders ONLY the Settings view
  if (isSettingsWindow) {
    return (
      <>
        <SettingsModal
          embeddedWindow
          initialSection={settingsSection}
          settings={settings}
          audio={audio}
          cities={cities}
          isLightTheme={isLightTheme}
          t={t}
          onUpdateSettings={updateSettings}
          onUpdateAudio={updateAudio}
          onRemoveCity={async (id) => {
            await bridge.removeWeatherCity(id);
            setCities((prev) => prev.filter((c) => c.id !== id));
          }}
          onClose={() => {
            bridge.closeLazySettingsWindow().catch(() => {});
          }}
          onExitApp={() => {
            bridge.quitApp().catch(() => {});
          }}
          onNotify={showToast}
        />
        {toastMsg && (
          <div
            role="status"
            className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full border text-[12.5px] shadow-xl ${
              isLightTheme
                ? 'bg-white/95 border-slate-900/12 text-[#0D111A]'
                : 'bg-[#12151C]/95 border-[rgba(200,220,255,0.12)] text-[#F2F5FB]'
            }`}
          >
            {toastMsg}
          </div>
        )}
      </>
    );
  }

  const peekingHide = Boolean(
    settings.autoHide &&
      !autoHideAwake &&
      !expanded &&
      !activeCard &&
      !voiceRecording &&
      !screenRecording &&
      !commandOpen &&
      !allWidgetsOpen &&
      !settingsOpen &&
      !overlayMode &&
      !wallpaperOpen
  );

  return (
    <div
      className={`relative min-h-screen w-full overflow-hidden ${
        isTauri ? 'bg-transparent' : 'bg-[#0B0D12]'
      }`}
    >
      {/* Desktop Silk Wallpaper Stage (only shown in web preview; Tauri uses transparent Win32 window) */}
      {!isTauri && (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-cover bg-center pointer-events-none select-none"
          style={{
            backgroundImage: 'url(/src/assets/images/desktop_silk_backdrop_1796304959777.jpg)',
            filter: isLightTheme ? 'brightness(1.35) contrast(0.92)' : 'brightness(0.85)',
          }}
        />
      )}

      {/* Fullscreen Holiday Snow */}
      {settings.holidayMode !== 'off' && settings.holidaySnowOnScreen && (
        <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-10 overflow-hidden opacity-60">
          <LiquidEdgeCanvas
            width={1440}
            height={880}
            accentColor={settings.accentColor}
            isPlaying={false}
            isRainy={false}
            isExpanded={false}
            reaction="idle"
            enabled={false}
            holidaySnow={true}
            hoverPoint={{ x: 0, y: 0, active: false }}
          />
        </div>
      )}

      {/* Unified Top-Attached Morphing Canvas Island */}
      <IslandSurface
        expanded={expanded}
        hidden={islandHidden}
        peekingHide={peekingHide}
        notchMode={settings.notchMode}
        collapsedWidth={collapsedWidth}
        collapsedHeight={collapsedHeight}
        expandedWidth={panelWidth}
        expandedHeight={panelHeight}
        scalePct={settings.scalePct}
        isLightTheme={isLightTheme}
        accentColor={media.accentColor || settings.accentColor}
        isPlaying={media.isPlaying}
        isRainy={Boolean(forecast?.conditionCode.includes('rain'))}
        liquidEdgeEnabled={settings.character === 'liquid' || settings.keepLiquidEdgeWithCharacter}
        holidayGarland={settings.holidayMode !== 'off' && settings.holidayGarland}
        reaction={media.isPlaying ? 'music' : reaction}
        pullTargetRef={pullTargetRef}
        wakeSurfaceRef={wakeSurfaceRef}
        bodyHitRef={bodyHitRef}
        onAnimatingChange={handleAnimatingChange}
        collapsedContent={
          <CollapsedPill
            pillState={activePillState}
            settings={settings}
            weather={forecast}
            media={media}
            metrics={metrics}
            timer={timer}
            shelfCount={shelf.length}
            download={download}
            voiceRecording={voiceRecording}
            voiceRms={voiceRms}
            voiceElapsedSec={voiceElapsedSec}
            screenRecording={screenRecording}
            screenRecordSec={screenRecordSec}
            reaction={media.isPlaying ? 'music' : reaction}
            activeCard={activeCard}
            isLightTheme={isLightTheme}
            onExpand={handleExpandImmediate}
            onStopVoice={stopVoiceDictation}
            onStopScreenRecord={toggleScreenRecord}
            onDismissCard={handleDismissCard}
            onCardMouseEnter={handleCardMouseEnter}
            onCardMouseLeave={handleCardMouseLeave}
            onCardAction={handleCardAction}
            onFilesDropped={handleFilesDropped}
          />
        }
        expandedContent={
          <div
            data-testid="expanded-panel"
            style={{
              width: `${panelWidth}px`,
              height: `${panelHeight}px`,
              opacity: settings.expandedOpacity / 100,
            }}
            className={`flex flex-col overflow-hidden ${
              isLightTheme ? 'text-[#0D111A]' : 'text-[#F2F5FB]'
            }`}
          >
            <PanelHeader
              activeTab={activeTab}
              enabledTabs={settings.enabledTabs}
              shelfCount={shelf.length}
              pinned={pinned}
              voiceRecording={voiceRecording}
              isLightTheme={isLightTheme}
              t={t}
              onSelectTab={setActiveTab}
              onOpenWallpapers={openWallpaperGallery}
              onToggleVoice={toggleVoiceDictation}
              onTogglePin={handleTogglePin}
              onOpenSettings={handleOpenSettingsGeneral}
            />

            <div className="h-[392px] overflow-hidden">
              {visitedTabs.home && (
                <div className={activeTab === 'home' ? 'h-full' : 'hidden'}>
                  <HomeTab
                    settings={settings}
                    media={media}
                    mediaSessions={mediaSessions}
                    audio={audio}
                    shortcuts={shortcuts}
                    isLightTheme={isLightTheme}
                    t={t}
                    onMediaUpdate={setMedia}
                    onSwitchMediaSession={switchMediaSession}
                    onRefreshMedia={refreshSmtcNow}
                    onRefreshAudio={refreshAudio}
                    onAudioChange={updateAudio}
                    onSessionVolumeChange={handleSessionVolumeChange}
                    onOpenOverlay={openOverlayClean}
                    onFullscreenShot={handleFullscreenShot}
                    onCleanClipboard={handleCleanClipboard}
                    onToggleScreenRecord={toggleScreenRecord}
                    screenRecording={screenRecording}
                    onOpenCommandBar={() => setCommandOpen(true)}
                    onOpenDragShiftPreview={
                      !isTauri
                        ? () => {
                            setExpanded(false);
                            setDragshiftPreviewOpen(true);
                          }
                        : undefined
                    }
                    onAddShortcut={async (sc) => {
                      try {
                        const created = await bridge.addShortcut(sc);
                        setShortcuts((prev) => [...prev, created]);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Не удалось добавить программу');
                      }
                    }}
                    onDeleteShortcut={async (id) => {
                      try {
                        await bridge.deleteShortcut(id);
                        setShortcuts((prev) => prev.filter((x) => x.id !== id));
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Не удалось удалить ярлык');
                      }
                    }}
                  />
                </div>
              )}

              {visitedTabs.clipboard && (
                <div className={activeTab === 'clipboard' ? 'h-full' : 'hidden'}>
                  <ClipboardTab
                    items={clipboard}
                    isLightTheme={isLightTheme}
                    t={t}
                    onPasteItem={async (item, copyOnly) => {
                      await bridge.pasteIntoActiveWindow(item.content);
                      showToast(copyOnly ? 'Скопировано в буфер' : t.clipboard.pastedToast);
                    }}
                    onTogglePin={async (id, pin) => {
                      await bridge.togglePinClipboard(id, pin);
                      setClipboard((prev) => prev.map((x) => (x.id === id ? { ...x, pinned: pin } : x)));
                    }}
                    onDeleteItem={async (id) => {
                      await bridge.deleteClipboard(id);
                      setClipboard((prev) => prev.filter((x) => x.id !== id));
                    }}
                    onClearUnpinned={async () => {
                      await bridge.deleteClipboard('unpinned');
                      setClipboard((prev) => prev.filter((x) => x.pinned));
                    }}
                  />
                </div>
              )}

              {visitedTabs.shelf && (
                <div className={activeTab === 'shelf' ? 'h-full' : 'hidden'}>
                  <ShelfTab
                    items={shelf}
                    isLightTheme={isLightTheme}
                    t={t}
                    onUploadFiles={async (files) => {
                      const added = await bridge.uploadShelfFiles(files, 'pc');
                      setShelf((prev) => mergeUniqueById(added, prev));
                    }}
                    onDeleteItem={async (id) => {
                      await bridge.deleteShelfItem(id);
                      setShelf((prev) => prev.filter((x) => x.id !== id));
                    }}
                    onClearAll={async () => {
                      await bridge.deleteShelfItem('all');
                      setShelf([]);
                    }}
                  />
                </div>
              )}

              {visitedTabs.text && (
                <div className={activeTab === 'text' ? 'h-full' : 'hidden'}>
                  <TextTab
                    value={textDraft}
                    onChange={setTextDraft}
                    clipboardLatest={clipboard[0]?.content}
                    isLightTheme={isLightTheme}
                    t={t}
                    onNotify={showToast}
                  />
                </div>
              )}

              {visitedTabs.chat && (
                <div className={activeTab === 'chat' ? 'h-full' : 'hidden'}>
                  <ChatTab
                    settings={settings}
                    threads={chatThreads}
                    isLightTheme={isLightTheme}
                    t={t}
                    pendingPrompt={pendingChatPrompt}
                    onConsumePendingPrompt={() => setPendingChatPrompt(null)}
                    onUpdateThreads={setChatThreads}
                    onUpdateSettings={updateSettings}
                    onToggleVoice={toggleVoiceDictation}
                    onOpenAiSettings={() => openSettings('ai')}
                    onNotify={showToast}
                  />
                </div>
              )}

              {visitedTabs.note && (
                <div className={activeTab === 'note' ? 'h-full' : 'hidden'}>
                  <NoteTab
                    folders={notes}
                    timer={timer}
                    reminders={reminders}
                    isLightTheme={isLightTheme}
                    t={t}
                    onSaveFolder={async (folder) => {
                      const saved = await bridge.saveNoteFolder(folder);
                      setNotes((prev) => {
                        const exists = prev.some((x) => x.id === saved.id);
                        return exists ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved];
                      });
                    }}
                    onDeleteFolder={async (id) => {
                      await bridge.deleteNoteFolder(id);
                      setNotes((prev) => prev.filter((x) => x.id !== id));
                    }}
                    onUpdateTimer={setTimer}
                    onAddReminder={async (text, dueAt, repeatRule) => {
                      const created = await bridge.createReminder(text, dueAt, repeatRule);
                      setReminders((prev) => [...prev, created]);
                    }}
                    onToggleReminder={async (id, completed) => {
                      await bridge.updateReminder(id, { completed });
                      setReminders((prev) => prev.map((x) => (x.id === id ? { ...x, completed } : x)));
                    }}
                    onDeleteReminder={async (id) => {
                      await bridge.deleteReminder(id);
                      setReminders((prev) => prev.filter((x) => x.id !== id));
                    }}
                    onNotify={showToast}
                  />
                </div>
              )}

              {visitedTabs.weather && (
                <div className={activeTab === 'weather' ? 'h-full' : 'hidden'}>
                  <WeatherTab
                    cities={cities}
                    activeCity={activeCity}
                    forecast={forecast}
                    loading={weatherLoading}
                    isLightTheme={isLightTheme}
                    t={t}
                    onSelectCity={setActiveCity}
                    onAddCity={async (c) => {
                      const saved = await bridge.addWeatherCity(c);
                      setCities((prev) => [...prev.filter((x) => x.id !== saved.id), saved]);
                      setActiveCity(saved);
                    }}
                    onRefresh={() => refreshWeather(activeCity)}
                  />
                </div>
              )}

              {visitedTabs.controls && (
                <div className={activeTab === 'controls' ? 'h-full' : 'hidden'}>
                  <ControlsTab
                    controls={controls}
                    metrics={metrics}
                    autoStart={settings.autoStart}
                    isLightTheme={isLightTheme}
                    t={t}
                    onUpdateControls={updateControls}
                    onRefreshControls={refreshControls}
                    onConnectWifi={handleConnectWifi}
                    onConnectBluetoothDevice={handleConnectBluetoothDevice}
                    onOpenBluetoothSettings={handleOpenBluetoothSettings}
                    onOpenTaskManager={handleOpenTaskManager}
                    onToggleDarkTheme={() => {
                      const nextDark = !controls.windowsDarkTheme;
                      updateControls({ windowsDarkTheme: nextDark });
                      updateSettings({ theme: nextDark ? 'dark' : 'light' });
                    }}
                    onToggleAutoStart={(enabled) => updateSettings({ autoStart: enabled })}
                    onOpenAutostartTab={() => openSettings('autostart')}
                    onOpenWallpapers={openWallpaperGallery}
                    onNotify={showToast}
                  />
                </div>
              )}
            </div>
          </div>
        }
      />

      {/* Compact Bottom Dock Island in Web preview (Tauri uses dedicated bottom "dock" window) */}
      {!isTauri && (
        <BottomDock
          shortcuts={shortcuts}
          controls={controls}
          audio={audio}
          notes={notes}
          timer={timer}
          metrics={metrics}
          media={media}
          mediaSessions={mediaSessions}
          forecast={forecast}
          dockTheme={normalizeDockTheme(settings.dockTheme)}
          dockWidgets={normalizeDockWidgets(settings.dockWidgets)}
          locale={locale}
          isLightTheme={isLightTheme}
          accentColor={settings.accentColor}
          onNotify={showToast}
          onOpenTab={(tab) => {
            setIslandHidden(false);
            setExpanded(true);
            setActiveTab(tab);
          }}
          onOpenCommandBar={() => {
            setIslandHidden(false);
            setCommandOpen(true);
          }}
          onOpenAllWidgets={() => {
            setIslandHidden(false);
            setAllWidgetsOpen(true);
          }}
          onTimerToggle={handleToggleTimer}
          onTimerReset={handleResetTimer}
          onToggleWifi={() => updateControls({ wifiEnabled: !controls.wifiEnabled })}
          onToggleBluetooth={() => updateControls({ bluetoothEnabled: !controls.bluetoothEnabled })}
          onConnectWifi={handleConnectWifi}
          onConnectBluetoothDevice={handleConnectBluetoothDevice}
          onMediaPlayPause={() =>
            setMedia((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))
          }
          onMediaSwitchOrNext={() => showToast('Переключён медиа-источник')}
          onUpdateAudio={updateAudio}
          onUpdateDockTheme={(th) => updateSettings({ dockTheme: th })}
          onUpdateDockWidgets={(ws) => updateSettings({ dockWidgets: ws })}
        />
      )}

      {/* Subtle Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          className={`fixed ${isTauri ? 'bottom-6' : 'bottom-20'} left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-[#12151C]/95 border border-[rgba(200,220,255,0.12)] text-[#F2F5FB] text-[12.5px] shadow-xl`}
        >
          {toastMsg}
        </div>
      )}

      {/* Command Bar Modal (Alt+Space) */}
      <CommandBar
        open={commandOpen}
        settings={settings}
        controls={controls}
        shortcuts={shortcuts}
        isLightTheme={isLightTheme}
        t={t}
        onClose={() => setCommandOpen(false)}
        onOpenOverlay={openOverlayClean}
        onFullscreenShot={handleFullscreenShot}
        onUpdateSettings={updateSettings}
        onUpdateControls={updateControls}
        onToggleTheme={() => {
          const nextDark = !controls.windowsDarkTheme;
          updateControls({ windowsDarkTheme: nextDark });
          updateSettings({ theme: nextDark ? 'dark' : 'light' });
        }}
        onStartTimer={(sec, label) => {
          setTimer({
            label,
            totalSec: sec,
            remainingSec: sec,
            running: true,
            endTimeMs: Date.now() + sec * 1000,
          });
          showToast(`Таймер «${label}» запущен`);
        }}
        onAskAi={(q) => {
          setPendingChatPrompt({ id: Date.now(), text: q });
          setExpanded(true);
          setActiveTab('chat');
        }}
        onToggleMic={() => {
          updateAudio({ micMuted: !audio.micMuted });
          showToast(audio.micMuted ? 'Микрофон включён' : 'Микрофон выключен');
        }}
        onLockScreen={() => {
          bridge.triggerPowerAction('lock').catch(() => {});
          showToast('Экран заблокирован');
        }}
        onOpenTaskManager={handleOpenTaskManager}
        onOpenWallpapers={openWallpaperGallery}
      />

      {/* Web Preview Task Manager Snapshot Modal (Tauri launches native taskmgr.exe directly) */}
      {!isTauri && taskMgrData && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setTaskMgrData(null)}
        >
          <div
            role="dialog"
            aria-label="Диспетчер задач"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] rounded-[22px] bg-[#0B0D12] border border-[rgba(200,220,255,0.12)] shadow-2xl overflow-hidden text-[#F2F5FB]"
          >
            <div className="px-5 py-3.5 border-b border-white/8 flex items-center justify-between">
              <div>
                <div className="text-[14px] font-semibold">Диспетчер задач · {taskMgrData.hostname || 'PC'}</div>
                <div className="text-[11.5px] text-[#858EA3]">
                  Ядер: {taskMgrData.cpuCount ?? '-'} · Память: {taskMgrData.memUsedPct ?? 0}% ({taskMgrData.totalMemGb ?? 0} ГБ)
                  {typeof taskMgrData.uptimeSec === 'number' ? ` · Аптайм: ${formatUptimeLabel(taskMgrData.uptimeSec)}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTaskMgrData(null)}
                className="px-3 py-1 rounded-xl bg-[#181C26] hover:bg-[#232836] text-[12px] text-[#CBD5E1] cursor-pointer"
              >
                Закрыть
              </button>
            </div>
            <div className="p-3 max-h-[300px] overflow-y-auto island-scroll">
              <div className="grid grid-cols-[1fr_72px_72px_72px] text-[11px] text-[#858EA3] px-3 py-1.5 border-b border-white/6">
                <span>Процесс</span>
                <span className="text-right">PID</span>
                <span className="text-right">CPU %</span>
                <span className="text-right">RAM %</span>
              </div>
              {(taskMgrData.processes || []).map((p) => (
                <div
                  key={p.pid}
                  className="grid grid-cols-[1fr_72px_72px_72px] text-[12px] px-3 py-1.5 rounded-lg hover:bg-white/4 tabular-nums"
                >
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-right text-[#858EA3]">{p.pid}</span>
                  <span className="text-right">{p.cpu.toFixed(1)}</span>
                  <span className="text-right text-[#858EA3]">{p.mem.toFixed(1)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Lazy Screen Selection Overlay */}
      {overlayMode && (
        <ScreenOverlay
          mode={overlayMode}
          isLightTheme={isLightTheme}
          onClose={() => setOverlayMode(null)}
          onError={showToast}
          onCapturedImage={(url, w, h) => {
            bridge
              .addClipboardItem({
                kind: 'image',
                content: `Скриншот ${w}×${h}`,
                previewText: `Скриншот области ${w}×${h}`,
                imageUrl: url,
                sourceApp: 'Island Capture',
              })
              .then((c) => setClipboard((prev) => mergeUniqueById([c], prev)));
            pushLiveCard({
              type: 'screenshot',
              title: 'Скриншот готов',
              subtitle: `В буфере и в папке · ${w}×${h}`,
              imageUrl: url,
              accentColor: '#22C55E',
            });
          }}
          onOcrResult={(txt) => {
            navigator.clipboard?.writeText(txt).catch(() => {});
            bridge
              .addClipboardItem({ kind: 'text', content: txt, previewText: txt, sourceApp: 'Windows OCR' })
              .then((c) => setClipboard((prev) => mergeUniqueById([c], prev)));
            showToast('Текст с экрана скопирован в буфер');
          }}
          onQrResult={(txt) => {
            navigator.clipboard?.writeText(txt).catch(() => {});
            bridge
              .addClipboardItem({ kind: 'text', content: txt, previewText: txt, sourceApp: 'QR Scanner' })
              .then((c) => setClipboard((prev) => mergeUniqueById([c], prev)));
            showToast(`QR распознан: ${txt}`);
          }}
          onColorPicked={(hex, rgb) => {
            navigator.clipboard?.writeText(hex).catch(() => {});
            bridge
              .addClipboardItem({
                kind: 'color',
                content: hex,
                previewText: hex,
                colorHex: hex,
                sourceApp: 'Color Picker',
              })
              .then((c) => setClipboard((prev) => mergeUniqueById([c], prev)));
            pushLiveCard({
              type: 'color_picker',
              title: `${hex} · в буфере`,
              subtitle: rgb,
              colorHex: hex,
              colorPalette: Array.from(new Set([hex, '#6E87FF', '#22C55E', '#F5A623', '#E11D64'])).slice(0, 4),
              accentColor: '#22C55E',
              actionLabel: 'Копировать',
            });
          }}
        />
      )}

      {/* Interactive Wallpaper Switcher Gallery Overlay */}
      <WallpaperOverlay
        open={wallpaperOpen}
        settings={settings}
        t={t}
        onClose={() => setWallpaperOpen(false)}
        onUpdateSettings={updateSettings}
        onNotify={showToast}
      />

      {/* LumaBar-style All Widgets Constructor Modal */}
      <AllWidgetsModal
        open={allWidgetsOpen}
        dockTheme={normalizeDockTheme(settings.dockTheme)}
        activeWidgets={normalizeDockWidgets(settings.dockWidgets)}
        locale={locale}
        t={t}
        controls={controls}
        audio={audio}
        notes={notes}
        timer={timer}
        metrics={metrics}
        media={media}
        forecast={forecast}
        accentColor={settings.accentColor}
        onToggleWidget={(id) => {
          const cur = normalizeDockWidgets(settings.dockWidgets);
          updateSettings({ dockWidgets: toggleDockWidget(cur, id) });
        }}
        onResetWidgets={() => updateSettings({ dockWidgets: DEFAULT_DOCK_WIDGETS })}
        onChangeDockTheme={(th) => updateSettings({ dockTheme: th })}
        onClose={() => setAllWidgetsOpen(false)}
      />

      {/* Lazy Settings Window in Web Preview (in Tauri opens standalone native window) */}
      {!isTauri && settingsOpen && (
        <SettingsModal
          initialSection={settingsSection}
          isLightTheme={isLightTheme}
          settings={settings}
          audio={audio}
          cities={cities}
          t={t}
          onUpdateSettings={updateSettings}
          onUpdateAudio={updateAudio}
          onRemoveCity={async (id) => {
            await bridge.removeWeatherCity(id);
            setCities((prev) => prev.filter((c) => c.id !== id));
          }}
          onClose={() => {
            setSettingsOpen(false);
          }}
          onExitApp={() => {
            setSettingsOpen(false);
            setExpanded(false);
            setPinned(false);
            showToast('Island свёрнут в трей');
          }}
          onNotify={showToast}
        />
      )}
      {/* Web Preview DragShift Radial Wheel (Shift+D or Quick Actions) */}
      {!isTauri && (
        <DragShiftOverlay
          previewOpen={dragshiftPreviewOpen}
          onPreviewClose={() => setDragshiftPreviewOpen(false)}
          onPreviewExecute={(action, files, fileSizes) => {
            const res = buildDragShiftPreviewResult(action, files, fileSizes);
            const sizeDelta = formatFileSizeDelta(res.beforeBytes, res.afterBytes);
            const countPrefix = res.inputCount > 1 ? `${res.inputCount} ф. · ` : '';
            pushLiveCard({
              type: 'dragshift_done',
              title: res.outputName,
              subtitle: `Готово · ${res.actionLabel} · ${countPrefix}${sizeDelta}`,
              accentColor: '#22C55E',
              actionLabel: 'Открыть',
              secondaryLabel: 'В папку',
              payload: {
                outputPath: res.outputPath,
                folderPath: res.folderPath,
                createdPaths: res.createdPaths,
              },
            });
            setReaction('done');
            window.setTimeout(() => setReaction('idle'), 1600);
          }}
        />
      )}
    </div>
  );
}
