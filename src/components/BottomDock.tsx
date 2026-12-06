import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Headphones,
  Keyboard,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Mouse,
  Pencil,
  Play,
  SlidersHorizontal,
  Speaker,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AudioState,
  BluetoothDevice,
  DockCommandPayload,
  DockThemeId,
  DockWidgetId,
  DockWindowItem,
  IslandTabId,
  LauncherShortcut,
  MediaTrackState,
  NoteFolder,
  SystemControlsState,
  SystemMetrics,
  TimerState,
  WeatherForecast,
} from '../types/island';
import { TRANSLATIONS } from '../i18n/translations';
import { bridge, isTauriRuntime } from '../lib/bridge';
import {
  computeDockTimerRemaining,
  normalizeDockTheme,
  normalizeDockWidgets,
  reorderDockWidget,
  resolveNextDockWindowAction,
  splitDockWidgetsBySide,
  toggleDockWidget,
} from '../lib/pureLogic';
import { DockAppVectorIcon, DockLauncherGridIcon } from './dock/DockIcons';
import { DockWidgetRenderer } from './dock/DockWidgets';

export interface BottomDockProps {
  shortcuts: LauncherShortcut[];
  controls: SystemControlsState;
  audio: AudioState;
  notes: NoteFolder[];
  timer: TimerState;
  metrics: SystemMetrics;
  media: MediaTrackState;
  mediaSessions?: MediaTrackState[];
  forecast: WeatherForecast | null;
  dockTheme?: DockThemeId;
  dockWidgets?: DockWidgetId[];
  locale?: 'ru' | 'en';
  isLightTheme: boolean;
  accentColor: string;
  standaloneWindow?: boolean;
  onNotify?: (msg: string) => void;
  onOpenTab?: (tab: IslandTabId) => void;
  onOpenCommandBar?: () => void;
  onOpenAllWidgets?: () => void;
  onTimerToggle?: () => void;
  onTimerReset?: () => void;
  onToggleWifi?: () => void;
  onToggleBluetooth?: () => void;
  onConnectWifi?: (ssid: string) => void;
  onConnectBluetoothDevice?: (dev: BluetoothDevice) => void;
  onMediaPlayPause?: () => void;
  onMediaSwitchOrNext?: () => void;
  onUpdateAudio?: (patch: Partial<AudioState>) => void;
  onUpdateDockTheme?: (theme: DockThemeId) => void;
  onUpdateDockWidgets?: (widgets: DockWidgetId[]) => void;
}

interface DockEntry {
  key: string;
  label: string;
  tooltip: string;
  iconUrl?: string;
  iconKey?: string;
  exeHint: string;
  shortcut?: LauncherShortcut;
  windows: DockWindowItem[];
  isRunning: boolean;
  isActive: boolean;
  allMinimized: boolean;
}

interface AppContextMenuState {
  x: number;
  entryKey: string;
  label: string;
  targetHwnd?: number;
  isMinimized?: boolean;
  shortcutTarget?: string;
}

interface DockBarMenuState {
  x: number;
}

function normalizeExeKey(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/^"+|"+$/g, '');
  if (!cleaned) return '';
  const parts = cleaned.split(/[\\/]/);
  const base = (parts[parts.length - 1] || cleaned).toLowerCase();
  if (base === 'windowsterminal.exe' || base === 'wt.exe') return 'terminal';
  return base.replace(/\.(exe|lnk)$/i, '');
}

function getMinuteKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}-${d.getMinutes()}`;
}

function BluetoothKindIcon({ kind }: { kind: BluetoothDevice['kind'] }) {
  switch (kind) {
    case 'headphones':
      return <Headphones className="w-3.5 h-3.5 shrink-0" />;
    case 'mouse':
      return <Mouse className="w-3.5 h-3.5 shrink-0" />;
    case 'keyboard':
      return <Keyboard className="w-3.5 h-3.5 shrink-0" />;
    case 'speaker':
      return <Speaker className="w-3.5 h-3.5 shrink-0" />;
    default:
      return <Bluetooth className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const BottomDock: React.FC<BottomDockProps> = ({
  shortcuts,
  controls,
  audio,
  notes,
  timer,
  metrics,
  media,
  mediaSessions = [],
  forecast,
  dockTheme: propDockTheme,
  dockWidgets: propDockWidgets,
  locale = 'ru',
  accentColor,
  standaloneWindow = false,
  onNotify,
  onOpenTab,
  onOpenCommandBar,
  onOpenAllWidgets,
  onTimerToggle,
  onTimerReset,
  onToggleWifi,
  onToggleBluetooth,
  onConnectWifi,
  onConnectBluetoothDevice,
  onMediaPlayPause,
  onMediaSwitchOrNext,
  onUpdateAudio,
  onUpdateDockTheme,
  onUpdateDockWidgets,
}) => {
  const isTauri = isTauriRuntime();
  const t = TRANSLATIONS[locale];
  const dockTheme = normalizeDockTheme(propDockTheme);
  const activeWidgets = useMemo(() => normalizeDockWidgets(propDockWidgets), [propDockWidgets]);
  const { left: leftWidgets, right: rightWidgets } = useMemo(
    () => splitDockWidgetsBySide(activeWidgets),
    [activeWidgets]
  );

  const [openWindows, setOpenWindows] = useState<DockWindowItem[]>([]);
  const [autoHidden, setAutoHidden] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [appMenu, setAppMenu] = useState<AppContextMenuState | null>(null);
  const [dockMenu, setDockMenu] = useState<DockBarMenuState | null>(null);
  const [activeRadioPopover, setActiveRadioPopover] = useState<'wifi' | 'bluetooth' | null>(null);
  const [popoverX, setPopoverX] = useState<number>(160);
  const [draggedWidget, setDraggedWidget] = useState<DockWidgetId | null>(null);

  const [optimisticMediaPlaying, setOptimisticMediaPlaying] = useState<boolean | null>(null);
  const [optimisticAudio, setOptimisticAudio] = useState<AudioState | null>(null);
  const audioThrottleRef = useRef<number | null>(null);
  const pendingVolumeRef = useRef<number | null>(null);

  const [timerSec, setTimerSec] = useState<number>(() => computeDockTimerRemaining(timer));
  const [clockNow, setClockNow] = useState<Date>(() => new Date());

  const dockRef = useRef<HTMLDivElement>(null);
  const autoHiddenRef = useRef(false);
  autoHiddenRef.current = autoHidden;
  const measuredSizeRef = useRef({ width: 980, height: 64 });

  const effectiveAudio = optimisticAudio ?? audio;
  const anyOverlayOpen = Boolean(appMenu || dockMenu || activeRadioPopover || editMode);

  const closeAllMenus = useCallback(() => {
    setAppMenu(null);
    setDockMenu(null);
    setActiveRadioPopover(null);
  }, []);

  const dispatchCommand = useCallback(
    (cmd: DockCommandPayload) => {
      if (isTauri && standaloneWindow) {
        bridge.dockDispatchCommand(cmd).catch(() => {});
        return;
      }
      if (cmd.kind === 'open_tab') onOpenTab?.(cmd.tab);
      else if (cmd.kind === 'timer_toggle') onTimerToggle?.();
      else if (cmd.kind === 'timer_reset') onTimerReset?.();
      else if (cmd.kind === 'open_command_bar') onOpenCommandBar?.();
      else if (cmd.kind === 'open_all_widgets') onOpenAllWidgets?.();
      else if (cmd.kind === 'media_switch_session') onMediaSwitchOrNext?.();
    },
    [
      isTauri,
      onMediaSwitchOrNext,
      onOpenAllWidgets,
      onOpenCommandBar,
      onOpenTab,
      onTimerReset,
      onTimerToggle,
      standaloneWindow,
    ]
  );

  const saveTheme = useCallback(
    (nextTheme: DockThemeId) => {
      setDockMenu(null);
      if (onUpdateDockTheme) {
        onUpdateDockTheme(nextTheme);
        return;
      }
      bridge.saveSettings({ dockTheme: nextTheme }).catch(() => {
        onNotify?.('Не удалось сохранить тему дока');
      });
    },
    [onNotify, onUpdateDockTheme]
  );

  const saveWidgets = useCallback(
    (nextWidgets: DockWidgetId[]) => {
      if (onUpdateDockWidgets) {
        onUpdateDockWidgets(nextWidgets);
        return;
      }
      bridge.saveSettings({ dockWidgets: nextWidgets }).catch(() => {
        onNotify?.('Не удалось сохранить виджеты');
      });
    },
    [onNotify, onUpdateDockWidgets]
  );

  const refreshWindows = useCallback(async () => {
    try {
      const list = await bridge.getDockWindows();
      if (Array.isArray(list)) {
        setOpenWindows(list);
      }
    } catch {
      /* ignore transient IPC error */
    }
  }, []);

  // Smart auto-hide visibility event listener from Rust
  useEffect(() => {
    if (!isTauri || !standaloneWindow) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ autoHidden?: boolean }>('island://dock-visibility', (ev) => {
          const nextHidden = Boolean(ev.payload?.autoHidden);
          setAutoHidden((prev) => {
            if (prev !== nextHidden) {
              if (nextHidden) {
                closeAllMenus();
                setEditMode(false);
              } else {
                refreshWindows();
              }
            }
            return nextHidden;
          });
        })
      )
      .then((u) => {
        if (cancelled) u();
        else unlisten = u;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [closeAllMenus, isTauri, refreshWindows, standaloneWindow]);

  // Pause window list polling whenever dock is auto-hidden (~0% idle CPU)
  useEffect(() => {
    if (autoHidden) return;
    refreshWindows();
    const id = window.setInterval(refreshWindows, 1400);
    return () => window.clearInterval(id);
  }, [autoHidden, refreshWindows]);

  // Sync live countdown only while timer is running
  useEffect(() => {
    setTimerSec(computeDockTimerRemaining(timer));
    if (!timer.running || timer.endTimeMs == null) return;
    const id = window.setInterval(() => {
      const next = computeDockTimerRemaining(timer);
      setTimerSec((prev) => (prev === next ? prev : next));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer.running, timer.endTimeMs, timer.remainingSec, timer.totalSec]);

  // Lightweight minute-aligned clock watcher
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setClockNow((prev) => (getMinuteKey(prev) === getMinuteKey(now) ? prev : now));
    }, 10_000);
    return () => window.clearInterval(id);
  }, []);

  // Reset optimistic states when authoritative snapshots update
  useEffect(() => {
    setOptimisticMediaPlaying(null);
  }, [media.id, media.isPlaying]);

  useEffect(() => {
    setOptimisticAudio(null);
  }, [audio.masterVolume, audio.muted]);

  // Sync menuOpen hit-test flag & close menus on Escape / outside click
  useEffect(() => {
    if (standaloneWindow) {
      const { width, height } = measuredSizeRef.current;
      bridge.syncDockWindowState(width, height, anyOverlayOpen).catch(() => {});
    }
    if (!anyOverlayOpen) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllMenus();
        setEditMode(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('[data-dock-context-menu="true"]') ||
        target?.closest('[data-dock-popover="true"]')
      ) {
        return;
      }
      closeAllMenus();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [anyOverlayOpen, closeAllMenus, standaloneWindow]);

  const entries = useMemo<DockEntry[]>(() => {
    const groupedByExe = new Map<string, DockWindowItem[]>();
    for (const w of openWindows) {
      const key = normalizeExeKey(w.exeName || w.exePath) || `hwnd-${w.hwnd}`;
      const existing = groupedByExe.get(key);
      if (existing) existing.push(w);
      else groupedByExe.set(key, [w]);
    }

    const usedWindowKeys = new Set<string>();
    const list: DockEntry[] = [];

    for (const sc of shortcuts) {
      const key = normalizeExeKey(sc.target) || `sc-${sc.id}`;
      const matched = key ? groupedByExe.get(key) || [] : [];
      if (matched.length > 0 && key) usedWindowKeys.add(key);
      const primaryWin = matched.find((w) => w.isActive) || matched[0];
      list.push({
        key: `pin-${sc.id}`,
        label: sc.name,
        tooltip: primaryWin ? `${sc.name} — ${primaryWin.title}` : sc.name,
        iconUrl: sc.iconUrl || primaryWin?.iconUrl,
        iconKey: sc.iconKey,
        exeHint: sc.target,
        shortcut: sc,
        windows: matched,
        isRunning: matched.length > 0,
        isActive: matched.some((w) => w.isActive && !w.isMinimized),
        allMinimized: matched.length > 0 && matched.every((w) => w.isMinimized),
      });
    }

    for (const [key, wins] of groupedByExe.entries()) {
      if (usedWindowKeys.has(key)) continue;
      const primaryWin = wins.find((w) => w.isActive) || wins[0];
      const baseName =
        (primaryWin.exeName || '').replace(/\.exe$/i, '') || primaryWin.title || 'App';
      list.push({
        key: `win-${key}`,
        label: baseName,
        tooltip: wins.length > 1 ? `${baseName} (${wins.length})` : primaryWin.title || baseName,
        iconUrl: wins.find((w) => w.iconUrl)?.iconUrl,
        exeHint: primaryWin.exeName || primaryWin.title,
        windows: wins,
        isRunning: true,
        isActive: wins.some((w) => w.isActive && !w.isMinimized),
        allMinimized: wins.every((w) => w.isMinimized),
      });
    }

    return list.slice(0, 12);
  }, [openWindows, shortcuts]);

  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const w = Math.ceil(rect.width);
        const h = Math.ceil(rect.height) + 10;
        measuredSizeRef.current = { width: w, height: h };
        bridge.syncDockWindowState(w, h, anyOverlayOpen).catch(() => {});
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anyOverlayOpen, entries.length, activeWidgets.length, dockTheme]);

  const handleItemClick = useCallback(
    async (entry: DockEntry) => {
      closeAllMenus();
      const next = resolveNextDockWindowAction(entry.windows);
      if (next) {
        setOpenWindows((prev) =>
          prev.map((w) => {
            if (w.hwnd === next.targetHwnd) {
              return next.action === 'minimize'
                ? { ...w, isActive: false, isMinimized: true }
                : { ...w, isActive: true, isMinimized: false };
            }
            return next.action === 'focus' ? { ...w, isActive: false } : w;
          })
        );
        await bridge.focusDockWindow(next.targetHwnd).catch((err) => {
          onNotify?.(err instanceof Error ? err.message : 'Не удалось переключить окно');
        });
        window.setTimeout(() => {
          if (!autoHiddenRef.current) refreshWindows();
        }, 120);
        return;
      }

      if (entry.shortcut) {
        await bridge.launchShortcut(entry.shortcut.target).catch((err) => {
          onNotify?.(err instanceof Error ? err.message : `Не удалось запустить ${entry.label}`);
        });
        window.setTimeout(() => {
          if (!autoHiddenRef.current) refreshWindows();
        }, 650);
      }
    },
    [closeAllMenus, onNotify, refreshWindows]
  );

  const handleCloseWindow = useCallback(
    async (hwnd: number) => {
      closeAllMenus();
      setOpenWindows((prev) => prev.filter((w) => w.hwnd !== hwnd));
      await bridge.closeDockWindow(hwnd).catch((err) => {
        onNotify?.(err instanceof Error ? err.message : 'Не удалось закрыть окно');
      });
      window.setTimeout(() => {
        if (!autoHiddenRef.current) refreshWindows();
      }, 220);
    },
    [closeAllMenus, onNotify, refreshWindows]
  );

  const getRelX = useCallback((clientX: number) => {
    const dockEl = dockRef.current;
    const dockRect = dockEl?.getBoundingClientRect();
    if (!dockRect) return clientX;
    const rel = clientX - dockRect.left;
    const maxLeft = Math.max(96, dockRect.width - 96);
    return Math.max(96, Math.min(maxLeft, rel));
  }, []);

  const handleItemContextMenu = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, entry: DockEntry) => {
      e.preventDefault();
      e.stopPropagation();
      const dockEl = dockRef.current;
      const dockRect = dockEl?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const relCenter = dockRect
        ? btnRect.left - dockRect.left + btnRect.width / 2
        : btnRect.left + btnRect.width / 2;
      const maxLeft = dockRect ? Math.max(90, dockRect.width - 90) : relCenter;
      const clampedX = Math.max(90, Math.min(maxLeft, relCenter));

      const targetWin =
        entry.windows.find((w) => w.isActive && !w.isMinimized) ||
        entry.windows.find((w) => !w.isMinimized) ||
        entry.windows[0];

      setDockMenu(null);
      setActiveRadioPopover(null);
      setAppMenu({
        x: clampedX,
        entryKey: entry.key,
        label: entry.label,
        targetHwnd: targetWin?.hwnd,
        isMinimized: targetWin?.isMinimized,
        shortcutTarget: entry.shortcut?.target,
      });
    },
    []
  );

  const handleDockContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setAppMenu(null);
      setActiveRadioPopover(null);
      setDockMenu({ x: getRelX(e.clientX) });
    },
    [getRelX]
  );

  const handleToggleWifi = useCallback(() => {
    if (onToggleWifi && !standaloneWindow) {
      onToggleWifi();
      return;
    }
    bridge.updateControls({ wifiEnabled: !controls.wifiEnabled }).catch(() => {
      onNotify?.('Не удалось переключить Wi-Fi');
    });
  }, [controls.wifiEnabled, onNotify, onToggleWifi, standaloneWindow]);

  const handleToggleBluetooth = useCallback(() => {
    if (onToggleBluetooth && !standaloneWindow) {
      onToggleBluetooth();
      return;
    }
    bridge.updateControls({ bluetoothEnabled: !controls.bluetoothEnabled }).catch(() => {
      onNotify?.('Не удалось переключить Bluetooth');
    });
  }, [controls.bluetoothEnabled, onNotify, onToggleBluetooth, standaloneWindow]);

  const handleConnectWifi = useCallback(
    (ssid: string) => {
      setActiveRadioPopover(null);
      if (onConnectWifi && !standaloneWindow) {
        onConnectWifi(ssid);
        return;
      }
      bridge
        .connectWifiNetwork(ssid)
        .then((fresh) => onNotify?.(`Wi-Fi: ${fresh.wifiSsid || ssid}`))
        .catch((err) => onNotify?.(err instanceof Error ? err.message : `Wi-Fi: ${ssid}`));
    },
    [onConnectWifi, onNotify, standaloneWindow]
  );

  const handleConnectBt = useCallback(
    (dev: BluetoothDevice) => {
      setActiveRadioPopover(null);
      if (onConnectBluetoothDevice && !standaloneWindow) {
        onConnectBluetoothDevice(dev);
        return;
      }
      if (isTauri) {
        bridge.openBluetoothSettings().catch(() => {});
        onNotify?.(`Bluetooth: ${dev.name}`);
      } else {
        bridge
          .updateControls({
            bluetoothEnabled: true,
            bluetoothDevices: controls.bluetoothDevices.map((d) =>
              d.id === dev.id ? { ...d, connected: !d.connected } : d
            ),
          })
          .catch(() => {});
      }
    },
    [controls.bluetoothDevices, isTauri, onConnectBluetoothDevice, onNotify, standaloneWindow]
  );

  const handleMediaPlayPause = useCallback(() => {
    if (onMediaPlayPause && !standaloneWindow) {
      onMediaPlayPause();
      return;
    }
    setOptimisticMediaPlaying((prev) => !(prev ?? media.isPlaying));
    bridge.mediaCommand('play_pause').catch(() => {
      setOptimisticMediaPlaying(null);
    });
  }, [media.isPlaying, onMediaPlayPause, standaloneWindow]);

  const handleMediaSwitchOrNext = useCallback(() => {
    if (onMediaSwitchOrNext && !standaloneWindow) {
      onMediaSwitchOrNext();
      return;
    }
    if (isTauri && standaloneWindow) {
      if (mediaSessions.length > 1) {
        dispatchCommand({ kind: 'media_switch_session' });
        onNotify?.('Переключён источник медиа');
      } else {
        bridge.mediaCommand('next').catch(() => {});
        onNotify?.('Следующий трек');
      }
      return;
    }
    bridge.mediaCommand('next').catch(() => {});
  }, [dispatchCommand, isTauri, mediaSessions.length, onMediaSwitchOrNext, onNotify, standaloneWindow]);

  const commitAudioPatch = useCallback(
    (patch: Partial<AudioState>) => {
      if (onUpdateAudio && !standaloneWindow) {
        onUpdateAudio(patch);
        return;
      }
      bridge.updateAudio(patch).catch(() => {});
    },
    [onUpdateAudio, standaloneWindow]
  );

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
      setOptimisticAudio({ ...effectiveAudio, masterVolume: clamped, muted: false });
      pendingVolumeRef.current = clamped;
      if (audioThrottleRef.current == null) {
        audioThrottleRef.current = window.setTimeout(() => {
          audioThrottleRef.current = null;
          const v = pendingVolumeRef.current;
          pendingVolumeRef.current = null;
          if (v !== null) {
            commitAudioPatch({ masterVolume: v, muted: false });
          }
        }, 65);
      }
    },
    [commitAudioPatch, effectiveAudio]
  );

  const handleVolumeToggleMute = useCallback(() => {
    const nextMuted = !effectiveAudio.muted;
    setOptimisticAudio({ ...effectiveAudio, muted: nextMuted });
    commitAudioPatch({ muted: nextMuted });
  }, [commitAudioPatch, effectiveAudio]);

  const openRadioPopover = useCallback(
    (kind: 'wifi' | 'bluetooth', widgetEl: HTMLElement | null) => {
      setAppMenu(null);
      setDockMenu(null);
      setActiveRadioPopover((prev) => {
        if (prev === kind) return null;
        if (widgetEl && dockRef.current) {
          const dRect = dockRef.current.getBoundingClientRect();
          const wRect = widgetEl.getBoundingClientRect();
          const center = wRect.left - dRect.left + wRect.width / 2;
          const maxLeft = Math.max(120, dRect.width - 120);
          setPopoverX(Math.max(120, Math.min(maxLeft, center)));
        }
        return kind;
      });
    },
    []
  );

  const isWhite = dockTheme === 'white';
  const dockShellThemeCls =
    dockTheme === 'white'
      ? 'bg-white/[0.84] border-white/[0.78] text-[#0F172A] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_38px_rgba(15,23,42,0.18)]'
      : dockTheme === 'liquid'
        ? 'bg-[rgba(18,24,38,0.46)] border-white/[0.26] text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.36),inset_0_-1px_0_rgba(255,255,255,0.12),0_18px_44px_rgba(0,0,0,0.46)]'
        : 'bg-[#090B10]/92 border-white/[0.12] text-[#F2F5FB] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_16px_42px_rgba(0,0,0,0.68)]';

  const popoverSurfaceCls = isWhite
    ? 'bg-white/[0.95] border-slate-900/12 text-[#0F172A] shadow-[0_18px_46px_rgba(15,23,42,0.2)]'
    : 'bg-[#0E121A]/[0.96] border-white/[0.14] text-[#F2F5FB] shadow-[0_18px_46px_rgba(0,0,0,0.72)]';

  const dividerCls = isWhite ? 'bg-slate-900/[0.1]' : 'bg-white/[0.1]';
  const mediaIsPlaying = optimisticMediaPlaying ?? media.isPlaying;

  const renderWidgetSlot = (wId: DockWidgetId, side: 'left' | 'right', index: number, total: number) => {
    const canMoveLeft = index > 0;
    const canMoveRight = index < total - 1;

    return (
      <div
        key={wId}
        draggable={editMode}
        onDragStart={() => {
          if (editMode) setDraggedWidget(wId);
        }}
        onDragOver={(e) => {
          if (editMode && draggedWidget && draggedWidget !== wId) {
            e.preventDefault();
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (!editMode || !draggedWidget || draggedWidget === wId) return;
          const bucket = side === 'left' ? leftWidgets : rightWidgets;
          const fromIdx = bucket.indexOf(draggedWidget);
          const toIdx = bucket.indexOf(wId);
          if (fromIdx === -1 || toIdx === -1) return;
          const nextBucket = [...bucket];
          nextBucket.splice(fromIdx, 1);
          nextBucket.splice(toIdx, 0, draggedWidget);
          const nextAll = side === 'left' ? [...nextBucket, ...rightWidgets] : [...leftWidgets, ...nextBucket];
          setDraggedWidget(null);
          saveWidgets(nextAll);
        }}
        onDragEnd={() => setDraggedWidget(null)}
        onContextMenu={(e) => {
          if (wId === 'media') return; // media RMB switches player/track
          handleDockContextMenu(e);
        }}
        className={`relative shrink-0 group transition-transform ${
          editMode ? 'ring-1 ring-[#3B82F6]/50 rounded-[16px] cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <DockWidgetRenderer
          widgetId={wId}
          dockTheme={dockTheme}
          locale={locale}
          controls={controls}
          audio={effectiveAudio}
          notes={notes}
          timer={timer}
          timerSec={timerSec}
          metrics={metrics}
          media={media}
          mediaIsPlaying={mediaIsPlaying}
          forecast={forecast}
          clockNow={clockNow}
          accentColor={accentColor}
          wifiPopoverOpen={activeRadioPopover === 'wifi'}
          btPopoverOpen={activeRadioPopover === 'bluetooth'}
          onOpenTab={(tab) => dispatchCommand({ kind: 'open_tab', tab })}
          onTimerToggle={() => dispatchCommand({ kind: 'timer_toggle' })}
          onTimerReset={() => dispatchCommand({ kind: 'timer_reset' })}
          onToggleWifi={handleToggleWifi}
          onToggleBluetooth={handleToggleBluetooth}
          onToggleWifiPopover={() => {
            const el = dockRef.current?.querySelector(`[data-widget-anchor="${wId}"]`) as HTMLElement | null;
            openRadioPopover('wifi', el);
          }}
          onToggleBtPopover={() => {
            const el = dockRef.current?.querySelector(`[data-widget-anchor="${wId}"]`) as HTMLElement | null;
            openRadioPopover('bluetooth', el);
          }}
          onMediaPlayPause={handleMediaPlayPause}
          onMediaSwitchOrNext={handleMediaSwitchOrNext}
          onVolumeChange={handleVolumeChange}
          onVolumeToggleMute={handleVolumeToggleMute}
        />

        {/* Anchor marker for popovers */}
        <span data-widget-anchor={wId} className="sr-only" aria-hidden="true" />

        {/* Edit Mode Badges */}
        {editMode && (
          <>
            <button
              type="button"
              title="Удалить виджет"
              aria-label={`Remove ${wId}`}
              onClick={(e) => {
                e.stopPropagation();
                saveWidgets(toggleDockWidget(activeWidgets, wId));
              }}
              className="absolute -top-1.5 -right-1.5 z-30 w-[18px] h-[18px] rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-md flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
            >
              <Minus className="w-2.5 h-2.5 stroke-[3]" />
            </button>

            <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              {canMoveLeft && (
                <button
                  type="button"
                  aria-label="Move left"
                  onClick={(e) => {
                    e.stopPropagation();
                    saveWidgets(reorderDockWidget(activeWidgets, wId, -1, side));
                  }}
                  className="w-4 h-4 rounded-full bg-[#1E293B] text-white border border-white/20 flex items-center justify-center cursor-pointer hover:bg-[#3B82F6]"
                >
                  <ChevronLeft className="w-2.5 h-2.5" />
                </button>
              )}
              {canMoveRight && (
                <button
                  type="button"
                  aria-label="Move right"
                  onClick={(e) => {
                    e.stopPropagation();
                    saveWidgets(reorderDockWidget(activeWidgets, wId, 1, side));
                  }}
                  className="w-4 h-4 rounded-full bg-[#1E293B] text-white border border-white/20 flex items-center justify-center cursor-pointer hover:bg-[#3B82F6]"
                >
                  <ChevronRight className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const dockBar = (
    <div
      ref={dockRef}
      data-testid="bottom-dock-island"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={handleDockContextMenu}
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`relative w-fit max-w-[calc(100vw-24px)] h-[56px] p-[5px] rounded-[22px] border backdrop-blur-2xl select-none flex items-center gap-[6px] transition-all duration-200 ease-out ${
        autoHidden
          ? 'translate-y-[84px] opacity-0 pointer-events-none'
          : 'translate-y-0 opacity-100 pointer-events-auto'
      } ${dockShellThemeCls}`}
    >
      {/* Floating Edit Mode Toolbar */}
      {editMode && (
        <div
          data-dock-context-menu="true"
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-[64px] left-1/2 -translate-x-1/2 z-50 px-2 py-1.5 rounded-full border backdrop-blur-2xl flex items-center gap-1.5 pointer-events-auto ${popoverSurfaceCls}`}
        >
          <button
            type="button"
            onClick={() => {
              setEditMode(false);
              dispatchCommand({ kind: 'open_all_widgets' });
            }}
            className="px-3 py-1 rounded-full bg-[#3B82F6]/18 hover:bg-[#3B82F6]/28 text-[#60A5FA] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{t.dock.allWidgets}</span>
          </button>
          <button
            type="button"
            onClick={() => setEditMode(false)}
            className="px-3 py-1 rounded-full bg-[#22C55E] hover:bg-[#16A34A] text-white text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t.dock.done}</span>
          </button>
        </div>
      )}

      {/* Upward Wi-Fi / Bluetooth Popover */}
      {activeRadioPopover && (
        <div
          data-dock-popover="true"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${popoverX}px`,
            WebkitAppRegion: 'no-drag',
          } as React.CSSProperties}
          className={`absolute bottom-[64px] -translate-x-1/2 w-[238px] rounded-[18px] border p-2 backdrop-blur-2xl z-50 pointer-events-auto ${popoverSurfaceCls}`}
        >
          {activeRadioPopover === 'wifi' ? (
            <>
              <div className={`px-2 py-1.5 mb-1 border-b flex items-center justify-between ${isWhite ? 'border-slate-900/8' : 'border-white/8'}`}>
                <span className="text-[12px] font-semibold flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Wi-Fi</span>
                </span>
                <button
                  type="button"
                  onClick={handleToggleWifi}
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                    controls.wifiEnabled
                      ? 'bg-[#3B82F6] text-white'
                      : isWhite
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-white/10 text-[#94A3B8]'
                  }`}
                >
                  {controls.wifiEnabled ? 'Вкл' : 'Выкл'}
                </button>
              </div>
              <div className="max-h-[168px] overflow-y-auto island-scroll space-y-0.5">
                {controls.wifiNetworks.length === 0 ? (
                  <div className="px-2 py-3 text-[11.5px] opacity-60 text-center">
                    Нет доступных сетей
                  </div>
                ) : (
                  controls.wifiNetworks.map((net) => (
                    <button
                      key={net.ssid}
                      type="button"
                      onClick={() => handleConnectWifi(net.ssid)}
                      className={`w-full px-2 py-1.5 rounded-[10px] flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition-colors ${
                        net.connected
                          ? 'bg-[#3B82F6]/20 text-[#60A5FA] font-semibold'
                          : isWhite
                            ? 'hover:bg-slate-900/[0.06]'
                            : 'hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Wifi className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span className="truncate">{net.ssid}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0 text-[10.5px] opacity-75 tabular-nums">
                        {net.secured && <Lock className="w-2.5 h-2.5" />}
                        <span>{net.signal}%</span>
                        {net.connected && <Check className="w-3 h-3 text-[#3B82F6]" />}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              <div className={`px-2 py-1.5 mb-1 border-b flex items-center justify-between ${isWhite ? 'border-slate-900/8' : 'border-white/8'}`}>
                <span className="text-[12px] font-semibold flex items-center gap-1.5">
                  <Bluetooth className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Bluetooth</span>
                </span>
                <button
                  type="button"
                  onClick={handleToggleBluetooth}
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                    controls.bluetoothEnabled
                      ? 'bg-[#3B82F6] text-white'
                      : isWhite
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-white/10 text-[#94A3B8]'
                  }`}
                >
                  {controls.bluetoothEnabled ? 'Вкл' : 'Выкл'}
                </button>
              </div>
              <div className="max-h-[146px] overflow-y-auto island-scroll space-y-0.5">
                {controls.bluetoothDevices.length === 0 ? (
                  <div className="px-2 py-3 text-[11.5px] opacity-60 text-center">
                    Устройства не найдены
                  </div>
                ) : (
                  controls.bluetoothDevices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => handleConnectBt(dev)}
                      className={`w-full px-2 py-1.5 rounded-[10px] flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition-colors ${
                        dev.connected
                          ? 'bg-[#3B82F6]/20 text-[#60A5FA] font-semibold'
                          : isWhite
                            ? 'hover:bg-slate-900/[0.06]'
                            : 'hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <BluetoothKindIcon kind={dev.kind} />
                        <span className="truncate">{dev.name}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0 text-[10.5px] opacity-75 tabular-nums">
                        {dev.batteryPct != null && <span>{dev.batteryPct}%</span>}
                        {dev.connected && <Check className="w-3 h-3 text-[#3B82F6]" />}
                      </span>
                    </button>
                  ))
                )}
              </div>
              {isTauri && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveRadioPopover(null);
                    bridge.openBluetoothSettings().catch(() => {});
                  }}
                  className={`mt-1 w-full px-2 py-1.5 rounded-[10px] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer border ${
                    isWhite
                      ? 'border-slate-900/10 hover:bg-slate-900/5 text-slate-600'
                      : 'border-white/10 hover:bg-white/8 text-[#94A3B8]'
                  }`}
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Параметры Windows</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Upward App Window Context Menu */}
      {appMenu && (
        <div
          data-dock-context-menu="true"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${appMenu.x}px`,
            WebkitAppRegion: 'no-drag',
          } as React.CSSProperties}
          className={`absolute bottom-[64px] -translate-x-1/2 min-w-[168px] rounded-[16px] border p-1.5 backdrop-blur-2xl z-50 pointer-events-auto ${popoverSurfaceCls}`}
        >
          <div
            className={`px-2.5 py-1 text-[10.5px] font-semibold truncate border-b mb-1 ${
              isWhite ? 'text-slate-500 border-slate-900/8' : 'text-[#8B95AB] border-white/8'
            }`}
          >
            {appMenu.label}
          </div>
          {appMenu.targetHwnd ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const entry = entries.find((x) => x.key === appMenu.entryKey);
                  if (entry) handleItemClick(entry);
                  else setAppMenu(null);
                }}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
                  isWhite ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
                }`}
              >
                {appMenu.isMinimized ? (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Развернуть</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>Свернуть</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (appMenu.targetHwnd) handleCloseWindow(appMenu.targetHwnd);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-[12px] font-medium text-[#FB7185] hover:bg-[#F43F5E]/15 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Закрыть</span>
              </button>
            </div>
          ) : appMenu.shortcutTarget ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const target = appMenu.shortcutTarget;
                setAppMenu(null);
                if (target) {
                  bridge.launchShortcut(target).catch(() => {});
                  window.setTimeout(refreshWindows, 650);
                }
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
                isWhite ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
              }`}
            >
              <Play className="w-3.5 h-3.5 text-[#22C55E]" />
              <span>Запустить</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Upward Dock Bar Context Menu (Edit Mode, All Widgets, Themes) */}
      {dockMenu && (
        <div
          data-dock-context-menu="true"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${dockMenu.x}px`,
            WebkitAppRegion: 'no-drag',
          } as React.CSSProperties}
          className={`absolute bottom-[64px] -translate-x-1/2 w-[212px] rounded-[18px] border p-1.5 backdrop-blur-2xl z-50 pointer-events-auto ${popoverSurfaceCls}`}
        >
          <button
            type="button"
            onClick={() => {
              setDockMenu(null);
              setEditMode((v) => !v);
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
              isWhite ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
            }`}
          >
            <Pencil className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span>{editMode ? t.dock.done : t.dock.editWidgets}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDockMenu(null);
              dispatchCommand({ kind: 'open_all_widgets' });
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
              isWhite ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#A78BFA]" />
            <span>{t.dock.allWidgets}</span>
          </button>

          <div
            className={`my-1 border-t pt-1.5 px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider ${
              isWhite ? 'border-slate-900/8 text-slate-400' : 'border-white/8 text-[#64748B]'
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3" />
              {t.dock.themeLabel}
            </span>
          </div>

          <div className="space-y-0.5">
            {(['midnight', 'liquid', 'white'] as DockThemeId[]).map((thId) => {
              const active = dockTheme === thId;
              return (
                <button
                  key={thId}
                  type="button"
                  onClick={() => saveTheme(thId)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[10px] text-[12px] cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#3B82F6]/20 text-[#60A5FA] font-semibold'
                      : isWhite
                        ? 'hover:bg-slate-900/8'
                        : 'hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full border ${
                        thId === 'midnight'
                          ? 'bg-[#090B10] border-white/30'
                          : thId === 'liquid'
                            ? 'bg-gradient-to-br from-sky-400/60 to-indigo-500/60 border-white/60'
                            : 'bg-white border-slate-300'
                      }`}
                    />
                    <span>{t.dock.themes[thId]}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[#3B82F6]" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* LEFT WIDGETS */}
      {leftWidgets.map((wId, idx) => renderWidgetSlot(wId, 'left', idx, leftWidgets.length))}

      {leftWidgets.length > 0 && (
        <div aria-hidden="true" className={`w-px h-6 shrink-0 ${dividerCls}`} />
      )}

      {/* CENTER APPS ZONE (Launcher Grid + Borderless Rich Icons) */}
      <div className="min-w-0 flex items-center gap-[3px] overflow-x-auto no-scrollbar px-0.5">
        <button
          type="button"
          title={t.dock.launcherTitle}
          aria-label={t.dock.launcherTitle}
          onClick={(e) => {
            e.stopPropagation();
            closeAllMenus();
            dispatchCommand({ kind: 'open_command_bar' });
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`w-[36px] h-[42px] rounded-[13px] flex items-center justify-center shrink-0 cursor-pointer pointer-events-auto transition-all duration-150 hover:-translate-y-0.5 active:scale-95 ${
            isWhite ? 'hover:bg-slate-900/[0.07]' : 'hover:bg-white/[0.08]'
          }`}
        >
          <DockLauncherGridIcon isWhite={isWhite} className="w-[18px] h-[18px]" />
        </button>

        {entries.map((entry) => (
          <button
            key={entry.key}
            type="button"
            title={entry.tooltip}
            aria-label={entry.label}
            onClick={(e) => {
              e.stopPropagation();
              handleItemClick(entry);
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              e.stopPropagation();
              const targetWin =
                entry.windows.find((w) => w.isActive && !w.isMinimized) || entry.windows[0];
              if (targetWin) handleCloseWindow(targetWin.hwnd);
            }}
            onContextMenu={(e) => handleItemContextMenu(e, entry)}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className={`group relative w-[38px] h-[42px] rounded-[13px] flex items-center justify-center shrink-0 cursor-pointer pointer-events-auto transition-all duration-150 hover:-translate-y-0.5 active:scale-95 ${
              entry.isActive
                ? 'ring-1 ring-[#3B82F6]/80 shadow-[0_0_12px_rgba(59,130,246,0.35)] bg-[#3B82F6]/[0.09]'
                : isWhite
                  ? 'hover:bg-slate-900/[0.06]'
                  : 'hover:bg-white/[0.07]'
            } ${entry.allMinimized ? 'opacity-72' : 'opacity-100'}`}
          >
            {entry.iconUrl ? (
              <img
                src={entry.iconUrl}
                alt={entry.label}
                draggable={false}
                className="w-[27px] h-[27px] object-contain pointer-events-none select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
              />
            ) : (
              <DockAppVectorIcon
                iconKey={entry.iconKey}
                exeHint={entry.exeHint}
                label={entry.label}
                className="w-[27px] h-[27px] pointer-events-none select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.3)]"
              />
            )}

            {entry.isRunning && (
              <span
                aria-hidden="true"
                className={`absolute bottom-[2px] left-1/2 -translate-x-1/2 rounded-full pointer-events-none transition-all duration-150 ${
                  entry.isActive
                    ? 'w-[7px] h-[3.5px] bg-[#3B82F6] shadow-[0_0_7px_rgba(59,130,246,0.95)]'
                    : 'w-[4px] h-[4px] bg-[#3B82F6]/85 shadow-[0_0_5px_rgba(59,130,246,0.75)]'
                }`}
              />
            )}
          </button>
        ))}
      </div>

      {rightWidgets.length > 0 && (
        <div aria-hidden="true" className={`w-px h-6 shrink-0 ${dividerCls}`} />
      )}

      {/* RIGHT WIDGETS */}
      {rightWidgets.map((wId, idx) => renderWidgetSlot(wId, 'right', idx, rightWidgets.length))}
    </div>
  );

  if (standaloneWindow) {
    return (
      <div className="w-screen h-screen bg-transparent flex items-end justify-center pb-[10px] px-[12px] overflow-hidden pointer-events-none">
        {dockBar}
      </div>
    );
  }

  return (
    <div className="fixed bottom-[10px] inset-x-0 z-40 flex justify-center px-[12px] pointer-events-none">
      {dockBar}
    </div>
  );
};
