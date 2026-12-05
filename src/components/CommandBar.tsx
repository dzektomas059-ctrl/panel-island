import React, { useMemo, useState } from 'react';
import {
  Search,
  Crop,
  Monitor,
  ScanText,
  QrCode,
  Pipette,
  Wifi,
  Bluetooth,
  Contrast,
  Lock,
  Sparkles,
  Globe,
  Timer,
  Calculator,
  CornerDownLeft,
  ShieldCheck,
  Mic,
  EyeOff,
  Activity,
  Wallpaper,
} from 'lucide-react';
import type { IslandSettings, LauncherShortcut, SelectionOverlayMode, SystemControlsState } from '../types/island';
import type { Translations } from '../i18n/translations';
import { parseCommandInput } from '../lib/pureLogic';
import { bridge } from '../lib/bridge';

interface CommandBarProps {
  open: boolean;
  settings: IslandSettings;
  controls: SystemControlsState;
  shortcuts: LauncherShortcut[];
  isLightTheme?: boolean;
  t: Translations;
  onClose: () => void;
  onOpenOverlay: (mode: SelectionOverlayMode) => void;
  onFullscreenShot: () => void;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onUpdateControls: (patch: Partial<SystemControlsState>) => void;
  onToggleTheme: () => void;
  onStartTimer: (sec: number, label: string) => void;
  onAskAi: (question: string) => void;
  onToggleMic: () => void;
  onLockScreen: () => void;
  onOpenTaskManager: () => void;
  onOpenWallpapers: () => void;
}

interface CommandAction {
  id: string;
  label: string;
  source: string;
  icon: React.ComponentType<{ className?: string }>;
  iconUrl?: string;
  run: () => void;
}

