import React, { useEffect, useState } from 'react';
import {
  Smile,
  Snowflake,
  SlidersHorizontal,
  Keyboard,
  Bot,
  Mic,
  CloudSun,
  Volume2,
  Zap,
  ClipboardList,
  LayoutGrid,
  RefreshCw,
  Power,
  X,
  Check,
  ArrowUp,
  ArrowDown,
  Loader2,
  ExternalLink,
  Rocket,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  AiProviderId,
  AudioState,
  CharacterReaction,
  DockThemeId,
  IslandSettings,
  IslandTabId,
  LivePillStateId,
  SettingsSectionId,
  WeatherCity,
} from '../types/island';
import type { Translations } from '../i18n/translations';
import { CHARACTER_CATALOG, CharacterRenderer } from './CharacterRenderer';
import { LiquidEdgeCanvas } from './LiquidEdgeCanvas';
import { bridge, isTauriRuntime } from '../lib/bridge';
import { normalizeDockTheme } from '../lib/pureLogic';

interface SettingsModalProps {
  initialSection?: SettingsSectionId;
  embeddedWindow?: boolean;
  isLightTheme?: boolean;
  settings: IslandSettings;
  audio: AudioState;
  cities: WeatherCity[];
  t: Translations;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onUpdateAudio: (patch: Partial<AudioState>) => void;
  onRemoveCity: (id: string) => void;
  onClose: () => void;
  onExitApp: () => void;
  onNotify: (msg: string) => void;
}

const SECTION_ITEMS: { id: SettingsSectionId; icon: React.ComponentType<{ className?: string }>; dot?: boolean }[] = [
  { id: 'character', icon: Smile },
  { id: 'holidays', icon: Snowflake, dot: true },
  { id: 'general', icon: SlidersHorizontal, dot: true },
  { id: 'autostart', icon: Rocket, dot: true },
  { id: 'hotkeys', icon: Keyboard, dot: true },
  { id: 'ai', icon: Bot, dot: true },
  { id: 'voice', icon: Mic },
  { id: 'weather', icon: CloudSun },
  { id: 'sound', icon: Volume2 },
  { id: 'live_events', icon: Zap, dot: true },
  { id: 'clipboard', icon: ClipboardList, dot: true },
  { id: 'modules', icon: LayoutGrid, dot: true },
  { id: 'updates', icon: RefreshCw },
];

