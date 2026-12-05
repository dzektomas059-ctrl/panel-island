import React from 'react';
import {
  Home,
  ClipboardList,
  Inbox,
  Type,
  MessageCircle,
  NotebookPen,
  CloudSun,
  SlidersHorizontal,
  Wallpaper,
  AudioLines,
  Pin,
  Settings2,
} from 'lucide-react';
import type { IslandTabId } from '../types/island';
import type { Translations } from '../i18n/translations';

interface PanelHeaderProps {
  activeTab: IslandTabId;
  enabledTabs: IslandTabId[];
  shelfCount: number;
  pinned: boolean;
  voiceRecording: boolean;
  isLightTheme: boolean;
  t: Translations;
  onSelectTab: (tab: IslandTabId) => void;
  onOpenWallpapers: () => void;
  onToggleVoice: () => void;
  onTogglePin: () => void;
  onOpenSettings: () => void;
}

const TAB_ICONS: Record<IslandTabId, React.ComponentType<{ className?: string }>> = {
  home: Home,
  clipboard: ClipboardList,
  shelf: Inbox,
  text: Type,
  chat: MessageCircle,
  note: NotebookPen,
  weather: CloudSun,
  controls: SlidersHorizontal,
};

const PanelHeaderInner: React.FC<PanelHeaderProps> = ({
  activeTab,
  enabledTabs,
  shelfCount,
  pinned,
  voiceRecording,
  isLightTheme,
  t,
  onSelectTab,
  onOpenWallpapers,
  onToggleVoice,
  onTogglePin,
  onOpenSettings,
}) => {
  return (
    <header className="h-[56px] flex items-center justify-between gap-2 px-5 pt-3 pb-2.5 select-none shrink-0">
      <nav aria-label="Island tabs" className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {enabledTabs.map((tabId) => {
          const Icon = TAB_ICONS[tabId];
          const isActive = activeTab === tabId;
          const label = t.tabs[tabId];
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => onSelectTab(tabId)}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              className={`outline-none focus:outline-none focus-visible:outline-none inline-flex items-center justify-center gap-2 rounded-full transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer h-8 ${
                isActive
                  ? isLightTheme
                    ? 'bg-black/10 text-[#0D111A] px-3.5 font-medium'
                    : 'bg-white/10 text-[#F2F5FB] px-3.5 font-medium'
                  : isLightTheme
                    ? 'text-[#5A647B] hover:text-[#0D111A] hover:bg-black/5 w-8'
                    : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-white/6 w-8'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {isActive && <span className="text-[13px] leading-none">{label}</span>}
              {isActive && tabId === 'shelf' && shelfCount > 0 && (
                <span
                  className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full tabular-nums leading-none ${
                    isLightTheme ? 'bg-black/10 text-[#0D111A]' : 'bg-white/12 text-[#F2F5FB]'
                  }`}
                >
                  {shelfCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenWallpapers}
          aria-label={t.header.wallpapers}
          title={t.header.wallpapers}
          className={`outline-none focus:outline-none focus-visible:outline-none w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isLightTheme
              ? 'text-[#5A647B] hover:text-[#0D111A] hover:bg-black/5'
              : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-white/6'
          }`}
        >
          <Wallpaper className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleVoice}
          aria-label={t.header.dictate}
          title={t.header.dictate}
          className={`outline-none focus:outline-none focus-visible:outline-none w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            voiceRecording
              ? 'bg-[#EF4444]/20 text-[#EF4444]'
              : isLightTheme
                ? 'text-[#5A647B] hover:text-[#0D111A] hover:bg-black/5'
                : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-white/6'
          }`}
        >
          <AudioLines className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePin}
          aria-label={pinned ? t.header.unpin : t.header.pin}
          aria-pressed={pinned}
          title={pinned ? t.header.unpin : t.header.pin}
          className={`outline-none focus:outline-none focus-visible:outline-none w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            pinned
              ? isLightTheme
                ? 'bg-black/10 text-[#0D111A]'
                : 'bg-white/10 text-[#F2F5FB]'
              : isLightTheme
                ? 'text-[#5A647B] hover:text-[#0D111A] hover:bg-black/5'
                : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-white/6'
          }`}
        >
          <Pin className={`w-4 h-4 ${pinned ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label={t.header.settings}
          title={t.header.settings}
          className={`outline-none focus:outline-none focus-visible:outline-none w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isLightTheme
              ? 'text-[#5A647B] hover:text-[#0D111A] hover:bg-black/5'
              : 'text-[#858EA3] hover:text-[#F2F5FB] hover:bg-white/6'
          }`}
        >
          <Settings2 className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

export const PanelHeader = React.memo(PanelHeaderInner);
