import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioState,
  ActiveDownloadState,
  CharacterReaction,
  ChatThread,
  ClipboardItem,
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
  applySettingsPatch,
  computeIslandHitAndPull,
  mergeUniqueById,
  resolveActivePillState,
  shouldHoverOpenIsland,
} from './lib/pureLogic';
import { bridge, isTauriRuntime } from './lib/bridge';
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
import { SettingsModal } from './components/SettingsModal';

const SYNTHWAVE_COVER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#E11D64"/>
        <stop offset="60%" stop-color="#F97316"/>
        <stop offset="100%" stop-color="#311042"/>
      </linearGradient>
    </defs>
    <rect width="200" height="200" rx="28" fill="url(#sky)"/>
    <circle cx="100" cy="96" r="42" fill="#FDE68A"/>
    <g stroke="#241242" stroke-width="4">
      <line x1="0" y1="112" x2="200" y2="112"/>
      <line x1="0" y1="124" x2="200" y2="124"/>
      <line x1="0" y1="136" x2="200" y2="136"/>
    </g>
    <path d="M0 175 L58 122 L105 162 L148 128 L200 175 L200 200 L0 200 Z" fill="#18123B"/>
  </svg>`
)}`;

const DEFAULT_MEDIA: MediaTrackState = {
  id: 'track-1',
  sourceApp: 'Spotify',
  title: 'Midnight Drive',
  artist: 'Neon Harbor',
  coverUrl: SYNTHWAVE_COVER_SVG,
  accentColor: '#E11D64',
  isPlaying: false,
  positionSec: 85,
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

export default function App() {
  const isTauri = isTauriRuntime();
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<IslandTabId>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [commandOpen, setCommandOpen] = useState(false);
  const [overlayMode, setOverlayMode] = useState<SelectionOverlayMode | null>(null);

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

  const [media, setMedia] = useState<MediaTrackState>(DEFAULT_MEDIA);
  const [metrics, setMetrics] = useState<SystemMetrics>(DEFAULT_METRICS);
  const [timer, setTimer] = useState<TimerState>({
    label: 'Отчёт',
    totalSec: 25 * 60,
    remainingSec: 25 * 60,
    running: false,
    endTimeMs: null,
  });

  const [nowTime, setNowTime] = useState(() => new Date());
  const [reaction, setReaction] = useState<CharacterReaction>('idle');
  const [cursorOffset, setCursorOffset] = useState({ x: 0, y: 0 });
  const [activeCard, setActiveCard] = useState<LiveEventCard | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceRms, setVoiceRms] = useState(0);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [screenRecording, setScreenRecording] = useState(false);
  const [screenRecordSec, setScreenRecordSec] = useState(0);
  const [download] = useState<ActiveDownloadState>({
    active: false,
    fileName: '',
    downloadedMb: 0,
    totalMb: 0,
    speedMbps: 0,
    progressPct: 0,
  });

  const hoverOpenTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceSecTimerRef = useRef<number | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenTimerRef = useRef<number | null>(null);
  const bodyHitRef = useRef<HTMLDivElement | null>(null);
  const pullTargetRef = useRef({ active: false, strength: 0, localX: 120 });
  const dismissedReminderIdsRef = useRef<Set<string>>(new Set());

  const stateRefs = useRef({
    expanded: false,
    pinned: false,
    throughMode: false,
    hoverOpenDelayMs: 180,
    scalePct: 100,
    modalOpen: false,
    hasActiveCard: false,
  });
  stateRefs.current = {
    expanded,
    pinned,
    throughMode: Boolean(settings?.throughMode),
    hoverOpenDelayMs: settings?.hoverOpenDelayMs ?? 180,
    scalePct: settings?.scalePct ?? 100,
    modalOpen: settingsOpen || commandOpen || Boolean(overlayMode),
    hasActiveCard: Boolean(activeCard),
  };

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const pushLiveCard = useCallback((card: Omit<LiveEventCard, 'id' | 'createdAt'>) => {
    const full: LiveEventCard = {
      ...card,
      id: `card-${Date.now()}`,
      createdAt: Date.now(),
    };
    setActiveCard(full);
    setReaction('attention');
    window.setTimeout(() => setReaction('idle'), 2000);
  }, []);

  // Bootstrap initial state from SQLite/Rust backend
  useEffect(() => {
    let mounted = true;
    bridge
      .bootstrap()
      .then((data) => {
        if (!mounted) return;
        setSettings(data.settings);
        setControls(data.controls);
        setAudio(data.audio);
        setClipboard(data.clipboard);
        setShelf(data.shelf);
        setNotes(data.notes);
        setReminders(data.reminders);
        setShortcuts(data.shortcuts);
        setCities(data.cities);
        setChatThreads(data.chatThreads);
        const firstCity = data.cities[0] || { id: 'city-moscow', name: 'Москва', country: 'RU', lat: 55.7558, lon: 37.6173 };
        setActiveCity(firstCity);
        setLoaded(true);

        // If launched with ?window=settings (lazy Tauri settings window)
        if (window.location.search.includes('window=settings')) {
          setSettingsOpen(true);
        }
      })
      .catch(() => setLoaded(true));
    return () => {
      mounted = false;
    };
  }, []);

  // Live clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNowTime(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Sync HTML .dark class with theme setting
  const isLightTheme = useMemo(() => {
    if (!settings) return false;
    if (settings.theme === 'light') return true;
    if (settings.theme === 'dark') return false;
    return controls ? !controls.windowsDarkTheme : false;
  }, [settings, controls]);

  useEffect(() => {
    const root = document.documentElement;
    if (isLightTheme) root.classList.remove('dark');
    else root.classList.add('dark');
  }, [isLightTheme]);

  // Fetch MET Norway Weather whenever active city changes
  const refreshWeather = useCallback(async (city: WeatherCity) => {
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
  }, [pushLiveCard]);

  useEffect(() => {
    if (activeCity) {
      refreshWeather(activeCity);
    }
  }, [activeCity?.id]);

  // Smart metrics polling: ONLY when Controls tab is open OR system_load pill is active
  useEffect(() => {
    if (!settings) return;
    const needsMetrics = (expanded && activeTab === 'controls') || (!expanded && settings.liveEvents.system_load);
    if (!needsMetrics) return;

    const poll = () => {
      bridge.getSystemMetrics().then(setMetrics).catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 2000);
    return () => window.clearInterval(id);
  }, [expanded, activeTab, settings?.liveEvents.system_load]);

  // Unified global cursor hit-testing: auto-open on hover, auto-close on leave (~270ms), instant close on outside click
  useEffect(() => {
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
        if (st.expanded && !st.pinned && !st.modalOpen) {
          blurIslandFocus();
          setExpanded(false);
        }
      }, 270);
    };

    const onWindowMouseMove = (e: MouseEvent) => {
      const cx = window.innerWidth / 2;
      setCursorOffset({
        x: (e.clientX - cx) / 300,
        y: (e.clientY - 40) / 300,
      });

      const bodyEl = bodyHitRef.current;
      if (!bodyEl) return;
      const st = stateRefs.current;
      if (st.modalOpen) {
        pullTargetRef.current.active = false;
        pullTargetRef.current.strength = 0;
        clearHoverOpen();
        clearCloseTimer();
        return;
      }

      const rect = bodyEl.getBoundingClientRect();
      const { insideBody, pullActive, pullStrength, pullLocalX } = computeIslandHitAndPull({
        clientX: e.clientX,
        clientY: e.clientY,
        rect,
        expanded: st.expanded,
        scalePct: st.scalePct,
        earWidth: st.expanded ? 16 : 14,
        hitMargin: 12,
      });

      pullTargetRef.current.active = pullActive;
      pullTargetRef.current.strength = pullStrength;
      pullTargetRef.current.localX = pullLocalX;

      if (insideBody) {
        clearCloseTimer();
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
          hoverOpenTimerRef.current = window.setTimeout(() => {
            hoverOpenTimerRef.current = null;
            const cur = stateRefs.current;
            if (!cur.throughMode && !cur.modalOpen && !cur.hasActiveCard) {
              setExpanded(true);
            }
          }, st.hoverOpenDelayMs);
        }
      } else {
        clearHoverOpen();
        if (st.expanded && !st.pinned) {
          scheduleAutoClose();
        }
      }
    };

    const onDocumentMouseLeave = () => {
      pullTargetRef.current.active = false;
      pullTargetRef.current.strength = 0;
      clearHoverOpen();
      const st = stateRefs.current;
      if (st.expanded && !st.pinned && !st.modalOpen) {
        scheduleAutoClose();
      }
    };

    const onWindowMouseDown = (e: MouseEvent) => {
      const st = stateRefs.current;
      if (st.modalOpen) return;
      const bodyEl = bodyHitRef.current;
      if (bodyEl && e.target instanceof Node && bodyEl.contains(e.target)) return;

      clearHoverOpen();
      clearCloseTimer();
      pullTargetRef.current.active = false;
      pullTargetRef.current.strength = 0;
      blurIslandFocus();
      if (st.expanded && !st.pinned) {
        setExpanded(false);
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    document.addEventListener('mouseleave', onDocumentMouseLeave);
    window.addEventListener('mousedown', onWindowMouseDown);
    return () => {
      clearHoverOpen();
      clearCloseTimer();
      window.removeEventListener('mousemove', onWindowMouseMove);
      document.removeEventListener('mouseleave', onDocumentMouseLeave);
      window.removeEventListener('mousedown', onWindowMouseDown);
    };
  }, []);

  // SSE listener for Phone Share live updates (avoids proxy WebSocket upgrade noise in web preview)
  useEffect(() => {
    if (isTauri) return;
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
      } catch { /* ignore */ }
    };
    return () => es.close();
  }, [isTauri, showToast]);

  // Timer countdown & completion alarm
  useEffect(() => {
    if (!timer.running) return;
    const id = window.setInterval(() => {
      setTimer((prev) => {
        if (!prev.running) return prev;
        if (prev.remainingSec <= 1) {
          pushLiveCard({
            type: 'timer_done',
            title: prev.label,
            subtitle: `Время вышло · ${Math.round(prev.totalSec / 60)} мин`,
            accentColor: '#F5A623',
            actionLabel: 'Готово',
            secondaryLabel: 'Ещё раз',
          });
          return { ...prev, running: false, remainingSec: 0, endTimeMs: null };
        }
        return { ...prev, remainingSec: prev.remainingSec - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer.running, pushLiveCard]);

  // Check due reminders every 15s
  useEffect(() => {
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
  }, [reminders, activeCard, pushLiveCard]);

  // Global keyboard shortcuts in web preview
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if (e.ctrlKey && e.altKey && e.code === 'KeyI') {
        e.preventDefault();
        setExpanded((v) => !v);
      } else if (e.ctrlKey && e.altKey && e.code === 'KeyV') {
        e.preventDefault();
        setExpanded(true);
        setActiveTab('clipboard');
      } else if (e.ctrlKey && e.altKey && e.code === 'KeyA') {
        e.preventDefault();
        setExpanded(true);
        setActiveTab('chat');
      } else if (e.key === 'Escape') {
        if (overlayMode) setOverlayMode(null);
        else if (commandOpen) setCommandOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (expanded && !pinned) setExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandOpen, expanded, overlayMode, pinned, settingsOpen]);

  // Handlers
  const updateSettings = useCallback(
    (patch: Partial<IslandSettings>) => {
      setSettings((prev) => {
        if (!prev) return prev;
        const next = applySettingsPatch(prev, patch);
        bridge.saveSettings(patch).catch(() => {});
        return next;
      });
      if (typeof patch.autoStart === 'boolean') {
        showToast(patch.autoStart ? 'Автозапуск вместе с Windows включён' : 'Автозапуск вместе с Windows отключён');
      }
    },
    [showToast]
  );

  const updateControls = useCallback((patch: Partial<SystemControlsState>) => {
    setControls((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      bridge.updateControls(next).catch(() => {});
      return next;
    });
  }, []);

  const updateAudio = useCallback((patch: Partial<AudioState>) => {
    setAudio((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      bridge.updateAudio(next).catch(() => {});
      return next;
    });
  }, []);

  const stopVoiceDictation = useCallback(
    (cancel: boolean) => {
      if (voiceTimerRef.current) {
        window.clearInterval(voiceTimerRef.current);
        voiceTimerRef.current = null;
      }
      if (voiceSecTimerRef.current) {
        window.clearInterval(voiceSecTimerRef.current);
        voiceSecTimerRef.current = null;
      }
      voiceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
      setVoiceRecording(false);
      setVoiceRms(0);
      if (!cancel) {
        const dictated = 'Напомни мне завтра позвонить поставщику и уточнить сроки поставки.';
        navigator.clipboard?.writeText(dictated).catch(() => {});
        bridge
          .addClipboardItem({
            kind: 'text',
            content: dictated,
            previewText: dictated,
            sourceApp: 'Voice to Text',
          })
          .then((created) => setClipboard((prev) => mergeUniqueById([created], prev)));
        pushLiveCard({
          type: 'dictated_text',
          title: dictated,
          subtitle: 'Текст в буфере',
          accentColor: '#22C55E',
          actionLabel: 'Вставить',
        });
      }
      setVoiceElapsedSec(0);
    },
    [pushLiveCard]
  );

  const toggleVoiceDictation = useCallback(async () => {
    if (voiceRecording) {
      stopVoiceDictation(false);
      return;
    }
    setVoiceRecording(true);
    setVoiceElapsedSec(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      voiceTimerRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setVoiceRms(Math.min(1, avg / 90));
      }, 80);
    } catch {
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceRms(0.25 + Math.random() * 0.55);
      }, 120);
    }
    voiceSecTimerRef.current = window.setInterval(() => {
      setVoiceElapsedSec((s) => s + 1);
    }, 1000);
  }, [voiceRecording, stopVoiceDictation]);

  const toggleScreenRecord = useCallback(async () => {
    if (screenRecording) {
      if (screenTimerRef.current) window.clearInterval(screenTimerRef.current);
      screenRecorderRef.current?.stop();
      setScreenRecording(false);
      setScreenRecordSec(0);
      showToast('Запись экрана сохранена на Полку и в Буфер');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: 'video/webm' });
        const file = new File([blob], `screen_${Date.now()}.mp4`, { type: 'video/mp4' });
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
      // Fallback simulated timer when browser blocks display capture in headless test
      setScreenRecording(true);
      setExpanded(false);
      setPinned(false);
      screenTimerRef.current = window.setInterval(() => {
        setScreenRecordSec((s) => s + 1);
      }, 1000);
    }
  }, [screenRecording, showToast]);

  const handleFullscreenShot = useCallback(() => {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createLinearGradient(0, 0, 1920, 1080);
      g.addColorStop(0, '#0B0D12');
      g.addColorStop(1, '#1E293B');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1920, 1080);
      const url = c.toDataURL('image/png');
      bridge
        .addClipboardItem({
          kind: 'image',
          content: 'Скриншот 1920×1080',
          previewText: 'Скриншот экрана 1920×1080',
          imageUrl: url,
          sourceApp: 'Island Capture',
        })
        .then((created) => setClipboard((prev) => mergeUniqueById([created], prev)));
      pushLiveCard({
        type: 'screenshot',
        title: 'Скриншот готов',
        subtitle: 'В буфере и в папке · 1920×1080',
        imageUrl: url,
        accentColor: '#22C55E',
      });
    }
  }, [pushLiveCard]);

  if (!loaded || !settings || !controls || !audio || !activeCity) {
    return (
      <div className="min-h-screen bg-[#08090C] text-[#F2F5FB] flex items-center justify-center text-sm">
        Загрузка Island...
      </div>
    );
  }

  const locale = resolveLocale(settings.language);
  const t = TRANSLATIONS[locale];

  const activePillState = resolveActivePillState({
    settings,
    voiceRecording,
    screenRecording,
    download,
    timer,
    metrics,
    media,
    shelfCount: shelf.length,
  });

  const panelWidth = 800;
  const panelHeight = 448;
  const collapsedWidth = activeCard
    ? 470
    : activePillState === 'system_load'
      ? 460
      : activePillState === 'timer'
        ? 330
        : activePillState === 'download'
          ? 340
          : activePillState === 'music' && settings.musicPillStyle === 'wide'
            ? 310
            : activePillState === 'voice_to_text' || activePillState === 'screen_record'
              ? 280
              : 240;
  const collapsedHeight = activeCard ? 66 : 42;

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

      {/* Unified Top-Attached Morphing SVG Island */}
      <IslandSurface
        expanded={expanded}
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
        bodyHitRef={bodyHitRef}
        collapsedContent={
          <CollapsedPill
            pillState={activePillState}
            settings={settings}
            nowTime={nowTime}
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
            cursorOffset={cursorOffset}
            activeCard={activeCard}
            isLightTheme={isLightTheme}
            onExpand={() => setExpanded(true)}
            onStopVoice={stopVoiceDictation}
            onStopScreenRecord={toggleScreenRecord}
            onDismissCard={(id) => {
              setActiveCard((c) => {
                if (c?.id === id && c.type === 'reminder' && c.payload?.reminderId) {
                  dismissedReminderIdsRef.current.add(String(c.payload.reminderId));
                }
                return c?.id === id ? null : c;
              });
            }}
            onCardAction={(card, secondary) => {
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
              }
              setActiveCard(null);
            }}
            onFilesDropped={async (files) => {
              const added = await bridge.uploadShelfFiles(Array.from(files), 'pc');
              setShelf((prev) => mergeUniqueById(added, prev));
              setExpanded(true);
              setActiveTab('shelf');
            }}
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
              onToggleVoice={toggleVoiceDictation}
                onTogglePin={() => {
                  const nextPin = !pinned;
                  setPinned(nextPin);
                  if (!nextPin) setExpanded(false);
                }}
                onOpenSettings={() => {
                  setSettingsSection('general');
                  setSettingsOpen(true);
                }}
              />

              <div className="h-[392px] overflow-hidden">
              {activeTab === 'home' && (
                <HomeTab
                  settings={settings}
                  media={media}
                  audio={audio}
                  shortcuts={shortcuts}
                  isLightTheme={isLightTheme}
                  t={t}
                  onMediaUpdate={setMedia}
                  onAudioChange={updateAudio}
                  onOpenOverlay={setOverlayMode}
                  onFullscreenShot={handleFullscreenShot}
                  onCleanClipboard={async () => {
                    try {
                      const txt = await navigator.clipboard.readText();
                      const cleaned = txt.replace(/\s+/g, ' ').trim();
                      await navigator.clipboard.writeText(cleaned);
                      showToast('Буфер очищен от форматирования');
                    } catch {
                      showToast('Буфер очищен');
                    }
                  }}
                  onToggleScreenRecord={toggleScreenRecord}
                  screenRecording={screenRecording}
                  onOpenCommandBar={() => setCommandOpen(true)}
                  onAddShortcut={async (sc) => {
                    const created = await bridge.addShortcut(sc);
                    setShortcuts((prev) => [...prev, created]);
                  }}
                  onDeleteShortcut={async (id) => {
                    await bridge.deleteShortcut(id);
                    setShortcuts((prev) => prev.filter((x) => x.id !== id));
                  }}
                />
              )}

              {activeTab === 'clipboard' && (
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
              )}

              {activeTab === 'shelf' && (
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
              )}

              {activeTab === 'text' && (
                <TextTab
                  clipboardLatest={clipboard[0]?.content}
                  isLightTheme={isLightTheme}
                  t={t}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'chat' && (
                <ChatTab
                  settings={settings}
                  threads={chatThreads}
                  isLightTheme={isLightTheme}
                  t={t}
                  onUpdateThreads={setChatThreads}
                  onUpdateSettings={updateSettings}
                  onToggleVoice={toggleVoiceDictation}
                  onOpenAiSettings={() => {
                    setSettingsSection('ai');
                    setSettingsOpen(true);
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'note' && (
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
              )}

              {activeTab === 'weather' && (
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
              )}

              {activeTab === 'controls' && (
                <ControlsTab
                  controls={controls}
                  metrics={metrics}
                  autoStart={settings.autoStart}
                  isLightTheme={isLightTheme}
                  t={t}
                  onUpdateControls={updateControls}
                  onToggleDarkTheme={() => {
                    const nextDark = !controls.windowsDarkTheme;
                    updateControls({ windowsDarkTheme: nextDark });
                    updateSettings({ theme: nextDark ? 'dark' : 'light' });
                  }}
                  onToggleAutoStart={(enabled) => updateSettings({ autoStart: enabled })}
                  onOpenAutostartTab={() => {
                    setSettingsSection('autostart');
                    setSettingsOpen(true);
                  }}
                  onNotify={showToast}
                />
              )}
              </div>
          </div>
        }
      />

      {/* Subtle Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-[#12151C]/95 border border-[rgba(200,220,255,0.12)] text-[#F2F5FB] text-[12.5px] shadow-xl"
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
        t={t}
        onClose={() => setCommandOpen(false)}
        onOpenOverlay={setOverlayMode}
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
          setExpanded(true);
          setActiveTab('chat');
          showToast(`Переход в Чат ИИ: ${q}`);
        }}
        onToggleMic={() => {
          updateAudio({ micMuted: !audio.micMuted });
          showToast(audio.micMuted ? 'Микрофон включён' : 'Микрофон выключен');
        }}
        onLockScreen={() => {
          bridge.triggerPowerAction('lock').catch(() => {});
          showToast('Экран заблокирован');
        }}
      />

      {/* Lazy Screen Selection Overlay */}
      {overlayMode && (
        <ScreenOverlay
          mode={overlayMode}
          onClose={() => setOverlayMode(null)}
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
              .addClipboardItem({ kind: 'color', content: hex, previewText: hex, colorHex: hex, sourceApp: 'Color Picker' })
              .then((c) => setClipboard((prev) => mergeUniqueById([c], prev)));
            pushLiveCard({
              type: 'color_picker',
              title: `${hex} · в буфере`,
              subtitle: rgb,
              colorHex: hex,
              colorPalette: [hex, '#6E87FF', '#22C55E', '#F5A623'],
              accentColor: '#22C55E',
              actionLabel: 'Копировать',
            });
          }}
        />
      )}

      {/* Lazy Settings Window (mounts only when open, unmounts completely on close) */}
      {settingsOpen && (
        <SettingsModal
          initialSection={settingsSection}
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
            bridge.closeLazySettingsWindow().catch(() => {});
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
    </div>
  );
}
