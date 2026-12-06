import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock3,
  Cpu,
  LayoutGrid,
  Music2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AudioState,
  DockThemeId,
  DockWidgetCategory,
  DockWidgetId,
  MediaTrackState,
  NoteFolder,
  SystemControlsState,
  SystemMetrics,
  TimerState,
  WeatherForecast,
} from '../../types/island';
import type { Translations } from '../../i18n/translations';
import {
  DEFAULT_DOCK_WIDGETS,
  DOCK_WIDGET_CATALOG,
  normalizeDockWidgets,
  toggleDockWidget,
} from '../../lib/pureLogic';
import { DockWidgetRenderer } from './DockWidgets';

interface AllWidgetsModalProps {
  open: boolean;
  dockTheme: DockThemeId;
  activeWidgets: DockWidgetId[];
  locale: 'ru' | 'en';
  t: Translations;
  controls: SystemControlsState;
  audio: AudioState;
  notes: NoteFolder[];
  timer: TimerState;
  metrics: SystemMetrics;
  media: MediaTrackState;
  forecast: WeatherForecast | null;
  accentColor: string;
  onToggleWidget: (id: DockWidgetId) => void;
  onResetWidgets: () => void;
  onChangeDockTheme: (theme: DockThemeId) => void;
  onClose: () => void;
}

const CATEGORIES: {
  id: DockWidgetCategory;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'all', icon: LayoutGrid },
  { id: 'clocks', icon: Clock3 },
  { id: 'productivity', icon: Sparkles },
  { id: 'system', icon: Cpu },
  { id: 'media', icon: Music2 },
];