const AI_PRESETS: { id: AiProviderId; label: string; baseUrl: string; defaultModel: string; badge?: string; keyUrl?: string }[] = [
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile', badge: 'бесплатно', keyUrl: 'https://console.groq.com/keys' },
  { id: 'gemini', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-2.5-flash', badge: 'бесплатно', keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'meta-llama/llama-3.3-70b-instruct:free', badge: 'бесплатно', keyUrl: 'https://openrouter.ai/keys' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  { id: 'ollama', label: 'Ollama (Local)', baseUrl: 'http://127.0.0.1:11434/v1', defaultModel: 'qwen2.5:7b' },
  { id: 'custom', label: 'Custom OpenAI API', baseUrl: '', defaultModel: '' },
];

const REACTIONS: { id: CharacterReaction; label: string }[] = [
  { id: 'idle', label: 'Покой' },
  { id: 'music', label: 'Музыка' },
  { id: 'thinking', label: 'ИИ думает' },
  { id: 'done', label: 'Готово' },
  { id: 'attention', label: 'Внимание' },
  { id: 'file', label: 'Файл' },
  { id: 'sleep', label: 'Сон' },
];

const LIVE_EVENT_LABELS: { id: LivePillStateId; label: string; desc: string }[] = [
  { id: 'liquid_default', label: 'Жидкий остров (часы + погода)', desc: 'Базовое состояние свёрнутой пилюли' },
  { id: 'clock_battery', label: 'Часы и заряд батареи', desc: 'Показывать процент заряда рядом со временем' },
  { id: 'music', label: 'Музыка и эквалайзер', desc: 'Мини-обложка, эквалайзер и волна в цвет трека' },
  { id: 'system_load', label: 'Нагрузка ПК и заряд наушников', desc: 'CPU, RAM, GPU, сеть и заряд Bluetooth-гарнитуры' },
  { id: 'timer', label: 'Активный таймер с подписью', desc: 'Оранжевое кольцо прогресса в пилюле' },
  { id: 'privacy_mic_cam', label: 'Занятость микрофона и камеры', desc: 'Зелёный и оранжевый индикаторы доступа' },
  { id: 'voice_to_text', label: 'Голос в текст', desc: 'Живая амплитудная волна при диктовке' },
  { id: 'screen_record', label: 'Запись экрана', desc: 'Красный индикатор записи и таймер MP4' },
  { id: 'download', label: 'Загрузка файлов', desc: 'Мониторинг папки Downloads и скорость МБ/с' },
  { id: 'shelf_files', label: 'Файлы на полке', desc: 'Индикатор количества файлов на Полке' },
  { id: 'character', label: 'Персонаж в пилюле', desc: 'Отображение выбранного компаньона' },
  { id: 'holiday', label: 'Праздничный декор', desc: 'Новогодний снег и светящаяся гирлянда' },
];

function Toggle({
  checked,
  onChange,
  label,
  isLightTheme = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  isLightTheme?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
        checked ? 'bg-[#6E87FF]' : isLightTheme ? 'bg-slate-300' : 'bg-[#252A38]'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialSection = 'general',
  embeddedWindow = false,
  isLightTheme = false,
  settings,
  audio,
  cities,
  t,
  onUpdateSettings,
  onUpdateAudio,
  onRemoveCity,
  onClose,
  onExitApp,
  onNotify,
}) => {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);

  const th = {
    windowShell: isLightTheme
      ? 'bg-[#F5F7FC] border-slate-900/12 text-[#0D111A]'
      : 'bg-[#0E1016] border-[rgba(200,220,255,0.12)] text-[#F2F5FB]',
    modalShell: isLightTheme
      ? 'bg-[#F5F7FC] border-slate-900/12 text-[#0D111A]'
      : 'bg-[#0E1016] border-[rgba(200,220,255,0.1)] text-[#F2F5FB]',
    sidebar: isLightTheme ? 'bg-[#ECEFF7] border-slate-900/8' : 'bg-[#0B0D12] border-white/6',
    logoTile: isLightTheme ? 'bg-white border-slate-900/10 shadow-xs' : 'bg-[#161922] border-white/8',
    logoPill: isLightTheme ? 'bg-[#0D111A] border-slate-900/20' : 'bg-[#08090C] border-white/25',
    navActive: isLightTheme
      ? 'bg-white text-[#0D111A] font-medium shadow-xs'
      : 'bg-[#1D212D] text-[#F2F5FB] font-medium',
    navIdle: isLightTheme
      ? 'text-slate-600 hover:text-[#0D111A] hover:bg-white/65'
      : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-[#141720]',
    border: isLightTheme ? 'border-slate-900/8' : 'border-white/6',
    divide: isLightTheme ? 'divide-slate-900/8' : 'divide-white/6',
    muted: isLightTheme ? 'text-slate-500' : 'text-[#858EA3]',
    subtle: isLightTheme ? 'text-slate-400' : 'text-[#545C70]',
    closeBtn: isLightTheme
      ? 'bg-slate-200/80 hover:bg-slate-300/80 text-slate-600 hover:text-[#0D111A]'
      : 'bg-[#161922] hover:bg-[#1F2430] text-[#858EA3] hover:text-[#F2F5FB]',
    previewBox: isLightTheme ? 'bg-white border-slate-900/8 shadow-xs' : 'bg-[#161922] border-white/6',
    previewPill: isLightTheme
      ? 'bg-white/95 border-slate-900/12 text-[#0D111A] shadow-md'
      : 'bg-[#08090C] border-white/10 text-[#F2F5FB] shadow-lg',
    card: isLightTheme ? 'bg-white border-slate-900/8 shadow-xs' : 'bg-[#141720] border-white/6',
    cardAlt: isLightTheme ? 'bg-slate-50 border-slate-900/8' : 'bg-[#12151C] border-white/6',
    segWrap: isLightTheme ? 'bg-slate-200/75' : 'bg-[#0B0D12]',
    segActive: isLightTheme ? 'bg-white text-[#0D111A] shadow-xs font-medium' : 'bg-[#232836] text-[#F2F5FB]',
    segIdle: isLightTheme ? 'text-slate-600 hover:text-[#0D111A]' : 'text-[#858EA3]',
    input: isLightTheme
      ? 'bg-slate-100/90 border-slate-900/12 text-[#0D111A] placeholder:text-slate-400'
      : 'bg-[#0B0D12] border-white/10 text-[#F2F5FB]',
    btnSecondary: isLightTheme
      ? 'bg-slate-200/85 hover:bg-slate-300/85 text-[#0D111A]'
      : 'bg-[#232836] hover:bg-[#2F364A] text-[#F2F5FB]',
    chipIdle: isLightTheme
      ? 'bg-slate-100 border-slate-900/10 text-slate-700 hover:bg-slate-200/75'
      : 'bg-[#181C26] border-white/8 text-[#CBD5E1]',
    chipActive: isLightTheme
      ? 'bg-[#EEF2FF] border-[#4F6EF7] text-[#1E293B]'
      : 'bg-[#1D2234] border-[#7C96FF] text-[#F2F5FB]',
    pillTag: isLightTheme
      ? 'bg-slate-100 border border-slate-900/10 text-slate-700'
      : 'bg-[#0B0D12] border border-white/6 text-[#9CA6BD]',
  };

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ section?: SettingsSectionId }>('island://settings-section', (ev) => {
          if (ev.payload?.section) {
            setSection(ev.payload.section);
          }
        })
      )
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  const [previewReaction, setPreviewReaction] = useState<CharacterReaction>('idle');
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [sttKeyInput, setSttKeyInput] = useState('');
  const [testingAi, setTestingAi] = useState(false);
  const [modelsList, setModelsList] = useState<string[]>([]);
  const [recordingHotkeyId, setRecordingHotkeyId] = useState<string | null>(null);
  const [ignoredAppInput, setIgnoredAppInput] = useState('');
  const [updateResult, setUpdateResult] = useState<{ latestTag?: string; htmlUrl?: string; body?: string; error?: string } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [hotkeyStatuses, setHotkeyStatuses] = useState<Array<{ id: string; keys: string; ok: boolean; error?: string }>>([]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    bridge.getHotkeyStatuses().then(setHotkeyStatuses).catch(() => {});
    let unlisten: (() => void) | null = null;
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<Array<{ id: string; keys: string; ok: boolean; error?: string }>>('island://hotkey-status', (ev) => {
          if (Array.isArray(ev.payload)) setHotkeyStatuses(ev.payload);
        })
      )
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  const handleTestAi = async () => {
    setTestingAi(true);
    const res = await bridge.testAiConnection(settings.ai.provider, settings.ai.baseUrl);
    setTestingAi(false);
    if (res.ok && res.models) {
      setModelsList(res.models);
      onNotify(`Подключение успешно: ${res.models.length} моделей`);
    } else {
      onNotify(res.error || 'Не удалось проверить ключ');
    }
  };

  return (
    <div
      data-testid="settings-window"
      className={
        embeddedWindow
          ? 'w-screen h-screen bg-transparent p-2 flex items-center justify-center'
          : 'fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4'
      }
      onClick={embeddedWindow ? undefined : onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          embeddedWindow
            ? `w-full h-full rounded-[22px] border shadow-2xl grid grid-cols-[235px_1fr] overflow-hidden ${th.windowShell}`
            : `w-full max-w-[920px] h-[640px] rounded-[24px] border shadow-2xl grid grid-cols-[235px_1fr] overflow-hidden ${th.modalShell}`
        }
      >
        {/* Left Sidebar */}
        <aside className={`border-r p-4 flex flex-col justify-between min-h-0 ${th.sidebar}`}>
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center gap-3 px-2 pb-3 shrink-0">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${th.logoTile}`}>
                <div className={`w-6 h-3 rounded-full border ${th.logoPill}`} />
              </div>
              <div>
                <div className="text-[14.5px] font-semibold leading-tight">Island</div>
                <div className={`text-[11px] ${th.muted}`}>{t.settings.version}</div>
              </div>
            </div>

            <nav className="flex-1 min-h-0 overflow-y-auto island-scroll space-y-0.5 pr-0.5">
              {SECTION_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`w-full px-3 py-1.5 rounded-[12px] text-[13px] flex items-center justify-between cursor-pointer transition-colors ${
                      active ? th.navActive : th.navIdle
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t.settings.sections[item.id]}</span>
                    </span>
                    {item.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#6E87FF]" />}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className={`pt-3 border-t space-y-2 px-2 shrink-0 ${th.border}`}>
            <div className={`text-[11px] ${th.subtle}`}>{t.settings.autoSaved}</div>
            <button
              type="button"
              onClick={onExitApp}
              className="w-full py-1.5 text-left text-[12.5px] text-[#F87171] hover:text-[#EF4444] inline-flex items-center gap-2 cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              {t.settings.exitIsland}
            </button>
          </div>
        </aside>

        {/* Right Content Area */}
        <main className="flex flex-col min-h-0">
          <div data-tauri-drag-region={embeddedWindow ? '' : undefined} className="flex items-center justify-between px-6 pt-5 pb-3">
            <h2 className="text-[20px] font-semibold tracking-tight">{t.settings.sections[section]}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть настройки"
              className={`p-2 rounded-full cursor-pointer transition-colors ${th.closeBtn}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto island-scroll px-6 pb-6 space-y-4">
            {/* Live Collapsed Pill Preview */}
            <div className={`rounded-[20px] border p-4 flex flex-col items-center justify-between min-h-[126px] ${th.previewBox}`}>
              <div className="flex flex-col items-center">
                <div className={`border rounded-full px-4 h-[34px] inline-flex items-center gap-3 ${th.previewPill}`}>
                  {settings.character !== 'liquid' && settings.character !== 'none' && (
                    <CharacterRenderer
                      character={settings.character}
                      reaction={previewReaction}
                      scale={settings.characterScale}
                    />
                  )}
                  <span className="text-[12.5px] font-semibold tabular-nums">15:45</span>
                  <span className={`text-[11.5px] tabular-nums ${th.muted}`}>76%</span>
                  <span className="text-[12px] tabular-nums">18°</span>
                </div>
                <LiquidEdgeCanvas
                  width={220}
                  height={22}
                  accentColor={settings.accentColor}
                  isPlaying={previewReaction === 'music'}
                  isRainy={false}
                  isExpanded={false}
                  reaction={previewReaction}
                  enabled={settings.character === 'liquid' || settings.keepLiquidEdgeWithCharacter}
                  holidayGarland={settings.holidayMode !== 'off' && settings.holidayGarland}
                  holidaySnow={settings.holidayMode !== 'off'}
                  hoverPoint={{ x: 110, y: 0, active: false }}
                />
              </div>
              <div className={`w-full text-left text-[11.5px] ${th.muted}`}>{t.settings.collapsedPreview}</div>
            </div>

            {/* 1. CHARACTER */}
            {section === 'character' && (
              <div className="space-y-4">
                <div className={`rounded-[18px] border p-3.5 space-y-2.5 ${th.card}`}>
                  <div className={`text-[12px] ${th.muted}`}>Посмотреть реакцию:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {REACTIONS.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setPreviewReaction(r.id)}
                        className={`px-3 py-1 rounded-full text-[12px] cursor-pointer ${
                          previewReaction === r.id
                            ? isLightTheme
                              ? 'bg-[#EEF2FF] text-[#1E293B] border border-[#6E87FF]/40'
                              : 'bg-[#282E3E] text-[#F2F5FB]'
                            : isLightTheme
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-[#1A1E28] text-[#858EA3]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <div className={`flex items-center justify-between pt-2 border-t ${th.border}`}>
                    <span className="text-[12.5px]">Оставлять жидкий край под персонажем</span>
                    <Toggle
                      isLightTheme={isLightTheme}
                      checked={settings.keepLiquidEdgeWithCharacter}
                      onChange={(v) => onUpdateSettings({ keepLiquidEdgeWithCharacter: v })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {CHARACTER_CATALOG.map((ch) => {
                    const selected = settings.character === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => onUpdateSettings({ character: ch.id })}
                        className={`rounded-[16px] p-3 text-left transition-all cursor-pointer border ${
                          selected
                            ? isLightTheme
                              ? 'bg-[#EEF2FF] border-[#4F6EF7]'
                              : 'bg-[#181D2B] border-[#6E87FF]'
                            : isLightTheme
                              ? 'bg-white border-slate-900/8 hover:bg-slate-50 shadow-xs'
                              : 'bg-[#12151C] border-white/6 hover:bg-[#191D27]'
                        }`}
                      >
                        <div className={`h-12 rounded-xl flex items-center justify-center mb-2.5 ${isLightTheme ? 'bg-slate-900/90' : 'bg-[#08090C]'}`}>
                          {ch.id === 'liquid' ? (
                            <div className="w-16 h-3 rounded-full bg-[#1C202B] border-b border-[#6E87FF]/40" />
                          ) : ch.id === 'none' ? (
                            <div className="w-16 h-3 rounded-full bg-[#1C202B]" />
                          ) : (
                            <CharacterRenderer character={ch.id} reaction={previewReaction} />
                          )}
                        </div>
                        <div className="text-[13px] font-semibold leading-tight">{ch.nameRu}</div>
                        <div className={`text-[11px] line-clamp-2 mt-0.5 ${th.muted}`}>{ch.descRu}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2. HOLIDAYS */}
            {section === 'holidays' && (
              <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium">Праздничный режим</div>
                    <div className={`text-[12px] ${th.muted}`}>Снег и новогодний декор на острове</div>
                  </div>
                  <div className={`inline-flex p-1 rounded-xl ${th.segWrap}`}>
                    {(['off', 'winter', 'always'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSettings({ holidayMode: m })}
                        className={`px-3 py-1 rounded-lg text-[12px] cursor-pointer ${
                          settings.holidayMode === m ? th.segActive : th.segIdle
                        }`}
                      >
                        {m === 'off' ? 'Выкл' : m === 'winter' ? 'Зимой' : 'Всегда'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-[13.5px] font-medium">RGB-гирлянда по контуру</div>
                    <div className={`text-[12px] ${th.muted}`}>Светящиеся огни по краю пилюли</div>
                  </div>
                  <Toggle isLightTheme={isLightTheme} checked={settings.holidayGarland} onChange={(v) => onUpdateSettings({ holidayGarland: v })} />
                </div>
                <div className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-[13.5px] font-medium">Снег по всему экрану</div>
                    <div className={`text-[12px] ${th.muted}`}>Лёгкие снежинки поверх рабочего стола</div>
                  </div>
                  <Toggle isLightTheme={isLightTheme} checked={settings.holidaySnowOnScreen} onChange={(v) => onUpdateSettings({ holidaySnowOnScreen: v })} />
                </div>
              </div>
            )}

            {/* 3. GENERAL */}
            {section === 'general' && (
              <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium">{t.settings.language}</div>
                    <div className={`text-[12px] ${th.muted}`}>{t.settings.languageHint}</div>
                  </div>
                  <div className={`inline-flex p-1 rounded-xl ${th.segWrap}`}>
                    {([['system', t.settings.asWindows], ['ru', 'Русский'], ['en', 'English']] as const).map(([code, label]) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onUpdateSettings({ language: code })}
                        className={`px-3 py-1 rounded-lg text-[12px] cursor-pointer ${
                          settings.language === code ? th.segActive : th.segIdle
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium">{t.settings.themeLabel}</div>
                  </div>
                  <div className={`inline-flex p-1 rounded-xl ${th.segWrap}`}>
                    {([['system', t.settings.themeSystem], ['dark', t.settings.themeDark], ['light', t.settings.themeLight]] as const).map(([code, label]) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: code })}
                        className={`px-3 py-1 rounded-lg text-[12px] cursor-pointer ${
                          settings.theme === code ? th.segActive : th.segIdle
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium">{t.dock.themeLabel}</div>
                    <div className={`text-[12px] ${th.muted}`}>LumaBar glass style</div>
                  </div>
                  <div className={`inline-flex p-1 rounded-xl ${th.segWrap}`}>
                    {(['midnight', 'liquid', 'white'] as DockThemeId[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onUpdateSettings({ dockTheme: code })}
                        className={`px-3 py-1 rounded-lg text-[12px] cursor-pointer ${
                          normalizeDockTheme(settings.dockTheme) === code ? th.segActive : th.segIdle
                        }`}
                      >
                        {t.dock.themes[code]}
                      </button>
                    ))}
                  </div>
                </div>

                {[
                  { key: 'autoStart' as const, title: t.settings.autoStart, desc: t.settings.autoStartDesc },
                  { key: 'hideInFullscreen' as const, title: t.settings.hideFullscreen, desc: t.settings.hideFullscreenDesc },
                  { key: 'peekOverFullscreen' as const, title: t.settings.peekFullscreen, desc: t.settings.peekFullscreenDesc },
                  { key: 'showInCaptures' as const, title: t.settings.showCaptures, desc: t.settings.showCapturesDesc },
                  { key: 'gpuAcceleration' as const, title: t.settings.gpuAccel, desc: t.settings.gpuAccelDesc },
                  { key: 'autoHide' as const, title: t.settings.autoHide, desc: t.settings.autoHideDesc },
                  { key: 'throughMode' as const, title: t.settings.throughMode, desc: t.settings.throughModeDesc },
                  { key: 'notchMode' as const, title: t.settings.notchMode, desc: t.settings.notchModeDesc },
                  { key: 'showSeconds' as const, title: t.settings.showSeconds, desc: t.settings.showSecondsDesc },
                ].map((row) => (
                  <div key={row.key} className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium">{row.title}</div>
                      <div className={`text-[12px] ${th.muted}`}>{row.desc}</div>
                    </div>
                    <Toggle isLightTheme={isLightTheme} checked={settings[row.key]} onChange={(v) => onUpdateSettings({ [row.key]: v })} label={row.title} />
                  </div>
                ))}

                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium">{t.settings.scale}</div>
                    <div className={`text-[12px] tabular-nums ${th.muted}`}>{settings.scalePct}%</div>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={150}
                    step={5}
                    value={settings.scalePct}
                    onChange={(e) => onUpdateSettings({ scalePct: Number(e.target.value) })}
                    className="w-40 accent-[#7C96FF] cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* 3.5 AUTOSTART / SYSTEM STARTUP */}
            {section === 'autostart' && (
              <div className="space-y-4">
                <div className={`rounded-[18px] border p-4 flex items-center justify-between gap-4 ${th.card}`}>
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        settings.autoStart
                          ? 'bg-[#6E87FF]/20 text-[#6E87FF]'
                          : isLightTheme
                            ? 'bg-slate-100 text-slate-500'
                            : 'bg-[#1C202B] text-[#858EA3]'
                      }`}
                    >
                      <Rocket className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-semibold">{t.settings.autostartCardTitle}</span>
                        <span
                          data-testid="autostart-status-badge"
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            settings.autoStart
                              ? 'bg-[#22C55E]/15 text-[#16A34A]'
                              : isLightTheme
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-[#252A38] text-[#858EA3]'
                          }`}
                        >
                          {settings.autoStart ? t.settings.autostartStatusOn : t.settings.autostartStatusOff}
                        </span>
                      </div>
                      <div className={`text-[12px] mt-1 ${th.muted}`}>{t.settings.autostartCardDesc}</div>
                      <div className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono ${th.pillTag}`}>
                        HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Island
                      </div>
                    </div>
                  </div>
                  <Toggle
                    isLightTheme={isLightTheme}
                    checked={settings.autoStart}
                    onChange={(v) => onUpdateSettings({ autoStart: v })}
                    label={t.settings.autostartCardTitle}
                  />
                </div>

                <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                  <div className={`px-4 py-3 text-[12.5px] font-medium ${th.muted}`}>
                    {t.settings.autostartBehaviorTitle}
                  </div>
                  {[
                    { key: 'hideInFullscreen' as const, title: t.settings.hideFullscreen, desc: t.settings.hideFullscreenDesc },
                    { key: 'autoHide' as const, title: t.settings.autoHide, desc: t.settings.autoHideDesc },
                    { key: 'throughMode' as const, title: t.settings.throughMode, desc: t.settings.throughModeDesc },
                    { key: 'notchMode' as const, title: t.settings.notchMode, desc: t.settings.notchModeDesc },
                    { key: 'showInCaptures' as const, title: t.settings.showCaptures, desc: t.settings.showCapturesDesc },
                  ].map((row) => (
                    <div key={row.key} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13.5px] font-medium">{row.title}</div>
                        <div className={`text-[12px] ${th.muted}`}>{row.desc}</div>
                      </div>
                      <Toggle isLightTheme={isLightTheme} checked={settings[row.key]} onChange={(v) => onUpdateSettings({ [row.key]: v })} label={row.title} />
                    </div>
                  ))}
                </div>

                <div className={`rounded-[16px] border p-3.5 flex items-start gap-2.5 text-[12px] ${th.cardAlt} ${th.muted}`}>
                  <ShieldCheck className="w-4 h-4 text-[#6E87FF] shrink-0 mt-0.5" />
                  <span>{t.settings.autostartSilentNote}</span>
                </div>
              </div>
            )}

            {/* 4. HOTKEYS */}
            {section === 'hotkeys' && (
              <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                {settings.hotkeys.map((hk) => {
                  const isRec = recordingHotkeyId === hk.id;
                  const status = hotkeyStatuses.find((s) => s.id === hk.id);
                  const failed = status && !status.ok;
                  return (
                    <div key={hk.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[13px]">{hk.action}</span>
                        {failed && (
                          <span
                            title={status.error || 'Комбинация занята другим приложением Windows'}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5A623]/15 text-[#F5A623] text-[11px]"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            Занято
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onKeyDown={(e) => {
                          if (!isRec) return;
                          e.preventDefault();
                          const parts: string[] = [];
                          if (e.ctrlKey) parts.push('Ctrl');
                          if (e.altKey) parts.push('Alt');
                          if (e.shiftKey) parts.push('Shift');
                          const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
                          if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
                            parts.push(key);
                            onUpdateSettings({
                              hotkeys: settings.hotkeys.map((x) =>
                                x.id === hk.id ? { ...x, keys: parts.join('+') } : x
                              ),
                            });
                            setRecordingHotkeyId(null);
                          }
                        }}
                        onClick={() => setRecordingHotkeyId(isRec ? null : hk.id)}
                        className={`px-3 py-1.5 rounded-xl font-mono text-[12px] cursor-pointer border shrink-0 ${
                          isRec
                            ? 'bg-[#6E87FF]/20 border-[#6E87FF]'
                            : failed
                              ? `${th.input} border-[#F5A623]/50 text-[#F5A623]`
                              : th.input
                        }`}
                      >
                        {isRec ? 'Нажмите сочетание...' : hk.keys}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 5. AI */}
            {section === 'ai' && (
              <div className="space-y-4">
                <div className={`rounded-[18px] border p-4 space-y-3 ${th.card}`}>
                  <div className="text-[13.5px] font-medium">Провайдер ИИ</div>
                  <div className="flex flex-wrap gap-2">
                    {AI_PRESETS.map((p) => {
                      const active = settings.ai.provider === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ai: {
                                ...settings.ai,
                                provider: p.id,
                                baseUrl: p.baseUrl || settings.ai.baseUrl,
                                model: p.defaultModel || settings.ai.model,
                              },
                            })
                          }
                          className={`px-3 py-1.5 rounded-xl text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer border ${
                            active ? th.chipActive : th.chipIdle
                          }`}
                        >
                          <span>{p.label}</span>
                          {p.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-[#22C55E]/20 text-[#16A34A] text-[10px]">
                              {p.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 space-y-2">
                    <div className="text-[12.5px] font-medium">Ключ API</div>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={aiKeyInput}
                        onChange={(e) => setAiKeyInput(e.target.value)}
                        placeholder={settings.ai.hasKey ? '•••••••• (ключ сохранён)' : 'Вставьте API-ключ...'}
                        className={`flex-1 px-3 py-2 rounded-xl border text-[12.5px] ${th.input}`}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!aiKeyInput.trim()) return;
                          await bridge.saveAiKey('ai', aiKeyInput.trim());
                          onUpdateSettings({ ai: { ...settings.ai, hasKey: true } });
                          setAiKeyInput('');
                          onNotify('Ключ ИИ сохранён');
                        }}
                        className={`px-3.5 py-2 rounded-xl text-[12.5px] cursor-pointer ${th.btnSecondary}`}
                      >
                        Сохранить
                      </button>
                      {settings.ai.hasKey && (
                        <button
                          type="button"
                          onClick={async () => {
                            await bridge.deleteAiKey('ai');
                            onUpdateSettings({ ai: { ...settings.ai, hasKey: false } });
                          }}
                          className="px-2.5 py-2 text-[12.5px] text-[#EF4444] cursor-pointer"
                        >
                          Удалить
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[1.4fr_1fr] gap-2 pt-2">
                    <input
                      value={settings.ai.baseUrl}
                      onChange={(e) => onUpdateSettings({ ai: { ...settings.ai, baseUrl: e.target.value } })}
                      placeholder="Base URL"
                      className={`px-3 py-2 rounded-xl border text-[12px] font-mono ${th.input}`}
                    />
                    <input
                      value={settings.ai.model}
                      onChange={(e) => onUpdateSettings({ ai: { ...settings.ai, model: e.target.value } })}
                      placeholder="Model ID"
                      className={`px-3 py-2 rounded-xl border text-[12px] font-mono ${th.input}`}
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleTestAi}
                      disabled={testingAi}
                      className="px-3.5 py-1.5 rounded-xl bg-[#6E87FF] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {testingAi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Проверить ключ
                    </button>
                    {modelsList.length > 0 && (
                      <select
                        value={settings.ai.model}
                        onChange={(e) => onUpdateSettings({ ai: { ...settings.ai, model: e.target.value } })}
                        className={`px-3 py-1.5 rounded-xl border text-[12px] ${th.input}`}
                      >
                        {modelsList.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 6. VOICE TO TEXT */}
            {section === 'voice' && (
              <div className={`rounded-[18px] border p-4 space-y-3.5 ${th.card}`}>
                <div className="flex flex-wrap gap-2">
                  {([
                    ['groq', 'Groq · Whisper', 'https://api.groq.com/openai/v1', 'whisper-large-v3-turbo'],
                    ['gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash'],
                    ['openai', 'OpenAI', 'https://api.openai.com/v1', 'whisper-1'],
                  ] as const).map(([id, label, url, model]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateSettings({ stt: { ...settings.stt, provider: id, baseUrl: url, model } })}
                      className={`px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer border ${
                        settings.stt.provider === id ? th.chipActive : th.chipIdle
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-[1.4fr_1fr] gap-2">
                  <input
                    value={settings.stt.baseUrl}
                    onChange={(e) => onUpdateSettings({ stt: { ...settings.stt, baseUrl: e.target.value } })}
                    className={`px-3 py-2 rounded-xl border text-[12px] font-mono ${th.input}`}
                  />
                  <input
                    value={settings.stt.model}
                    onChange={(e) => onUpdateSettings({ stt: { ...settings.stt, model: e.target.value } })}
                    className={`px-3 py-2 rounded-xl border text-[12px] font-mono ${th.input}`}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={sttKeyInput}
                    onChange={(e) => setSttKeyInput(e.target.value)}
                    placeholder="Используется ключ из раздела ИИ (или введите отдельный)"
                    className={`flex-1 px-3 py-2 rounded-xl border text-[12px] ${th.input}`}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!sttKeyInput.trim()) return;
                      await bridge.saveAiKey('stt', sttKeyInput.trim());
                      onUpdateSettings({ stt: { ...settings.stt, hasKey: true, useAiKey: false } });
                      setSttKeyInput('');
                      onNotify('Ключ диктовки сохранён');
                    }}
                    className={`px-3.5 py-2 rounded-xl text-[12px] cursor-pointer ${th.btnSecondary}`}
                  >
                    Сохранить
                  </button>
                </div>

                <div className={`flex items-center justify-between pt-2 border-t ${th.border}`}>
                  <span className="text-[13px]">Язык речи</span>
                  <div className={`inline-flex p-1 rounded-xl ${th.segWrap}`}>
                    {([['auto', 'Авто'], ['ru', 'Русский'], ['en', 'English']] as const).map(([code, lbl]) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onUpdateSettings({ stt: { ...settings.stt, language: code } })}
                        className={`px-3 py-1 rounded-lg text-[12px] cursor-pointer ${
                          settings.stt.language === code ? th.segActive : th.segIdle
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`flex items-center justify-between pt-2 border-t ${th.border}`}>
                  <span className="text-[13px]">Сразу вставлять распознанный текст в активное окно</span>
                  <Toggle
                    isLightTheme={isLightTheme}
                    checked={settings.stt.autoPaste}
                    onChange={(v) => onUpdateSettings({ stt: { ...settings.stt, autoPaste: v } })}
                  />
                </div>
              </div>
            )}

            {/* 7. WEATHER */}
            {section === 'weather' && (
              <div className={`rounded-[18px] border p-4 space-y-3 ${th.card}`}>
                <div className="text-[13px] font-medium">Сохранённые города (MET Norway API)</div>
                <div className="space-y-2">
                  {cities.map((c) => (
                    <div key={c.id} className={`flex items-center justify-between px-3 py-2 rounded-xl border ${th.input}`}>
                      <span className="text-[13px]">
                        {c.name}, {c.country} <span className={`text-[11px] tabular-nums ${th.subtle}`}>({c.lat.toFixed(2)}, {c.lon.toFixed(2)})</span>
                      </span>
                      {cities.length > 1 && (
                        <button type="button" onClick={() => onRemoveCity(c.id)} className={`${th.muted} hover:text-[#EF4444] cursor-pointer`}>
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 8. SOUND */}
            {section === 'sound' && (
              <div className={`rounded-[18px] border p-4 space-y-3 ${th.card}`}>
                <div>
                  <div className="text-[13px] font-medium mb-1.5">Устройство вывода</div>
                  <select
                    value={audio.activeDeviceId}
                    onChange={(e) => onUpdateAudio({ activeDeviceId: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-[13px] ${th.input}`}
                  >
                    {audio.devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="text-[13px] font-medium mb-1.5">Микрофон для записи и диктовки</div>
                  <select
                    value={audio.selectedInputId}
                    onChange={(e) => onUpdateAudio({ selectedInputId: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-[13px] ${th.input}`}
                  >
                    {audio.inputDevices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={`flex items-center justify-between pt-2 border-t ${th.border}`}>
                  <span className="text-[13px]">Показывать тексты песен (LRCLIB)</span>
                  <Toggle isLightTheme={isLightTheme} checked={settings.lyricsEnabled} onChange={(v) => onUpdateSettings({ lyricsEnabled: v })} />
                </div>
              </div>
            )}

            {/* 9. LIVE EVENTS */}
            {section === 'live_events' && (
              <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                {LIVE_EVENT_LABELS.map((ev) => (
                  <div key={ev.id} className="p-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13px] font-medium">{ev.label}</div>
                      <div className={`text-[11.5px] ${th.muted}`}>{ev.desc}</div>
                    </div>
                    <Toggle
                      isLightTheme={isLightTheme}
                      checked={settings.liveEvents[ev.id]}
                      onChange={(v) =>
                        onUpdateSettings({ liveEvents: { ...settings.liveEvents, [ev.id]: v } })
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            {/* 10. CLIPBOARD */}
            {section === 'clipboard' && (
              <div className={`rounded-[18px] border p-4 space-y-3.5 ${th.card}`}>
                <div className="flex items-center justify-between">
                  <span className="text-[13px]">Лимит истории записей</span>
                  <input
                    type="number"
                    min={20}
                    max={1000}
                    value={settings.clipboardLimit}
                    onChange={(e) => onUpdateSettings({ clipboardLimit: Number(e.target.value) })}
                    className={`w-24 px-3 py-1.5 rounded-xl border text-[13px] tabular-nums ${th.input}`}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[13px]">Срок хранения (дней)</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={settings.clipboardRetentionDays}
                    onChange={(e) => onUpdateSettings({ clipboardRetentionDays: Number(e.target.value) })}
                    className={`w-24 px-3 py-1.5 rounded-xl border text-[13px] tabular-nums ${th.input}`}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[13px]">Автовставка при клике по записи</span>
                  <Toggle
                    isLightTheme={isLightTheme}
                    checked={settings.clipboardAutoPaste}
                    onChange={(v) => onUpdateSettings({ clipboardAutoPaste: v })}
                  />
                </div>
                <div className={`pt-2 border-t space-y-2 ${th.border}`}>
                  <div className={`text-[12.5px] ${th.muted}`}>Игнорируемые программы (менеджеры паролей)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {settings.clipboardIgnoredApps.map((app) => (
                      <span key={app} className={`px-2.5 py-1 rounded-full text-[11.5px] inline-flex items-center gap-1.5 ${th.pillTag}`}>
                        {app}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              clipboardIgnoredApps: settings.clipboardIgnoredApps.filter((a) => a !== app),
                            })
                          }
                          className={`${th.muted} hover:text-[#EF4444] cursor-pointer`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!ignoredAppInput.trim()) return;
                      onUpdateSettings({
                        clipboardIgnoredApps: [...settings.clipboardIgnoredApps, ignoredAppInput.trim()],
                      });
                      setIgnoredAppInput('');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={ignoredAppInput}
                      onChange={(e) => setIgnoredAppInput(e.target.value)}
                      placeholder="Например: keepass.exe"
                      className={`flex-1 px-3 py-1.5 rounded-xl border text-[12px] ${th.input}`}
                    />
                    <button type="submit" className={`px-3 py-1.5 rounded-xl text-[12px] cursor-pointer ${th.btnSecondary}`}>
                      Добавить
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* 11. MODULES */}
            {section === 'modules' && (
              <div className={`rounded-[18px] border divide-y ${th.card} ${th.divide}`}>
                {(['home', 'clipboard', 'shelf', 'text', 'chat', 'note', 'weather', 'controls'] as IslandTabId[]).map(
                  (tabId) => {
                    const enabled = settings.enabledTabs.includes(tabId);
                    const idx = settings.enabledTabs.indexOf(tabId);
                    return (
                      <div key={tabId} className="p-3.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] font-medium">{t.tabs[tabId]}</span>
                        <div className="flex items-center gap-2">
                          {enabled && (
                            <>
                              <button
                                type="button"
                                disabled={idx <= 0}
                                onClick={() => {
                                  const next = [...settings.enabledTabs];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  onUpdateSettings({ enabledTabs: next });
                                }}
                                className={`p-1 disabled:opacity-30 cursor-pointer ${th.navIdle}`}
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx >= settings.enabledTabs.length - 1}
                                onClick={() => {
                                  const next = [...settings.enabledTabs];
                                  [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                  onUpdateSettings({ enabledTabs: next });
                                }}
                                className={`p-1 disabled:opacity-30 cursor-pointer ${th.navIdle}`}
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <Toggle
                            isLightTheme={isLightTheme}
                            checked={enabled}
                            onChange={(v) => {
                              if (tabId === 'home') return;
                              const next = v
                                ? [...settings.enabledTabs, tabId]
                                : settings.enabledTabs.filter((x) => x !== tabId);
                              onUpdateSettings({ enabledTabs: next });
                            }}
                          />
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            )}

            {/* 12. UPDATES */}
            {section === 'updates' && (
              <div className={`rounded-[18px] border p-4 space-y-3 ${th.card}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13.5px] font-semibold">Текущая версия: 1.2.14</div>
                    <div className={`text-[12px] ${th.muted}`}>Источник релизов GitHub</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setCheckingUpdate(true);
                      const res = await bridge.checkUpdates(settings.githubRepo);
                      setCheckingUpdate(false);
                      setUpdateResult(res);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#6E87FF] text-white text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {checkingUpdate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    {t.settings.checkUpdates}
                  </button>
                </div>

                <input
                  value={settings.githubRepo}
                  onChange={(e) => onUpdateSettings({ githubRepo: e.target.value })}
                  placeholder="owner/repo"
                  className={`w-full px-3 py-2 rounded-xl border text-[12.5px] font-mono ${th.input}`}
                />

                {updateResult && (
                  <div className={`p-3 rounded-xl border text-[12.5px] space-y-1.5 ${th.input}`}>
                    {updateResult.latestTag ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#16A34A] inline-flex items-center gap-1.5">
                            <Check className="w-4 h-4" />
                            Последний релиз: {updateResult.latestTag}
                          </span>
                          {updateResult.htmlUrl && (
                            <a
                              href={updateResult.htmlUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#6E87FF] inline-flex items-center gap-1 text-[12px]"
                            >
                              GitHub <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        {updateResult.body && (
                          <div className={`text-[11.5px] line-clamp-4 whitespace-pre-wrap ${th.muted}`}>
                            {updateResult.body}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-[#F87171]">{updateResult.error || 'Релизы не найдены'}</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
