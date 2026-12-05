import React, { useEffect, useRef, useState } from 'react';
import {
  Wifi,
  Bluetooth,
  Contrast,
  BatteryCharging,
  List,
  ArrowDown,
  ArrowUp,
  Sun,
  Lock,
  Moon,
  RotateCcw,
  Power,
  Check,
  Headphones,
  Mouse,
  Keyboard,
  Speaker,
  Rocket,
  ChevronRight,
  Activity,
  RefreshCw,
  Wallpaper,
} from 'lucide-react';
import type { BluetoothDevice, SystemControlsState, SystemMetrics } from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge, isTauriRuntime } from '../../lib/bridge';

interface ControlsTabProps {
  controls: SystemControlsState;
  metrics: SystemMetrics;
  autoStart: boolean;
  isLightTheme: boolean;
  t: Translations;
  onUpdateControls: (patch: Partial<SystemControlsState>) => void;
  onRefreshControls: (forceBt?: boolean) => void;
  onConnectWifi: (ssid: string) => void;
  onConnectBluetoothDevice: (dev: BluetoothDevice) => void;
  onOpenBluetoothSettings: () => void;
  onOpenTaskManager: () => void;
  onToggleDarkTheme: () => void;
  onToggleAutoStart: (enabled: boolean) => void;
  onOpenAutostartTab: () => void;
  onOpenWallpapers: () => void;
  onNotify: (msg: string) => void;
}

