import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Calculator,
  Code2,
  Folder,
  Globe,
  MessageSquare,
  Music,
  Terminal,
} from 'lucide-react';
import type { DockWindowItem, LauncherShortcut } from '../types/island';
import { bridge } from '../lib/bridge';

interface BottomDockProps {
  shortcuts: LauncherShortcut[];
  isLightTheme: boolean;
  accentColor: string;
  standaloneWindow?: boolean;
  onNotify?: (msg: string) => void;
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
  const cls = `w-[20px] h-[20px] ${isLightTheme ? 'text-[#1E293B]' : 'text-[#E2E8F0]'}`;
  if (hint.includes('terminal') || hint.includes('cmd') || hint.includes('powershell') || hint === 'wt') {
    return <Terminal className={cls} />;
  }
  if (hint.includes('explorer') || hint.includes('folder') || hint.includes('проводник')) {
    return <Folder className="w-[20px] h-[20px] text-[#F59E0B]" />;
  }
  if (hint.includes('code') || hint.includes('vscode') || hint.includes('idea')) {
    return <Code2 className="w-[20px] h-[20px] text-[#38BDF8]" />;
  }
  if (
    hint.includes('chrome') ||
    hint.includes('brave') ||
    hint.includes('edge') ||
    hint.includes('firefox') ||
    hint.includes('opera') ||
    hint.includes('browser')
  ) {
    return <Globe className="w-[20px] h-[20px] text-[#60A5FA]" />;
  }
  if (hint.includes('telegram') || hint.includes('discord') || hint.includes('slack')) {
    return <MessageSquare className="w-[20px] h-[20px] text-[#818CF8]" />;
  }
  if (hint.includes('spotify') || hint.includes('music') || hint.includes('yandex')) {
    return <Music className="w-[20px] h-[20px] text-[#34D399]" />;
  }
  if (hint.includes('calc')) {
    return <Calculator className={cls} />;
  }
  return <AppWindow className={cls} />;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  shortcuts,
  isLightTheme,
  accentColor,
  standaloneWindow = false,
  onNotify,
}) => {
  const [openWindows, setOpenWindows] = useState<DockWindowItem[]>([]);
  const dockRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    refreshWindows();
    const id = window.setInterval(refreshWindows, 1200);
    return () => window.clearInterval(id);
  }, [refreshWindows]);

  const entries = useMemo<DockEntry[]>(() => {
    const groupedByExe = new Map<string, DockWindowItem[]>();
    for (const w of openWindows) {
      const key = normalizeExeKey(w.exeName || w.exePath) || `hwnd-${w.hwnd}`;
      const existing = groupedByExe.get(key);
      if (existing) {
        existing.push(w);
      } else {
        groupedByExe.set(key, [w]);
      }
    }

    const usedWindowKeys = new Set<string>();
    const list: DockEntry[] = [];

    for (const sc of shortcuts) {
      const key = normalizeExeKey(sc.target) || `sc-${sc.id}`;
      const matched = key ? groupedByExe.get(key) || [] : [];
      if (matched.length > 0 && key) {
        usedWindowKeys.add(key);
      }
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
        isActive: matched.some((w) => w.isActive),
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
        tooltip:
          wins.length > 1 ? `${baseName} (${wins.length})` : primaryWin.title || baseName,
        iconUrl: wins.find((w) => w.iconUrl)?.iconUrl,
        exeHint: primaryWin.exeName || primaryWin.title,
        windows: wins,
        isRunning: true,
        isActive: wins.some((w) => w.isActive),
      });
    }

    return list.slice(0, 18);
  }, [openWindows, shortcuts]);

  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        bridge.syncDockWindowState(Math.ceil(rect.width), Math.ceil(rect.height)).catch(() => {});
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [entries.length]);

  const handleItemClick = useCallback(
    async (entry: DockEntry) => {
      if (entry.windows.length > 0) {
        const activeIdx = entry.windows.findIndex((w) => w.isActive);
        let targetWin = entry.windows[0];
        if (activeIdx >= 0 && entry.windows.length > 1) {
          targetWin = entry.windows[(activeIdx + 1) % entry.windows.length];
        } else if (activeIdx >= 0) {
          targetWin = entry.windows[activeIdx];
        } else {
          targetWin = entry.windows.find((w) => !w.isMinimized) || entry.windows[0];
        }
        await bridge.focusDockWindow(targetWin.hwnd).catch((err) => {
          onNotify?.(err instanceof Error ? err.message : 'Не удалось переключить окно');
        });
        await refreshWindows();
        return;
      }

      if (entry.shortcut) {
        await bridge.launchShortcut(entry.shortcut.target).catch((err) => {
          onNotify?.(err instanceof Error ? err.message : `Не удалось запустить ${entry.label}`);
        });
        window.setTimeout(refreshWindows, 600);
      }
    },
    [onNotify, refreshWindows]
  );

  if (entries.length === 0) {
    return null;
  }

  const dockBar = (
    <div
      ref={dockRef}
      data-testid="bottom-dock-island"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`w-fit max-w-[96vw] inline-flex items-center gap-1.5 px-2.5 pt-2 pb-2 rounded-t-[20px] rounded-b-none border-t border-x backdrop-blur-2xl select-none pointer-events-auto transition-colors duration-200 ${
        isLightTheme
          ? 'bg-[#F5F7FC]/94 border-slate-900/12 text-[#0D111A] shadow-[0_-10px_30px_rgba(15,23,42,0.16)]'
          : 'bg-[#08090C]/95 border-[rgba(200,220,255,0.11)] text-[#F2F5FB] shadow-[0_-10px_34px_rgba(0,0,0,0.62)]'
      }`}
    >
      {entries.map((entry) => {
        const dotColor = entry.isActive ? accentColor || '#F2F5FB' : '#94A3B8';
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
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className={`group relative w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer pointer-events-auto hover:-translate-y-0.5 active:scale-95 ${
              entry.isActive
                ? isLightTheme
                  ? 'bg-[#DCE3F2] ring-1 ring-slate-900/12'
                  : 'bg-[#1D2230] ring-1 ring-[rgba(200,220,255,0.16)]'
                : isLightTheme
                  ? 'bg-[#E8ECF6] hover:bg-[#DCE3F2]'
                  : 'bg-[#13161E] hover:bg-[#1C212E]'
            }`}
          >
            {entry.iconUrl ? (
              <img
                src={entry.iconUrl}
                alt={entry.label}
                draggable={false}
                className="w-[22px] h-[22px] object-contain pointer-events-none select-none"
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
                  entry.isActive ? 'w-2.5 h-[3px]' : 'w-1 h-1 opacity-75'
                }`}
                style={{ backgroundColor: dotColor }}
              />
            )}
          </button>
        );
      })}
    </div>
  );

  if (standaloneWindow) {
    return (
      <div className="w-screen h-screen bg-transparent flex items-end justify-center overflow-hidden pointer-events-none">
        {dockBar}
      </div>
    );
  }

  return (
    <div className="fixed bottom-0 inset-x-0 z-40 flex justify-center pointer-events-none">
      {dockBar}
    </div>
  );
};