export const CommandBar: React.FC<CommandBarProps> = ({
  open,
  settings,
  controls,
  shortcuts,
  isLightTheme = false,
  t,
  onClose,
  onOpenOverlay,
  onFullscreenShot,
  onUpdateSettings,
  onUpdateControls,
  onToggleTheme,
  onStartTimer,
  onAskAi,
  onToggleMic,
  onLockScreen,
  onOpenTaskManager,
  onOpenWallpapers,
}) => {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const parsed = useMemo(() => parseCommandInput(query), [query]);

  const builtinCommands: CommandAction[] = useMemo(
    () => [
      { id: 'cmd-region', label: 'Скриншот области', source: 'Island', icon: Crop, run: () => onOpenOverlay('region_screenshot') },
      { id: 'cmd-full', label: 'Скриншот экрана', source: 'Island', icon: Monitor, run: onFullscreenShot },
      { id: 'cmd-ocr', label: 'Текст с экрана (OCR)', source: 'Island', icon: ScanText, run: () => onOpenOverlay('ocr') },
      { id: 'cmd-qr', label: 'QR-код с экрана', source: 'Island', icon: QrCode, run: () => onOpenOverlay('qr_scan') },
      { id: 'cmd-pick', label: 'Пипетка цвета', source: 'Island', icon: Pipette, run: () => onOpenOverlay('color_picker') },
      {
        id: 'cmd-autohide',
        label: 'Автоскрытие: вкл. / выкл.',
        source: 'Island',
        icon: EyeOff,
        run: () => onUpdateSettings({ autoHide: !settings.autoHide }),
      },
      {
        id: 'cmd-hidefs',
        label: 'Прятать над программами на весь экран: вкл. / выкл.',
        source: 'Island',
        icon: Monitor,
        run: () => onUpdateSettings({ hideInFullscreen: !settings.hideInFullscreen }),
      },
      {
        id: 'cmd-wifi',
        label: 'Wi-Fi: включить или выключить',
        source: 'Island',
        icon: Wifi,
        run: () => onUpdateControls({ wifiEnabled: !controls.wifiEnabled }),
      },
      {
        id: 'cmd-bt',
        label: 'Bluetooth: включить или выключить',
        source: 'Island',
        icon: Bluetooth,
        run: () => onUpdateControls({ bluetoothEnabled: !controls.bluetoothEnabled }),
      },
      {
        id: 'cmd-vpn',
        label: 'VPN: включить или выключить',
        source: 'Island',
        icon: ShieldCheck,
        run: () => onUpdateControls({ vpnConnected: !controls.vpnConnected }),
      },
      { id: 'cmd-wallpapers', label: t.command.changeWallpaper, source: 'Island', icon: Wallpaper, run: onOpenWallpapers },
      { id: 'cmd-taskmgr', label: 'Диспетчер задач', source: 'Windows', icon: Activity, run: onOpenTaskManager },
      { id: 'cmd-theme', label: 'Тема оформления: переключить', source: 'Island', icon: Contrast, run: onToggleTheme },
      { id: 'cmd-mic', label: 'Микрофон: выключить или включить', source: 'Island', icon: Mic, run: onToggleMic },
      { id: 'cmd-lock', label: 'Заблокировать компьютер', source: 'Island', icon: Lock, run: onLockScreen },
      ...shortcuts.map((sc) => ({
        id: `sc-${sc.id}`,
        label: sc.name,
        source: sc.target,
        icon: Globe,
        iconUrl: sc.iconUrl,
        run: () => {
          bridge.launchShortcut(sc.target).catch(() => {});
        },
      })),
    ],
    [
      controls.bluetoothEnabled,
      controls.vpnConnected,
      controls.wifiEnabled,
      onOpenTaskManager,
      onOpenWallpapers,
      settings.autoHide,
      settings.hideInFullscreen,
      shortcuts,
      t.command.changeWallpaper,
    ]
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: CommandAction[] = [];

    if (parsed.kind === 'math' && parsed.value) {
      list.push({
        id: 'math-res',
        label: `= ${parsed.value}`,
        source: t.command.calcResult,
        icon: Calculator,
        run: () => navigator.clipboard?.writeText(parsed.value || '').catch(() => {}),
      });
    } else if (parsed.kind === 'timer' && parsed.numberValue) {
      list.push({
        id: 'timer-res',
        label: `Запустить таймер: ${Math.round(parsed.numberValue / 60)} мин (${parsed.label})`,
        source: 'Island',
        icon: Timer,
        run: () => onStartTimer(parsed.numberValue!, parsed.label || 'Таймер'),
      });
    } else if (parsed.kind === 'brightness' && parsed.numberValue !== undefined) {
      list.push({
        id: 'bright-res',
        label: `Установить яркость мониторов: ${parsed.numberValue}%`,
        source: 'Island',
        icon: Monitor,
        run: () =>
          onUpdateControls({
            monitors: controls.monitors.map((m) => ({ ...m, brightness: parsed.numberValue! })),
          }),
      });
    }

    const matching = q
      ? builtinCommands.filter((c) => c.label.toLowerCase().includes(q) || c.source.toLowerCase().includes(q))
      : builtinCommands.slice(0, 6);

    list.push(...matching.slice(0, 6));

    if (q) {
      list.push({
        id: 'ask-ai',
        label: `${t.command.askAi}: «${query.trim()}»`,
        source: settings.ai.model,
        icon: Sparkles,
        run: () => onAskAi(query.trim()),
      });
      list.push({
        id: 'web-search',
        label: `${t.command.searchWeb}: «${query.trim()}»`,
        source: 'Google',
        icon: Globe,
        run: () => window.open(`https://www.google.com/search?q=${encodeURIComponent(query.trim())}`, '_blank', 'noopener'),
      });
    }

    return list;
  }, [query, parsed, builtinCommands, controls.monitors, settings.ai.model, t]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-16 px-4" onClick={onClose}>
      <div
        data-testid="command-bar"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelected((s) => Math.min(results.length - 1, s + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelected((s) => Math.max(0, s - 1));
          } else if (e.key === 'Enter' && results[selected]) {
            e.preventDefault();
            results[selected].run();
            onClose();
          }
        }}
        className={`w-full max-w-[740px] rounded-[24px] border shadow-2xl overflow-hidden ${
          isLightTheme
            ? 'bg-[#F5F7FC] border-slate-900/12 text-[#0D111A]'
            : 'bg-[#0B0D12] border-[rgba(200,220,255,0.1)] text-[#F2F5FB]'
        }`}
      >
        <div
          className={`flex items-center gap-3 px-5 py-3.5 border-b ${
            isLightTheme ? 'border-slate-900/8' : 'border-white/6'
          }`}
        >
          <Search className={`w-4.5 h-4.5 shrink-0 ${isLightTheme ? 'text-slate-500' : 'text-[#858EA3]'}`} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            autoFocus
            placeholder={t.command.placeholder}
            className={`flex-1 bg-transparent text-[15px] focus:outline-none ${
              isLightTheme
                ? 'text-[#0D111A] placeholder-slate-400'
                : 'text-[#F2F5FB] placeholder-[#545C70]'
            }`}
          />
          <kbd
            className={`px-2 py-1 rounded-lg border text-[11px] font-mono ${
              isLightTheme
                ? 'bg-white border-slate-900/10 text-slate-500'
                : 'bg-[#161922] border-white/8 text-[#858EA3]'
            }`}
          >
            Alt+Space
          </kbd>
        </div>

        <div className="p-2.5 space-y-1 max-h-[340px] overflow-y-auto island-scroll">
          {results.map((item, idx) => {
            const Icon = item.icon;
            const isSel = idx === selected;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelected(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`w-full px-3.5 py-2.5 rounded-[14px] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                  isSel
                    ? isLightTheme
                      ? 'bg-[#E2E8F7] text-[#0D111A]'
                      : 'bg-[#181C26] text-[#F2F5FB]'
                    : isLightTheme
                      ? 'text-slate-700 hover:bg-slate-900/5'
                      : 'text-[#CBD5E1] hover:bg-[#12151C]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.iconUrl ? (
                    <img src={item.iconUrl} alt="" className="w-4 h-4 rounded object-contain shrink-0" />
                  ) : (
                    <Icon className={`w-4 h-4 shrink-0 ${isLightTheme ? 'text-slate-500' : 'text-[#858EA3]'}`} />
                  )}
                  <span className="text-[13.5px] font-medium truncate">{item.label}</span>
                </div>
                <div className={`flex items-center gap-2 text-[12px] shrink-0 ${isLightTheme ? 'text-slate-500' : 'text-[#545C70]'}`}>
                  <span>{item.source}</span>
                  {isSel && <CornerDownLeft className={`w-3.5 h-3.5 ${isLightTheme ? 'text-slate-600' : 'text-[#858EA3]'}`} />}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