export const ControlsTab: React.FC<ControlsTabProps> = ({
  controls,
  metrics,
  autoStart,
  isLightTheme,
  t,
  onUpdateControls,
  onRefreshControls,
  onConnectWifi,
  onConnectBluetoothDevice,
  onOpenBluetoothSettings,
  onOpenTaskManager,
  onToggleDarkTheme,
  onToggleAutoStart,
  onOpenAutostartTab,
  onOpenWallpapers,
  onNotify,
}) => {
  const [openMenu, setOpenMenu] = useState<'wifi' | 'bt' | null>(null);
  const [confirmPower, setConfirmPower] = useState<'sleep' | 'restart' | 'shutdown' | null>(null);
  const [brightnessDraft, setBrightnessDraft] = useState<Record<string, number>>({});
  const brightnessTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setBrightnessDraft({});
  }, [controls.monitors]);

  useEffect(() => {
    return () => {
      if (brightnessTimerRef.current !== null) {
        window.clearTimeout(brightnessTimerRef.current);
      }
    };
  }, []);

  const cardCls = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';
  const subCardCls = isLightTheme
    ? 'bg-[#ECEEF4] hover:bg-[#E2E6F0] border border-black/8'
    : 'bg-[#12151C] hover:bg-[#191D27] border border-[rgba(200,220,255,0.06)]';

  const commitBrightness = (monId: string, val: number, immediate = false) => {
    if (brightnessTimerRef.current !== null) {
      window.clearTimeout(brightnessTimerRef.current);
      brightnessTimerRef.current = null;
    }
    const send = () => {
      onUpdateControls({
        monitors: controls.monitors.map((m) =>
          m.id === monId ? { ...m, brightness: val } : m
        ),
      });
    };
    if (immediate) {
      send();
    } else {
      brightnessTimerRef.current = window.setTimeout(() => {
        brightnessTimerRef.current = null;
        send();
      }, 120);
    }
  };

  const handlePowerClick = async (action: 'lock' | 'sleep' | 'restart' | 'shutdown', label: string) => {
    if (action === 'lock') {
      try {
        await bridge.triggerPowerAction('lock');
        onNotify(`${label}: команда отправлена`);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : `Ошибка: ${label}`);
      }
      return;
    }
    if (confirmPower !== action) {
      setConfirmPower(action);
      setTimeout(() => setConfirmPower((cur) => (cur === action ? null : cur)), 3500);
      return;
    }
    setConfirmPower(null);
    try {
      await bridge.triggerPowerAction(action);
      onNotify(`${label}: выполняется`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Ошибка: ${label}`);
    }
  };

  const visibleMonitors = controls.monitors.slice(0, 2);

  return (
    <div className="px-5 pb-4 space-y-2.5 h-full overflow-y-auto island-scroll select-none relative">
      {/* Top 4 cards */}
      <div className="grid grid-cols-4 gap-3">
        {/* Wi-Fi */}
        <div className={`${cardCls} rounded-[20px] p-3.5 relative flex flex-col justify-between min-h-[112px]`}>
          <div className="flex items-start justify-between">
            <button
              type="button"
              onClick={() => onUpdateControls({ wifiEnabled: !controls.wifiEnabled })}
              aria-label="Переключить Wi-Fi"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                controls.wifiEnabled ? 'bg-[#7C96FF] text-[#08090C]' : 'bg-[#1F2430] text-[#858EA3]'
              }`}
            >
              <Wifi className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu((m) => {
                  const next = m === 'wifi' ? null : 'wifi';
                  if (next === 'wifi') onRefreshControls(false);
                  return next;
                });
              }}
              aria-label="Список Wi-Fi сетей"
              className="w-7 h-7 rounded-full bg-[#1C202B] text-[#858EA3] hover:text-[#F2F5FB] flex items-center justify-center cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
          <div>
            <div className="text-[13.5px] font-semibold leading-tight">{t.controls.wifi}</div>
            <div className="text-[11.5px] text-[#858EA3] truncate mt-0.5">
              {controls.wifiEnabled ? controls.wifiSsid || t.controls.enabled : t.controls.disabled}
            </div>
          </div>

          {openMenu === 'wifi' && (
            <div className="absolute top-full left-0 mt-1.5 w-64 rounded-[18px] bg-[#161922] border border-[rgba(200,220,255,0.12)] p-2 z-30 shadow-2xl">
              <div className="flex items-center justify-between px-2 py-1 mb-1 text-[11px] text-[#858EA3]">
                <span>Сети Wi-Fi</span>
                <button
                  type="button"
                  onClick={() => onRefreshControls(false)}
                  aria-label="Обновить Wi-Fi сети"
                  className="p-1 rounded-lg hover:bg-white/5 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>
              {controls.wifiNetworks.length === 0 ? (
                <div className="px-3 py-2 text-[11.5px] text-[#858EA3]">
                  {controls.wifiEnabled ? 'Доступные сети не найдены' : 'Wi-Fi адаптер выключен'}
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto island-scroll space-y-0.5">
                  {controls.wifiNetworks.map((net) => (
                    <button
                      key={net.ssid}
                      type="button"
                      onClick={() => {
                        onConnectWifi(net.ssid);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#1F2430] flex items-center justify-between text-[12px] cursor-pointer"
                    >
                      <span className="truncate font-medium">{net.ssid}</span>
                      <span className="text-[#858EA3] tabular-nums flex items-center gap-1.5 shrink-0">
                        {net.signal}%
                        {net.connected && <Check className="w-3.5 h-3.5 text-[#6E87FF]" />}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bluetooth */}
        <div className={`${cardCls} rounded-[20px] p-3.5 relative flex flex-col justify-between min-h-[112px]`}>
          <div className="flex items-start justify-between">
            <button
              type="button"
              onClick={() => onUpdateControls({ bluetoothEnabled: !controls.bluetoothEnabled })}
              aria-label="Переключить Bluetooth"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                controls.bluetoothEnabled ? 'bg-[#7C96FF] text-[#08090C]' : 'bg-[#1F2430] text-[#858EA3]'
              }`}
            >
              <Bluetooth className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu((m) => {
                  const next = m === 'bt' ? null : 'bt';
                  if (next === 'bt') onRefreshControls(true);
                  return next;
                });
              }}
              aria-label="Список Bluetooth устройств"
              className="w-7 h-7 rounded-full bg-[#1C202B] text-[#858EA3] hover:text-[#F2F5FB] flex items-center justify-center cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
          <div>
            <div className="text-[13.5px] font-semibold leading-tight">{t.controls.bluetooth}</div>
            <div className="text-[11.5px] text-[#858EA3] mt-0.5 truncate">
              {controls.bluetoothEnabled
                ? controls.bluetoothDevices.find((d) => d.connected)?.name || t.controls.enabled
                : t.controls.disabled}
            </div>
          </div>

          {openMenu === 'bt' && (
            <div className="absolute top-full left-0 mt-1.5 w-68 rounded-[18px] bg-[#161922] border border-[rgba(200,220,255,0.12)] p-2 z-30 shadow-2xl">
              <div className="flex items-center justify-between px-2 py-1 mb-1 text-[11px] text-[#858EA3]">
                <span>Устройства Bluetooth</span>
                <button
                  type="button"
                  onClick={() => onRefreshControls(true)}
                  aria-label="Обновить Bluetooth устройства"
                  className="p-1 rounded-lg hover:bg-white/5 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>
              {controls.bluetoothDevices.length === 0 ? (
                <div className="px-3 py-2 text-[11.5px] text-[#858EA3]">
                  {controls.bluetoothEnabled ? 'Сопряжённые устройства не найдены' : 'Bluetooth выключен'}
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto island-scroll space-y-0.5">
                  {controls.bluetoothDevices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => onConnectBluetoothDevice(dev)}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#1F2430] flex items-center justify-between text-[12px] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        {dev.kind === 'headphones' && <Headphones className="w-3.5 h-3.5 text-[#858EA3]" />}
                        {dev.kind === 'mouse' && <Mouse className="w-3.5 h-3.5 text-[#858EA3]" />}
                        {dev.kind === 'keyboard' && <Keyboard className="w-3.5 h-3.5 text-[#858EA3]" />}
                        {dev.kind === 'speaker' && <Speaker className="w-3.5 h-3.5 text-[#858EA3]" />}
                        <span className="truncate">{dev.name}</span>
                      </span>
                      <span className="text-[11px] tabular-nums text-[#858EA3] flex items-center gap-1.5 shrink-0">
                        {dev.batteryPct !== null && `${dev.batteryPct}%`}
                        <span className={`w-2 h-2 rounded-full ${dev.connected ? 'bg-[#6E87FF]' : 'bg-[#545C70]'}`} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenBluetoothSettings();
                    setOpenMenu(null);
                  }}
                  className="mt-1.5 w-full px-3 py-1.5 rounded-xl bg-[#1C202B] hover:bg-[#252A38] text-[11.5px] text-[#9CA6BD] hover:text-[#F2F5FB] flex items-center justify-between cursor-pointer"
                >
                  <span>Параметры Bluetooth Windows</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dark Theme */}
        <button
          type="button"
          onClick={onToggleDarkTheme}
          className={`${subCardCls} rounded-[20px] p-3.5 text-left flex flex-col justify-between min-h-[112px] cursor-pointer`}
        >
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              controls.windowsDarkTheme ? 'bg-[#7C96FF] text-[#08090C]' : 'bg-[#1F2430] text-[#858EA3]'
            }`}
          >
            <Contrast className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="text-[13.5px] font-semibold leading-tight">{t.controls.darkTheme}</div>
            <div className="text-[11.5px] text-[#858EA3] mt-0.5">
              {controls.windowsDarkTheme ? 'Включена' : 'Выключена'}
            </div>
          </div>
        </button>

        {/* Battery */}
        <div className={`${cardCls} rounded-[20px] p-3.5 flex flex-col justify-between min-h-[112px]`}>
          <div className="flex items-center gap-2">
            <BatteryCharging className="w-5 h-5 text-[#F2F5FB]" />
            <span className="text-[14px] font-semibold tabular-nums">{metrics.batteryPct}%</span>
          </div>
          <div>
            <div className="text-[13.5px] font-semibold leading-tight">{t.controls.battery}</div>
            <div className="text-[11.5px] text-[#858EA3] mt-0.5">
              {metrics.batteryStatus === 'charging'
                ? t.controls.charging
                : metrics.batteryStatus === 'ac'
                  ? t.controls.pluggedIn
                  : t.controls.onBattery}
            </div>
          </div>
        </div>
      </div>

      {/* Middle row: System Metrics + Monitor Brightness */}
      <div className="grid grid-cols-[1.25fr_1fr] gap-3">
        {/* Metrics */}
        <div className={`${cardCls} rounded-[18px] px-4 py-3 grid grid-cols-4 gap-3 items-center`}>
          {[
            { label: t.controls.cpu, pct: metrics.cpuPct },
            { label: t.controls.ram, pct: metrics.ramPct },
            { label: t.controls.gpu, pct: metrics.gpuPct },
          ].map((m) => (
            <div key={m.label}>
              <div className="text-[14px] font-semibold tabular-nums">{m.pct} %</div>
              <div className="h-1.5 w-full rounded-full bg-[#232836] my-1.5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#7C96FF] transition-all duration-300"
                  style={{ width: `${m.pct}%` }}
                />
              </div>
              <div className="text-[11px] text-[#858EA3]">{m.label}</div>
            </div>
          ))}
          <div>
            <div className="flex items-center gap-1 text-[12px] font-semibold tabular-nums">
              <ArrowDown className="w-3 h-3 text-[#858EA3]" />
              {metrics.netDownMbps.toFixed(1)} МБ/с
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[#858EA3] tabular-nums mt-0.5">
              <ArrowUp className="w-3 h-3" />
              {Math.round(metrics.netUpKbps)} КБ/с
            </div>
            <div className="text-[11px] text-[#858EA3] mt-1">{t.controls.network}</div>
          </div>
        </div>

        {/* Monitor Brightness */}
        <div className={`${cardCls} rounded-[18px] px-4 py-3 flex items-center gap-3`}>
          <Sun className="w-4.5 h-4.5 text-[#858EA3] shrink-0" />
          {visibleMonitors.length === 0 ? (
            <div className="text-[12px] text-[#858EA3]">Мониторы не обнаружены</div>
          ) : (
            <div className={`flex-1 grid ${visibleMonitors.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-3 min-w-0`}>
              {visibleMonitors.map((mon) => {
                const displayVal = brightnessDraft[mon.id] ?? mon.brightness;
                return (
                  <div key={mon.id} className="min-w-0">
                    <div className="flex items-center justify-between text-[11.5px] mb-1.5 gap-1">
                      <span className="truncate text-[#858EA3]">{mon.name}</span>
                      <span className="tabular-nums text-[#858EA3] shrink-0">{displayVal} %</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={displayVal}
                      aria-label={`Яркость ${mon.name}`}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setBrightnessDraft((prev) => ({ ...prev, [mon.id]: val }));
                        commitBrightness(mon.id, val, false);
                      }}
                      onPointerUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        commitBrightness(mon.id, val, true);
                      }}
                      className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                      style={{
                        background: `linear-gradient(to right, #F5A623 ${displayVal}%, rgba(133,142,163,0.25) ${displayVal}%)`,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Autostart quick toggle + Task Manager + Wallpapers */}
      <div className="grid grid-cols-[1.55fr_1fr_0.85fr] gap-2.5">
        <div className={`${cardCls} rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                autoStart ? 'bg-[#7C96FF] text-[#08090C]' : 'bg-[#1F2430] text-[#858EA3]'
              }`}
            >
              <Rocket className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold leading-tight truncate">{t.settings.autoStart}</div>
              <div className="text-[11px] text-[#858EA3] truncate">
                {autoStart ? t.settings.autostartStatusOn : t.settings.autostartStatusOff}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAutostartTab}
              className="px-2 py-1 rounded-lg bg-[#1C202B] hover:bg-[#252A38] text-[11px] text-[#9CA6BD] hover:text-[#F2F5FB] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{t.settings.autostartOpenTab}</span>
              <ChevronRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={autoStart}
              aria-label={t.settings.autoStart}
              onClick={() => onToggleAutoStart(!autoStart)}
              className={`w-10 h-5.5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                autoStart ? 'bg-[#7C96FF]' : 'bg-[#252A38]'
              }`}
            >
              <span
                className={`block w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                  autoStart ? 'translate-x-4.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenTaskManager}
          className={`${subCardCls} rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors min-w-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#1F2430] text-[#7C96FF] flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold leading-tight truncate">Диспетчер задач</div>
              <div className="text-[11px] text-[#858EA3] truncate">Процессы и ресурсы</div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#858EA3] shrink-0" />
        </button>

        <button
          type="button"
          onClick={onOpenWallpapers}
          className={`${subCardCls} rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors min-w-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#1F2430] text-[#7C96FF] flex items-center justify-center shrink-0">
              <Wallpaper className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold leading-tight truncate">{t.controls.wallpapers}</div>
              <div className="text-[11px] text-[#858EA3] truncate">{t.controls.wallpapersDesc}</div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#858EA3] shrink-0" />
        </button>
      </div>

      {/* Bottom 4 Power Buttons */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { id: 'lock' as const, icon: Lock, label: t.controls.lock },
          { id: 'sleep' as const, icon: Moon, label: t.controls.sleep },
          { id: 'restart' as const, icon: RotateCcw, label: t.controls.restart },
          { id: 'shutdown' as const, icon: Power, label: t.controls.shutdown },
        ].map((btn) => {
          const Icon = btn.icon;
          const armed = confirmPower === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => handlePowerClick(btn.id, btn.label)}
              className={`${subCardCls} rounded-[18px] py-3.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-all ${
                armed ? 'ring-1 ring-[#EF4444] bg-[#EF4444]/15' : ''
              }`}
            >
              <Icon className={`w-4.5 h-4.5 ${armed ? 'text-[#EF4444]' : 'text-[#858EA3]'}`} />
              <span className="text-[12.5px] font-medium">
                {armed ? 'Подтвердить?' : btn.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