export const AllWidgetsModal: React.FC<AllWidgetsModalProps> = ({
  open,
  dockTheme,
  activeWidgets,
  locale,
  t,
  controls,
  audio,
  notes,
  timer,
  metrics,
  media,
  forecast,
  accentColor,
  onToggleWidget,
  onResetWidgets,
  onChangeDockTheme,
  onClose,
}) => {
  const [category, setCategory] = useState<DockWidgetCategory>('all');
  const [query, setQuery] = useState('');

  const normalizedActive = useMemo(
    () => normalizeDockWidgets(activeWidgets),
    [activeWidgets]
  );
  const nowDate = useMemo(() => new Date(), [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DOCK_WIDGET_CATALOG.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.titleRu.toLowerCase().includes(q) ||
        item.titleEn.toLowerCase().includes(q) ||
        item.descRu.toLowerCase().includes(q) ||
        item.descEn.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  if (!open) return null;

  const isWhite = dockTheme === 'white';

  return (
    <div
      data-testid="all-widgets-modal"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[840px] h-[456px] rounded-[24px] bg-[#0B0E14]/96 border border-[rgba(200,220,255,0.14)] text-[#F2F5FB] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden flex"
      >
        {/* Left Sidebar: Categories & Themes */}
        <aside className="w-[196px] shrink-0 bg-[#080A0F]/90 border-r border-white/[0.07] p-3.5 flex flex-col justify-between">
          <div>
            <div className="px-2 pb-3 flex items-center justify-between">
              <span className="text-[14px] font-bold tracking-tight">
                {t.dock.allWidgets}
              </span>
              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-white/[0.07] text-[#94A3B8] tabular-nums">
                {normalizedActive.length}/{DOCK_WIDGET_CATALOG.length}
              </span>
            </div>

            <nav className="space-y-1">
              {CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const active = category === cat.id;
                const count =
                  cat.id === 'all'
                    ? DOCK_WIDGET_CATALOG.length
                    : DOCK_WIDGET_CATALOG.filter((w) => w.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`w-full px-2.5 py-2 rounded-[12px] flex items-center justify-between gap-2 text-[12.5px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#3B82F6]/20 text-[#60A5FA] ring-1 ring-[#3B82F6]/40'
                        : 'text-[#94A3B8] hover:bg-white/[0.06] hover:text-[#F2F5FB]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t.dock.categories[cat.id]}</span>
                    </span>
                    <span className="text-[10.5px] opacity-65 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </nav>

            <div className="mt-5 pt-3.5 border-t border-white/[0.07]">
              <div className="px-2 mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                {t.dock.themeLabel}
              </div>
              <div className="space-y-1">
                {(['midnight', 'liquid', 'white'] as DockThemeId[]).map((thId) => {
                  const active = dockTheme === thId;
                  return (
                    <button
                      key={thId}
                      type="button"
                      onClick={() => onChangeDockTheme(thId)}
                      className={`w-full px-2.5 py-1.5 rounded-[10px] flex items-center justify-between text-[12px] cursor-pointer transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-white font-semibold'
                          : 'text-[#94A3B8] hover:bg-white/[0.05] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full border ${
                            thId === 'midnight'
                              ? 'bg-[#090B10] border-white/25'
                              : thId === 'liquid'
                                ? 'bg-gradient-to-br from-sky-400/50 to-indigo-500/40 border-white/50'
                                : 'bg-white border-slate-300'
                          }`}
                        />
                        <span>{t.dock.themes[thId]}</span>
                      </span>
                      {active && <Check className="w-3 h-3 text-[#60A5FA]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onResetWidgets}
            className="w-full px-2.5 py-2 rounded-[11px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-[11.5px] font-medium text-[#CBD5E1] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{locale === 'en' ? 'Reset defaults' : 'По умолчанию'}</span>
          </button>
        </aside>

        {/* Right Area: Search & Live Widget Preview Cards */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="px-4 py-3 border-b border-white/[0.07] flex items-center gap-3">
            <div className="flex-1 flex items-center gap-2.5 px-3 py-1.5 rounded-[12px] bg-white/[0.05] border border-white/[0.08]">
              <Search className="w-4 h-4 text-[#64748B] shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                placeholder={t.dock.searchWidgets}
                className="flex-1 bg-transparent text-[13px] text-[#F2F5FB] placeholder-[#64748B] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="text-[#64748B] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-[11px] bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto island-scroll p-4">
            {filtered.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-[#64748B] text-[13px] gap-2">
                <LayoutGrid className="w-7 h-7 opacity-40" />
                <span>{locale === 'en' ? 'No widgets found' : 'Виджеты не найдены'}</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filtered.map((item) => {
                  const isActive = normalizedActive.includes(item.id);
                  const title = locale === 'en' ? item.titleEn : item.titleRu;
                  const desc = locale === 'en' ? item.descEn : item.descRu;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onToggleWidget(item.id)}
                      className={`group rounded-[18px] border p-3 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                        isActive
                          ? 'bg-[#172033]/80 border-[#3B82F6]/65 shadow-[0_0_20px_rgba(59,130,246,0.14)]'
                          : 'bg-[#121620]/75 border-white/[0.08] hover:border-white/[0.18] hover:bg-[#171C28]/85'
                      }`}
                    >
                      {/* Live Widget Preview Stage */}
                      <div
                        className={`h-[64px] rounded-[13px] px-3 flex items-center justify-center overflow-hidden border ${
                          isWhite
                            ? 'bg-white/85 border-slate-200/70'
                            : dockTheme === 'liquid'
                              ? 'bg-gradient-to-br from-[#1E293B]/75 to-[#0F172A]/75 border-white/15'
                              : 'bg-[#080A0E] border-white/[0.06]'
                        }`}
                      >
                        <div className="pointer-events-none scale-[0.94]">
                          <DockWidgetRenderer
                            widgetId={item.id}
                            dockTheme={dockTheme}
                            locale={locale}
                            previewMode={true}
                            controls={controls}
                            audio={audio}
                            notes={notes}
                            timer={timer}
                            timerSec={timer.remainingSec || 1500}
                            metrics={metrics}
                            media={media}
                            mediaIsPlaying={media.isPlaying}
                            forecast={forecast}
                            clockNow={nowDate}
                            accentColor={accentColor}
                          />
                        </div>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-[#F2F5FB] truncate">
                            {title}
                          </div>
                          <div className="text-[11px] text-[#858EA3] line-clamp-2 mt-0.5 leading-snug">
                            {desc}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-1 rounded-full text-[10.5px] font-semibold flex items-center gap-1 transition-colors ${
                            isActive
                              ? 'bg-[#3B82F6] text-white'
                              : 'bg-white/[0.08] text-[#CBD5E1] group-hover:bg-white/[0.14]'
                          }`}
                        >
                          {isActive ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>{t.dock.added}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" />
                              <span>{t.dock.add}</span>
                            </>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export { DEFAULT_DOCK_WIDGETS, toggleDockWidget };
