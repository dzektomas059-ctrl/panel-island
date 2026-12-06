import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Battery,
  BatteryCharging,
  Bluetooth,
  Calculator,
  Cloud,
  CloudRain,
  CloudSnow,
  Code2,
  Folder,
  Globe,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Music,
  Pause,
  Play,
  RotateCcw,
  StickyNote,
  Sun,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import type {
  DockCommandPayload,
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
import { bridge, isTauriRuntime } from '../lib/bridge';
import {
  computeDockTimerRemaining,
  extractNotePreview,
  formatDockDuration,
  resolveNextDockWindowAction,
} from '../lib/pureLogic';

interface BottomDockProps {
  shortcuts: LauncherShortcut[];
  controls: SystemControlsState;
  notes: NoteFolder[];
  timer: TimerState;
  metrics: SystemMetrics;
  media: MediaTrackState;
  forecast: WeatherForecast | null;
  isLightTheme: boolean;
  accentColor: string;
  standaloneWindow?: boolean;
  onNotify?: (msg: string) => void;
  onOpenTab?: (tab: IslandTabId) => void;
  onTimerToggle?: () => void;
  onTimerReset?: () => void;
  onToggleWifi?: () => void;
  onToggleBluetooth?: () => void;
  onMediaPlayPause?: () => void;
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

interface DockContextMenuState {
  x: number;
  entryKey: string;
  label: string;
  targetHwnd?: number;
  isMinimized?: boolean;
  shortcutTarget?: string;
}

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

function formatClockTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatClockDate(d: Date): string {
  return `${d.getDate()} ${SHORT_MONTHS_RU[d.getMonth()] || ''}`;
}

function DockFallbackIcon({
  iconKey,
  exeHint,
  label,
  isLightTheme,
}: {
  iconKey?: string;
  exeHint: string;
  label: string;
  isLightTheme: boolean;
}) {
  const hint = `${iconKey || ''} ${exeHint} ${label}`.toLowerCase();
  const cls = `w-[19px] h-[19px] ${isLightTheme ? 'text-[#1E293B]' : 'text-[#E2E8F0]'}`;
  if (hint.includes('terminal') || hint.includes('cmd') || hint.includes('powershell') || hint === 'wt') {
    return <Terminal className={cls} />;
  }
  if (hint.includes('explorer') || hint.includes('folder') || hint.includes('проводник')) {
    return <Folder className="w-[19px] h-[19px] text-[#F59E0B]" />;
  }
  if (hint.includes('code') || hint.includes('vscode') || hint.includes('idea')) {
    return <Code2 className="w-[19px] h-[19px] text-[#38BDF8]" />;
  }
  if (
    hint.includes('chrome') ||
    hint.includes('brave') ||
    hint.includes('edge') ||
    hint.includes('firefox') ||
    hint.includes('opera') ||
    hint.includes('browser')
  ) {
    return <Globe className="w-[19px] h-[19px] text-[#60A5FA]" />;
  }
  if (hint.includes('telegram') || hint.includes('discord') || hint.includes('slack')) {
    return <MessageSquare className="w-[19px] h-[19px] text-[#818CF8]" />;
  }
  if (hint.includes('spotify') || hint.includes('music') || hint.includes('yandex')) {
    return <Music className="w-[19px] h-[19px] text-[#34D399]" />;
  }
  if (hint.includes('calc')) {
    return <Calculator className={cls} />;
  }
  return <AppWindow className={cls} />;
}

function DockWeatherGlyph({ code, isNight }: { code?: string; isNight?: boolean }) {
  const c = (code || '').toLowerCase();
  if (c.includes('snow') || c.includes('sleet')) {
    return <CloudSnow className="w-3.5 h-3.5 text-[#7DD3FC]" />;
  }
  if (c.includes('rain') || c.includes('drizzle')) {
    return <CloudRain className="w-3.5 h-3.5 text-[#60A5FA]" />;
  }
  if (c.includes('clear') || c.includes('fair')) {
    return isNight ? (
      <Moon className="w-3.5 h-3.5 text-[#CBD5E1]" />
    ) : (
      <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
    );
  }
  return <Cloud className="w-3.5 h-3.5 text-[#94A3B8]" />;
}

function getLoadColor(pct: number): string {
  if (pct >= 85) return '#EF4444';
  if (pct >= 60) return '#F59E0B';
  return '#22C55E';
}

export const BottomDock: React.FC<BottomDockProps> = ({
  shortcuts,
  controls,
  notes,
  timer,
  metrics,
  media,
  forecast,
  isLightTheme,
  accentColor,
  standaloneWindow = false,
  onNotify,
  onOpenTab,
  onTimerToggle,
  onTimerReset,
  onToggleWifi,
  onToggleBluetooth,
  onMediaPlayPause,
}) => {
  const isTauri = isTauriRuntime();
  const [openWindows, setOpenWindows] = useState<DockWindowItem[]>([]);
  const [autoHidden, setAutoHidden] = useState(false);
  const [contextMenu, setContextMenu] = useState<DockContextMenuState | null>(null);
  const [optimisticMediaPlaying, setOptimisticMediaPlaying] = useState<boolean | null>(null);
  const [timerSec, setTimerSec] = useState<number>(() => computeDockTimerRemaining(timer));
  const [clockNow, setClockNow] = useState<Date>(() => new Date());

  const dockRef = useRef<HTMLDivElement>(null);
  const autoHiddenRef = useRef(false);
  autoHiddenRef.current = autoHidden;
  const measuredSizeRef = useRef({ width: 1180, height: 70 });

  const dispatchCommand = useCallback(
    (cmd: DockCommandPayload) => {
      if (isTauri && standaloneWindow) {
        bridge.dockDispatchCommand(cmd).catch(() => {});
        return;
      }
      if (cmd.kind === 'open_tab') onOpenTab?.(cmd.tab);
      else if (cmd.kind === 'timer_toggle') onTimerToggle?.();
      else if (cmd.kind === 'timer_reset') onTimerReset?.();
    },
    [isTauri, onOpenTab, onTimerReset, onTimerToggle, standaloneWindow]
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
                setContextMenu(null);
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
  }, [isTauri, refreshWindows, standaloneWindow]);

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

  // Lightweight minute-aligned clock watcher (only re-renders when HH:MM changes)
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setClockNow((prev) => (getMinuteKey(prev) === getMinuteKey(now) ? prev : now));
    }, 10_000);
    return () => window.clearInterval(id);
  }, []);

  // Reset optimistic play/pause whenever authoritative media updates
  useEffect(() => {
    setOptimisticMediaPlaying(null);
  }, [media.id, media.isPlaying]);

  // Sync menuOpen hit-test flag & close menu on Escape / outside click
  useEffect(() => {
    if (standaloneWindow) {
      const { width, height } = measuredSizeRef.current;
      bridge.syncDockWindowState(width, height, Boolean(contextMenu)).catch(() => {});
    }
    if (!contextMenu) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-dock-context-menu="true"]')) return;
      setContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [contextMenu, standaloneWindow]);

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

    return list.slice(0, 14);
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
        bridge.syncDockWindowState(w, h, Boolean(contextMenu)).catch(() => {});
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [contextMenu, entries.length]);

  const handleItemClick = useCallback(
    async (entry: DockEntry) => {
      setContextMenu(null);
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
    [onNotify, refreshWindows]
  );

  const handleCloseWindow = useCallback(
    async (hwnd: number) => {
      setContextMenu(null);
      setOpenWindows((prev) => prev.filter((w) => w.hwnd !== hwnd));
      await bridge.closeDockWindow(hwnd).catch((err) => {
        onNotify?.(err instanceof Error ? err.message : 'Не удалось закрыть окно');
      });
      window.setTimeout(() => {
        if (!autoHiddenRef.current) refreshWindows();
      }, 220);
    },
    [onNotify, refreshWindows]
  );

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
      const maxLeft = dockRect ? Math.max(86, dockRect.width - 86) : relCenter;
      const clampedX = Math.max(86, Math.min(maxLeft, relCenter));

      const targetWin =
        entry.windows.find((w) => w.isActive && !w.isMinimized) ||
        entry.windows.find((w) => !w.isMinimized) ||
        entry.windows[0];

      setContextMenu({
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

  const notePreview = useMemo(() => extractNotePreview(notes), [notes]);
  const batteryPct = Math.max(0, Math.min(100, Math.round(metrics.batteryPct)));
  const isCharging = metrics.batteryStatus === 'charging' || metrics.batteryStatus === 'ac';
  const batteryBadgeGradient =
    batteryPct <= 20 && !isCharging
      ? 'from-[#F43F5E] to-[#E11D48] text-white shadow-[0_4px_14px_rgba(244,63,94,0.35)]'
      : isCharging
        ? 'from-[#22C55E] to-[#10B981] text-[#052E16] shadow-[0_4px_14px_rgba(34,197,94,0.35)]'
        : 'from-[#38BDF8] to-[#2563EB] text-white shadow-[0_4px_14px_rgba(56,189,248,0.32)]';

  const mediaIsPlaying = optimisticMediaPlaying ?? media.isPlaying;
  const dividerCls = isLightTheme ? 'bg-slate-900/10' : 'bg-white/[0.08]';
  const tileSurfaceCls = isLightTheme
    ? 'bg-slate-900/[0.05] hover:bg-slate-900/[0.09] border-slate-900/[0.08]'
    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.07]';
  const mutedTextCls = isLightTheme ? 'text-slate-500' : 'text-[#8B95AB]';

  const dockBar = (
    <div
      ref={dockRef}
      data-testid="bottom-dock-island"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`relative w-[calc(100vw-24px)] max-w-[1460px] h-[60px] px-2.5 rounded-[20px] border backdrop-blur-2xl select-none flex items-center gap-2 transition-all duration-200 ease-out ${
        autoHidden ? 'translate-y-[82px] opacity-0 pointer-events-none' : 'translate-y-0 opacity-100 pointer-events-auto'
      } ${
        isLightTheme
          ? 'bg-[#F5F7FC]/92 border-slate-900/12 text-[#0D111A] shadow-[0_12px_34px_rgba(15,23,42,0.18)]'
          : 'bg-[#08090C]/92 border-[rgba(200,220,255,0.12)] text-[#F2F5FB] shadow-[0_14px_40px_rgba(0,0,0,0.68)]'
      }`}
    >
      {/* Upward Context Menu inside transparent dock overlay */}
      {contextMenu && (
        <div
          data-dock-context-menu="true"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${contextMenu.x}px`,
            WebkitAppRegion: 'no-drag',
          } as React.CSSProperties}
          className={`absolute bottom-[68px] -translate-x-1/2 min-w-[164px] rounded-[14px] border p-1.5 backdrop-blur-2xl z-50 pointer-events-auto shadow-2xl ${
            isLightTheme
              ? 'bg-[#F8FAFF]/96 border-slate-900/14 text-[#0D111A]'
              : 'bg-[#10131A]/96 border-[rgba(200,220,255,0.16)] text-[#F2F5FB]'
          }`}
        >
          <div className={`px-2 py-1 text-[10.5px] font-semibold truncate border-b mb-1 ${
            isLightTheme ? 'text-slate-500 border-slate-900/8' : 'text-[#8B95AB] border-white/8'
          }`}>
            {contextMenu.label}
          </div>
          {contextMenu.targetHwnd ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const entry = entries.find((x) => x.key === contextMenu.entryKey);
                  if (entry) handleItemClick(entry);
                  else setContextMenu(null);
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-[9px] text-[12px] font-medium cursor-pointer transition-colors ${
                  isLightTheme ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
                }`}
              >
                {contextMenu.isMinimized ? (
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
                  if (contextMenu.targetHwnd) {
                    handleCloseWindow(contextMenu.targetHwnd);
                  }
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[9px] text-[12px] font-medium text-[#FB7185] hover:bg-[#F43F5E]/15 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Закрыть</span>
              </button>
            </div>
          ) : contextMenu.shortcutTarget ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const target = contextMenu.shortcutTarget;
                setContextMenu(null);
                if (target) {
                  bridge.launchShortcut(target).catch(() => {});
                  window.setTimeout(refreshWindows, 650);
                }
              }}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-[9px] text-[12px] font-medium cursor-pointer transition-colors ${
                isLightTheme ? 'hover:bg-slate-900/8' : 'hover:bg-white/10'
              }`}
            >
              <Play className="w-3.5 h-3.5 text-[#22C55E]" />
              <span>Запустить</span>
            </button>
          ) : null}
        </div>
      )}

      {/* 1. Left Battery / Status Tile */}
      <button
        type="button"
        title={isCharging ? `Питание / Зарядка · ${batteryPct}%` : `Батарея · ${batteryPct}%`}
        onClick={(e) => {
          e.stopPropagation();
          dispatchCommand({ kind: 'open_tab', tab: 'controls' });
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`h-[42px] px-2.5 rounded-[13px] bg-gradient-to-br ${batteryBadgeGradient} flex items-center gap-1 shrink-0 cursor-pointer pointer-events-auto transition-transform hover:scale-[1.03] active:scale-95`}
      >
        {isCharging ? (
          <BatteryCharging className="w-4 h-4 shrink-0" />
        ) : (
          <Battery className="w-4 h-4 shrink-0" />
        )}
        <span className="text-[12.5px] font-bold tabular-nums leading-none">{batteryPct}%</span>
      </button>

      {/* 2. Mini Notes Widget */}
      <button
        type="button"
        title={`Заметки: ${notePreview.title} — ${notePreview.subtitle}`}
        onClick={(e) => {
          e.stopPropagation();
          dispatchCommand({ kind: 'open_tab', tab: 'note' });
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`hidden xl:flex h-[42px] w-[144px] px-2.5 rounded-[13px] border items-center gap-2 text-left shrink-0 cursor-pointer pointer-events-auto transition-colors ${tileSurfaceCls}`}
      >
        <div className="w-6 h-6 rounded-[8px] bg-[#F5A623]/18 text-[#F5A623] flex items-center justify-center shrink-0">
          <StickyNote className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold truncate">{notePreview.title}</span>
            {notePreview.openTasks > 0 && (
              <span className="text-[9.5px] font-bold px-1 rounded bg-[#F5A623]/20 text-[#F5A623] tabular-nums shrink-0">
                {notePreview.openTasks}
              </span>
            )}
          </div>
          <div className={`text-[10px] truncate ${mutedTextCls}`}>{notePreview.subtitle}</div>
        </div>
      </button>

      {/* 3. Mini Focus Timer Widget */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`hidden md:flex h-[42px] px-2.5 rounded-[13px] border items-center gap-2 shrink-0 pointer-events-auto transition-colors ${
          timer.running
            ? 'bg-[#F43F5E]/12 border-[#F43F5E]/55'
            : isLightTheme
              ? 'bg-slate-900/[0.04] border-[#F43F5E]/35'
              : 'bg-white/[0.04] border-[#F43F5E]/38'
        }`}
      >
        <button
          type="button"
          title={`${timer.label} — открыть таймер`}
          onClick={(e) => {
            e.stopPropagation();
            dispatchCommand({ kind: 'open_tab', tab: 'note' });
          }}
          className="text-left cursor-pointer pr-0.5"
        >
          <div className="text-[13px] font-bold tabular-nums leading-tight">
            {formatDockDuration(timerSec)}
          </div>
          <div className={`text-[9.5px] leading-tight truncate max-w-[54px] ${mutedTextCls}`}>
            {timer.label || 'Фокус'}
          </div>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title={timer.running ? 'Пауза' : 'Старт'}
            aria-label={timer.running ? 'Пауза таймера' : 'Запустить таймер'}
            onClick={(e) => {
              e.stopPropagation();
              dispatchCommand({ kind: 'timer_toggle' });
            }}
            className={`w-6 h-6 rounded-[8px] flex items-center justify-center cursor-pointer transition-colors ${
              timer.running
                ? 'bg-[#F43F5E] text-white hover:bg-[#E11D48]'
                : isLightTheme
                  ? 'bg-slate-900/10 hover:bg-slate-900/18 text-[#0D111A]'
                  : 'bg-white/10 hover:bg-white/18 text-[#F2F5FB]'
            }`}
          >
            {timer.running ? (
              <Pause className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            title="Сброс таймера"
            aria-label="Сброс таймера"
            onClick={(e) => {
              e.stopPropagation();
              dispatchCommand({ kind: 'timer_reset' });
            }}
            className={`w-6 h-6 rounded-[8px] flex items-center justify-center cursor-pointer transition-colors ${
              isLightTheme
                ? 'hover:bg-slate-900/10 text-slate-600'
                : 'hover:bg-white/10 text-[#94A3B8] hover:text-[#F2F5FB]'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 4. Quick Toggles (Wi-Fi & Bluetooth) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`flex h-[42px] px-1 rounded-[13px] border items-center gap-1 shrink-0 pointer-events-auto ${
          isLightTheme
            ? 'bg-slate-900/[0.04] border-slate-900/[0.08]'
            : 'bg-white/[0.04] border-white/[0.07]'
        }`}
      >
        <button
          type="button"
          title={
            controls.wifiEnabled
              ? `Wi-Fi включён${controls.wifiSsid ? ` · ${controls.wifiSsid}` : ''}`
              : 'Wi-Fi выключен'
          }
          aria-label="Переключить Wi-Fi"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleWifi();
          }}
          className={`w-8 h-8 rounded-[9px] flex items-center justify-center cursor-pointer transition-all ${
            controls.wifiEnabled
              ? 'bg-[#2563EB]/25 text-[#60A5FA] ring-1 ring-[#3B82F6]/40'
              : isLightTheme
                ? 'text-slate-500 hover:bg-slate-900/8'
                : 'text-[#64748B] hover:bg-white/8 hover:text-[#CBD5E1]'
          }`}
        >
          <Wifi className="w-4 h-4" />
        </button>

        <button
          type="button"
          title={controls.bluetoothEnabled ? 'Bluetooth включён' : 'Bluetooth выключен'}
          aria-label="Переключить Bluetooth"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleBluetooth();
          }}
          className={`w-8 h-8 rounded-[9px] flex items-center justify-center cursor-pointer transition-all ${
            controls.bluetoothEnabled
              ? 'bg-[#6366F1]/25 text-[#818CF8] ring-1 ring-[#6366F1]/40'
              : isLightTheme
                ? 'text-slate-500 hover:bg-slate-900/8'
                : 'text-[#64748B] hover:bg-white/8 hover:text-[#CBD5E1]'
          }`}
        >
          <Bluetooth className="w-4 h-4" />
        </button>
      </div>

      <div aria-hidden="true" className={`w-px h-7 shrink-0 ${dividerCls}`} />

      {/* 5. Apps Zone (Pinned Shortcuts + Open Windows) */}
      <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5 overflow-hidden px-0.5">
        {entries.length === 0 ? (
          <span className={`text-[11px] truncate ${mutedTextCls}`}>Нет открытых окон</span>
        ) : (
          entries.map((entry) => {
            const dotColor = entry.isActive ? accentColor || '#6E87FF' : '#94A3B8';
            return (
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
                  if (targetWin) {
                    handleCloseWindow(targetWin.hwnd);
                  }
                }}
                onContextMenu={(e) => handleItemContextMenu(e, entry)}
                onPointerDown={(e) => e.stopPropagation()}
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                className={`group relative w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer pointer-events-auto hover:-translate-y-0.5 active:scale-95 ${
                  entry.isActive
                    ? isLightTheme
                      ? 'bg-[#DCE3F2] ring-1 ring-slate-900/14'
                      : 'bg-[#1D2230] ring-1 ring-[rgba(200,220,255,0.2)]'
                    : isLightTheme
                      ? 'bg-[#E8ECF6]/80 hover:bg-[#DCE3F2]'
                      : 'bg-[#13161E]/85 hover:bg-[#1C212E]'
                } ${entry.allMinimized ? 'opacity-75' : 'opacity-100'}`}
              >
                {entry.iconUrl ? (
                  <img
                    src={entry.iconUrl}
                    alt={entry.label}
                    draggable={false}
                    className="w-[21px] h-[21px] object-contain pointer-events-none select-none"
                  />
                ) : (
                  <DockFallbackIcon
                    iconKey={entry.iconKey}
                    exeHint={entry.exeHint}
                    label={entry.label}
                    isLightTheme={isLightTheme}
                  />
                )}

                {entry.isRunning && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-[2.5px] left-1/2 -translate-x-1/2 rounded-full transition-all duration-150 pointer-events-none ${
                      entry.isActive ? 'w-3 h-[3px]' : 'w-1 h-1 opacity-75'
                    }`}
                    style={{ backgroundColor: dotColor }}
                  />
                )}
              </button>
            );
          })
        )}
      </div>

      <div aria-hidden="true" className={`hidden lg:block w-px h-7 shrink-0 ${dividerCls}`} />

      {/* 6. Mini PC Monitor (CPU / RAM / GPU) */}
      <button
        type="button"
        title={`Система · CPU ${Math.round(metrics.cpuPct)}% · RAM ${Math.round(metrics.ramPct)}% · GPU ${Math.round(metrics.gpuPct)}%`}
        onClick={(e) => {
          e.stopPropagation();
          dispatchCommand({ kind: 'open_tab', tab: 'controls' });
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`hidden lg:flex h-[42px] px-2.5 rounded-[13px] border flex-col justify-center gap-[3px] w-[114px] shrink-0 cursor-pointer pointer-events-auto transition-colors ${tileSurfaceCls}`}
      >
        {[
          { label: 'CPU', pct: Math.round(metrics.cpuPct) },
          { label: 'RAM', pct: Math.round(metrics.ramPct) },
          { label: 'GPU', pct: Math.round(metrics.gpuPct) },
        ].map((row) => (
          <div key={row.label} className="flex items-center gap-1.5 text-[9.5px] leading-none">
            <span className={`w-[22px] text-left font-semibold ${mutedTextCls}`}>{row.label}</span>
            <div
              className={`flex-1 h-[4px] rounded-full overflow-hidden ${
                isLightTheme ? 'bg-slate-900/12' : 'bg-white/10'
              }`}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(4, Math.min(100, row.pct))}%`,
                  backgroundColor: getLoadColor(row.pct),
                }}
              />
            </div>
            <span className="w-[24px] text-right font-semibold tabular-nums">{row.pct}%</span>
          </div>
        ))}
      </button>

      {/* 7a. Mini Now-Playing Media Tile */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`hidden sm:flex h-[42px] w-[154px] px-1.5 rounded-[13px] border items-center gap-2 shrink-0 pointer-events-auto transition-colors ${tileSurfaceCls}`}
      >
        <button
          type="button"
          title={media.title ? `${media.title} — ${media.artist}` : 'Открыть плеер'}
          onClick={(e) => {
            e.stopPropagation();
            dispatchCommand({ kind: 'open_tab', tab: 'home' });
          }}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          {media.coverUrl ? (
            <img
              src={media.coverUrl}
              alt={media.title || 'Cover'}
              draggable={false}
              className="w-[30px] h-[30px] rounded-[8px] object-cover shrink-0 bg-black/30"
            />
          ) : (
            <div
              className="w-[30px] h-[30px] rounded-[8px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${media.accentColor || accentColor || '#6E87FF'}28` }}
            >
              <Music
                className="w-3.5 h-3.5"
                style={{ color: media.accentColor || accentColor || '#6E87FF' }}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold truncate leading-tight">
              {media.title || 'Не играет'}
            </div>
            <div className={`text-[9.5px] truncate leading-tight ${mutedTextCls}`}>
              {media.artist || media.sourceApp || 'Плеер'}
            </div>
          </div>
        </button>

        <button
          type="button"
          title={mediaIsPlaying ? 'Пауза' : 'Воспроизвести'}
          aria-label={mediaIsPlaying ? 'Пауза медиа' : 'Воспроизвести медиа'}
          onClick={(e) => {
            e.stopPropagation();
            handleMediaPlayPause();
          }}
          className={`w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
            mediaIsPlaying
              ? 'bg-white text-[#08090C] hover:bg-white/90'
              : isLightTheme
                ? 'bg-slate-900/10 hover:bg-slate-900/18 text-[#0D111A]'
                : 'bg-white/10 hover:bg-white/18 text-[#F2F5FB]'
          }`}
        >
          {mediaIsPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          )}
        </button>
      </div>

      {/* 7b. Date, Clock & Weather */}
      <button
        type="button"
        title={
          forecast
            ? `${forecast.city.name} · ${Math.round(forecast.currentTempC)}° · ${forecast.conditionLabel}`
            : 'Открыть погоду'
        }
        onClick={(e) => {
          e.stopPropagation();
          dispatchCommand({ kind: 'open_tab', tab: 'weather' });
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={`h-[42px] px-2.5 rounded-[13px] border flex items-center gap-2 shrink-0 cursor-pointer pointer-events-auto transition-colors ${tileSurfaceCls}`}
      >
        <div className="text-right leading-tight">
          <div className="text-[12.5px] font-bold tabular-nums">{formatClockTime(clockNow)}</div>
          <div className={`text-[9.5px] leading-tight ${mutedTextCls}`}>
            {formatClockDate(clockNow)}
          </div>
        </div>
        <div aria-hidden="true" className={`w-px h-5 ${dividerCls}`} />
        <div className="flex items-center gap-1">
          <DockWeatherGlyph code={forecast?.conditionCode} isNight={forecast?.isNight} />
          <span className="text-[12px] font-bold tabular-nums">
            {forecast ? `${Math.round(forecast.currentTempC)}°` : '—°'}
          </span>
        </div>
      </button>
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
