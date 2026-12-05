import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  FolderOpen,
  Image as ImageIcon,
  Monitor,
  Play,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  IslandSettings,
  WallpaperItem,
  WallpaperKind,
  WallpaperMonitorInfo,
} from '../types/island';
import type { Translations } from '../i18n/translations';
import { bridge, isTauriRuntime } from '../lib/bridge';
import {
  computeAccordionLayout,
  filterWallpapers,
  snapCarouselIndex,
} from '../lib/pureLogic';

interface WallpaperOverlayProps {
  open: boolean;
  settings: IslandSettings;
  t: Translations;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onNotify: (msg: string) => void;
}

type KindFilter = 'all' | WallpaperKind;

export const WallpaperOverlay: React.FC<WallpaperOverlayProps> = ({
  open,
  settings,
  t,
  onClose,
  onUpdateSettings,
  onNotify,
}) => {
  const isTauri = isTauriRuntime();

  const [items, setItems] = useState<WallpaperItem[]>([]);
  const [currentFolder, setCurrentFolder] = useState<string>(settings.wallpaperFolder || '');
  const [loading, setLoading] = useState<boolean>(false);
  const [applying, setApplying] = useState<boolean>(false);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [monitors, setMonitors] = useState<WallpaperMonitorInfo[]>([]);
  const [monitorMenuOpen, setMonitorMenuOpen] = useState(false);
  const [folderPopoverOpen, setFolderPopoverOpen] = useState(false);
  const [folderInput, setFolderInput] = useState('');

  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const [scrollPos, setScrollPos] = useState<number>(0);

  const scrollPosRef = useRef<number>(0);
  const targetPosRef = useRef<number | null>(null);
  const velocityRef = useRef<number>(0);
  const animRafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const wheelSnapTimerRef = useRef<number | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    lastX: number;
    lastTime: number;
    startScrollPos: number;
    movedPx: number;
    itemVel: number;
    clickedCardIndex: number | null;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    startScrollPos: 0,
    movedPx: 0,
    itemVel: 0,
    clickedCardIndex: null,
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const filteredItems = useMemo(
    () => filterWallpapers(items, kindFilter, searchQuery),
    [items, kindFilter, searchQuery]
  );
  const filteredLen = filteredItems.length;

  const responsiveScale = useMemo(() => {
    if (viewportWidth >= 560) return 1;
    return Math.max(0.58, (viewportWidth - 64) / 460);
  }, [viewportWidth]);

  const stopSpringLoop = useCallback(() => {
    if (animRafRef.current !== null) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  const setImmediateScroll = useCallback(
    (nextPos: number, maxIndex: number) => {
      stopSpringLoop();
      const clamped = Math.max(0, Math.min(Math.max(0, maxIndex), nextPos));
      scrollPosRef.current = clamped;
      targetPosRef.current = null;
      velocityRef.current = 0;
      setScrollPos(clamped);
    },
    [stopSpringLoop]
  );

  const animateToTarget = useCallback(
    (targetIdx: number, initialVelocity = 0) => {
      if (filteredLen <= 0) return;
      const clampedTarget = Math.max(0, Math.min(filteredLen - 1, targetIdx));
      targetPosRef.current = clampedTarget;
      if (initialVelocity !== 0) {
        velocityRef.current = initialVelocity;
      }

      if (animRafRef.current !== null) return;
      lastFrameTsRef.current = performance.now();

      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTsRef.current) / 1000));
        lastFrameTsRef.current = now;
        const target = targetPosRef.current;
        if (target === null) {
          animRafRef.current = null;
          return;
        }

        const stiffness = 320;
        const damping = 32;
        const force = (target - scrollPosRef.current) * stiffness;
        const accel = force - velocityRef.current * damping;
        velocityRef.current += accel * dt;
        scrollPosRef.current += velocityRef.current * dt;

        const settled =
          Math.abs(target - scrollPosRef.current) < 0.002 &&
          Math.abs(velocityRef.current) < 0.015;

        if (settled) {
          scrollPosRef.current = target;
          velocityRef.current = 0;
          targetPosRef.current = null;
          setScrollPos(target);
          animRafRef.current = null;
          return;
        }

        setScrollPos(scrollPosRef.current);
        animRafRef.current = window.requestAnimationFrame(step);
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [filteredLen]
  );

  // Responsive viewport listener while open
  useEffect(() => {
    if (!open) return;
    const onResize = () => setViewportWidth(window.innerWidth);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  // Expand overlay window to fullscreen in Tauri and restore cleanly on close
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    if (isTauri) {
      bridge.setSelectionFullscreen(true).catch(() => {});
      bridge.setWindowInteractiveFocus(true).catch(() => {});
    }

    setLoading(true);
    setMonitorMenuOpen(false);
    setFolderPopoverOpen(false);

    Promise.all([
      bridge.listWallpapers(settings.wallpaperFolder),
      bridge.getWallpaperMonitors().catch(() => []),
    ])
      .then(([listRes, monList]) => {
        if (cancelled) return;
        setItems(listRes.items || []);
        setCurrentFolder(listRes.folder || '');
        setFolderInput(listRes.folder || '');
        setMonitors(Array.isArray(monList) ? monList : []);
        setLoading(false);

        const activePath = settings.activeWallpaperPath;
        if (activePath && listRes.items?.length) {
          const matchIdx = listRes.items.findIndex((w) => w.path === activePath);
          if (matchIdx >= 0) {
            setImmediateScroll(matchIdx, listRes.items.length - 1);
            return;
          }
        }
        setImmediateScroll(0, Math.max(0, (listRes.items?.length || 1) - 1));
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        onNotify(err instanceof Error ? err.message : 'Не удалось загрузить обои');
      });

    return () => {
      cancelled = true;
      stopSpringLoop();
      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
        wheelSnapTimerRef.current = null;
      }
      if (isTauri) {
        bridge.setSelectionFullscreen(false).catch(() => {});
        bridge.setWindowInteractiveFocus(false).catch(() => {});
      }
    };
    // Intentionally load when overlay opens; settings.wallpaperFolder changes are handled explicitly by folder actions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep scrollPos clamped when filters or search narrow the list
  useEffect(() => {
    if (filteredLen <= 0) {
      setImmediateScroll(0, 0);
      return;
    }
    const maxIdx = filteredLen - 1;
    if (scrollPosRef.current > maxIdx) {
      setImmediateScroll(maxIdx, maxIdx);
    } else if (targetPosRef.current !== null && targetPosRef.current > maxIdx) {
      animateToTarget(maxIdx);
    }
  }, [animateToTarget, filteredLen, setImmediateScroll]);

  const activeIndex = useMemo(() => {
    if (filteredLen <= 0) return 0;
    return Math.max(0, Math.min(filteredLen - 1, Math.round(scrollPos)));
  }, [filteredLen, scrollPos]);

  const activeItem = filteredItems[activeIndex] || null;
  const syncAccent = Boolean(settings.wallpaperSyncAccent);
  const selectedMonitorIndex =
    typeof settings.wallpaperMonitorIndex === 'number' ? settings.wallpaperMonitorIndex : null;

  const handleApplyItem = useCallback(
    async (item: WallpaperItem | null) => {
      if (!item || applying) return;
      setApplying(true);
      try {
        const res = await bridge.applyWallpaper({
          path: item.path,
          kind: item.kind,
          monitorIndex: selectedMonitorIndex,
          syncAccent,
        });
        setAppliedId(item.id);
        const patch: Partial<IslandSettings> = {
          activeWallpaperPath: res.path || item.path,
          activeWallpaperKind: res.kind || item.kind,
          wallpaperMonitorIndex: selectedMonitorIndex,
        };
        if (syncAccent && res.accentColor) {
          patch.accentColor = res.accentColor;
        }
        onUpdateSettings(patch);
        onNotify(`${t.wallpaper.appliedToast}: ${item.name}`);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Не удалось применить обои');
      } finally {
        setApplying(false);
      }
    },
    [applying, onNotify, onUpdateSettings, selectedMonitorIndex, syncAccent, t.wallpaper.appliedToast]
  );

  // Keyboard navigation while overlay is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (folderPopoverOpen) {
          setFolderPopoverOpen(false);
        } else if (monitorMenuOpen) {
          setMonitorMenuOpen(false);
        } else {
          onClose();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (inInput) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (filteredLen > 0) {
          const base = targetPosRef.current ?? Math.round(scrollPosRef.current);
          animateToTarget(Math.max(0, base - 1));
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (filteredLen > 0) {
          const base = targetPosRef.current ?? Math.round(scrollPosRef.current);
          animateToTarget(Math.min(filteredLen - 1, base + 1));
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleApplyItem(activeItem);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeItem,
    animateToTarget,
    filteredLen,
    folderPopoverOpen,
    handleApplyItem,
    monitorMenuOpen,
    onClose,
    open,
  ]);

  const handlePickFolder = useCallback(async () => {
    try {
      const picked = await bridge.pickWallpaperFolder();
      if (picked) {
        setItems(picked.items || []);
        setCurrentFolder(picked.folder || '');
        setFolderInput(picked.folder || '');
        setFailedThumbs({});
        setImmediateScroll(0, Math.max(0, (picked.items?.length || 1) - 1));
        onUpdateSettings({ wallpaperFolder: picked.folder });
        return;
      }
      // Web preview fallback: open inline folder path popover
      setFolderInput((prev) => prev || currentFolder);
      setFolderPopoverOpen((v) => !v);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось выбрать папку');
    }
  }, [currentFolder, onNotify, onUpdateSettings, setImmediateScroll]);

  const handleSubmitFolder = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = folderInput.trim();
      if (!trimmed) return;
      try {
        const res = await bridge.setWallpaperFolder(trimmed);
        setItems(res.items || []);
        setCurrentFolder(res.folder || trimmed);
        setFailedThumbs({});
        setFolderPopoverOpen(false);
        setImmediateScroll(0, Math.max(0, (res.items?.length || 1) - 1));
        onUpdateSettings({ wallpaperFolder: res.folder || trimmed });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Папка не найдена');
      }
    },
    [folderInput, onNotify, onUpdateSettings, setImmediateScroll]
  );

  const handleShuffle = useCallback(() => {
    if (filteredLen <= 1) return;
    let nextIdx = Math.floor(Math.random() * filteredLen);
    if (nextIdx === activeIndex) {
      nextIdx = (activeIndex + 1 + Math.floor(Math.random() * (filteredLen - 1))) % filteredLen;
    }
    animateToTarget(nextIdx);
  }, [activeIndex, animateToTarget, filteredLen]);

  // Carousel pointer drag handlers
  const handleCarouselPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || filteredLen === 0) return;
      e.stopPropagation();
      stopSpringLoop();
      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
        wheelSnapTimerRef.current = null;
      }

      const cardAttr = (e.target as HTMLElement | null)?.closest('[data-card-index]')?.getAttribute('data-card-index');
      const clickedCardIndex = cardAttr !== null && cardAttr !== undefined ? Number(cardAttr) : null;

      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        lastX: e.clientX,
        lastTime: performance.now(),
        startScrollPos: scrollPosRef.current,
        movedPx: 0,
        itemVel: 0,
        clickedCardIndex: Number.isFinite(clickedCardIndex) ? clickedCardIndex : null,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    [filteredLen, stopSpringLoop]
  );

  const handleCarouselPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (!ds.active || ds.pointerId !== e.pointerId) return;

      const now = performance.now();
      const dt = Math.max(0.004, (now - ds.lastTime) / 1000);
      const dx = e.clientX - ds.lastX;
      const totalDx = e.clientX - ds.startX;
      ds.movedPx = Math.max(ds.movedPx, Math.abs(totalDx));

      const stridePx = 225 * responsiveScale;
      const nextRaw = ds.startScrollPos - totalDx / stridePx;
      // Soft rubber-band resistance past ends during drag
      const maxIdx = Math.max(0, filteredLen - 1);
      let clamped = nextRaw;
      if (nextRaw < 0) {
        clamped = nextRaw * 0.28;
      } else if (nextRaw > maxIdx) {
        clamped = maxIdx + (nextRaw - maxIdx) * 0.28;
      }

      const instVel = (-dx / stridePx) / dt;
      ds.itemVel = ds.itemVel * 0.6 + instVel * 0.4;
      ds.lastX = e.clientX;
      ds.lastTime = now;

      scrollPosRef.current = clamped;
      setScrollPos(clamped);
    },
    [filteredLen, responsiveScale]
  );

  const finishCarouselDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (!ds.active || ds.pointerId !== e.pointerId) return;
      ds.active = false;
      ds.pointerId = null;

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }

      if (filteredLen <= 0) return;

      // Short click (< 6px): center side card, or apply already-centered card
      if (ds.movedPx < 6 && ds.clickedCardIndex !== null) {
        const idx = ds.clickedCardIndex;
        if (idx === activeIndex && Math.abs(scrollPosRef.current - idx) < 0.2) {
          handleApplyItem(filteredItems[idx] || null);
        } else {
          animateToTarget(idx);
        }
        return;
      }

      const snapTarget = snapCarouselIndex(scrollPosRef.current, ds.itemVel, filteredLen);
      animateToTarget(snapTarget, ds.itemVel);
    },
    [activeIndex, animateToTarget, filteredItems, filteredLen, handleApplyItem]
  );

  const handleCarouselWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (filteredLen <= 1) return;
      e.stopPropagation();
      stopSpringLoop();

      const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const stepDelta = rawDelta / (240 * responsiveScale);
      const nextPos = Math.max(0, Math.min(filteredLen - 1, scrollPosRef.current + stepDelta));
      scrollPosRef.current = nextPos;
      setScrollPos(nextPos);

      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
      }
      wheelSnapTimerRef.current = window.setTimeout(() => {
        wheelSnapTimerRef.current = null;
        animateToTarget(Math.round(scrollPosRef.current));
      }, 110);
    },
    [animateToTarget, filteredLen, responsiveScale, stopSpringLoop]
  );

  const cardLayouts = useMemo(
    () =>
      computeAccordionLayout(filteredLen, scrollPos, {
        gap: Math.round(10 * responsiveScale),
        overscan: 5,
        scale: responsiveScale,
      }),
    [filteredLen, responsiveScale, scrollPos]
  );

  const stageHeight = Math.round(288 * responsiveScale);
  const centerBarWidth = Math.round(460 * responsiveScale);

  const activeMonitorLabel = useMemo(() => {
    if (selectedMonitorIndex === null) return t.wallpaper.allMonitors;
    const found = monitors.find((m) => m.index === selectedMonitorIndex);
    return found ? found.name : `${t.wallpaper.monitorLabel} ${selectedMonitorIndex + 1}`;
  }, [monitors, selectedMonitorIndex, t.wallpaper.allMonitors, t.wallpaper.monitorLabel]);

  const isCurrentlyApplied =
    Boolean(activeItem) &&
    (appliedId === activeItem?.id || settings.activeWallpaperPath === activeItem?.path);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="wallpaper-overlay-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/25 flex flex-col items-center justify-center px-3 select-none"
        >
          <motion.div
            key="wallpaper-overlay-stage"
            role="dialog"
            aria-modal="true"
            aria-label={t.header.wallpapers}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="w-full flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Floating Capsule Toolbar */}
            <div className="relative mb-5 z-20 max-w-full flex justify-center">
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#0E1118]/86 backdrop-blur-md border border-white/12 shadow-[0_18px_48px_rgba(0,0,0,0.45)] text-[#F2F5FB]"
              >
                {/* Search input */}
                <div className="relative flex items-center bg-white/7 hover:bg-white/10 focus-within:bg-white/12 rounded-full px-3 h-8 w-[168px] sm:w-[196px] border border-white/8 transition-colors">
                  <Search className="w-3.5 h-3.5 text-[#858EA3] shrink-0 mr-2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.wallpaper.searchPlaceholder}
                    className="w-full bg-transparent text-[12px] text-[#F2F5FB] placeholder:text-[#858EA3] outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={t.wallpaper.resetFilter}
                      className="ml-1 text-[#858EA3] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Kind Filter Pills */}
                <div className="flex items-center gap-1 bg-white/5 rounded-full p-0.5 border border-white/6">
                  {(
                    [
                      { id: 'all' as const, label: t.wallpaper.filterAll },
                      { id: 'picture' as const, label: t.wallpaper.filterPicture },
                      { id: 'live' as const, label: t.wallpaper.filterLive },
                    ]
                  ).map((tab) => {
                    const active = kindFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setKindFilter(tab.id)}
                        className={`h-7 px-3 rounded-full text-[12px] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#0D111A] font-semibold shadow-sm'
                            : 'text-[#9CA6BD] hover:text-[#F2F5FB] hover:bg-white/8 font-medium'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[2.4]" />}
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="hidden sm:block h-4 w-px bg-white/12 mx-0.5" />

                {/* Shuffle */}
                <button
                  type="button"
                  onClick={handleShuffle}
                  disabled={filteredLen <= 1}
                  title={t.wallpaper.shuffle}
                  className="h-8 px-3 rounded-full text-[12px] font-medium text-[#CBD5E1] hover:text-white hover:bg-white/10 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{t.wallpaper.shuffle}</span>
                </button>

                {/* Pick Folder */}
                <button
                  type="button"
                  onClick={handlePickFolder}
                  title={currentFolder || t.wallpaper.pickFolder}
                  className="h-8 px-3 rounded-full text-[12px] font-medium text-[#CBD5E1] hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">{t.wallpaper.pickFolder}</span>
                </button>

                {/* Monitor selector (shown if >1 monitors detected) */}
                {monitors.length > 1 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setMonitorMenuOpen((v) => !v)}
                      title={activeMonitorLabel}
                      className="h-8 px-3 rounded-full text-[12px] font-medium text-[#CBD5E1] hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span className="hidden md:inline max-w-[110px] truncate">
                        {activeMonitorLabel}
                      </span>
                    </button>

                    {monitorMenuOpen && (
                      <div className="absolute right-0 top-10 z-30 min-w-[200px] rounded-2xl bg-[#121620]/95 backdrop-blur-md border border-white/12 shadow-2xl p-1.5 text-left">
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateSettings({ wallpaperMonitorIndex: null });
                            setMonitorMenuOpen(false);
                          }}
                          className={`w-full px-3 py-1.5 rounded-xl text-[12px] flex items-center justify-between gap-2 cursor-pointer ${
                            selectedMonitorIndex === null
                              ? 'bg-white text-[#0D111A] font-medium'
                              : 'text-[#CBD5E1] hover:bg-white/8'
                          }`}
                        >
                          <span>{t.wallpaper.allMonitors}</span>
                          {selectedMonitorIndex === null && <Check className="w-3.5 h-3.5" />}
                        </button>
                        {monitors.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              onUpdateSettings({ wallpaperMonitorIndex: m.index });
                              setMonitorMenuOpen(false);
                            }}
                            className={`w-full px-3 py-1.5 rounded-xl text-[12px] flex items-center justify-between gap-2 cursor-pointer mt-0.5 ${
                              selectedMonitorIndex === m.index
                                ? 'bg-white text-[#0D111A] font-medium'
                                : 'text-[#CBD5E1] hover:bg-white/8'
                            }`}
                          >
                            <span className="truncate">
                              {m.name} ({m.width}×{m.height})
                            </span>
                            {selectedMonitorIndex === m.index && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Sync Accent Toggle */}
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ wallpaperSyncAccent: !syncAccent })}
                  aria-pressed={syncAccent}
                  title={t.wallpaper.syncAccent}
                  className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                    syncAccent
                      ? 'bg-white/14 text-white border-white/30'
                      : 'text-[#9CA6BD] hover:text-white hover:bg-white/10 border-transparent'
                  }`}
                >
                  <Sparkles
                    className="w-3.5 h-3.5"
                    style={syncAccent ? { color: settings.accentColor } : undefined}
                  />
                  <span className="hidden md:inline">{t.wallpaper.syncAccent}</span>
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.wallpaper.close}
                  title={t.wallpaper.close}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#9CA6BD] hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Web Fallback Folder Path Popover */}
              {folderPopoverOpen && (
                <form
                  onSubmit={handleSubmitFolder}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-12 right-8 z-30 flex items-center gap-2 p-2 rounded-2xl bg-[#121620]/95 backdrop-blur-md border border-white/12 shadow-2xl w-[340px] max-w-[90vw]"
                >
                  <input
                    type="text"
                    value={folderInput}
                    onChange={(e) => setFolderInput(e.target.value)}
                    placeholder={t.wallpaper.folderInputPlaceholder}
                    className="flex-1 bg-white/8 rounded-xl px-3 py-1.5 text-[12px] text-[#F2F5FB] placeholder:text-[#858EA3] outline-none border border-white/10 focus:border-white/30"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-xl bg-white text-[#0D111A] text-[12px] font-semibold cursor-pointer hover:bg-white/90"
                  >
                    {t.wallpaper.openFolderBtn}
                  </button>
                </form>
              )}
            </div>

            {/* Carousel Stage */}
            {loading ? (
              <div
                style={{ height: `${stageHeight}px` }}
                className="flex items-center justify-center text-[13px] text-white/75"
              >
                {t.wallpaper.loading}
              </div>
            ) : filteredLen === 0 ? (
              <div
                style={{ height: `${stageHeight}px` }}
                className="flex flex-col items-center justify-center gap-3 px-6 rounded-[24px] bg-[#0E1118]/80 border border-white/12 text-center max-w-[420px]"
              >
                <div className="w-11 h-11 rounded-full bg-white/8 flex items-center justify-center text-white/75">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div className="text-[14px] font-medium text-[#F2F5FB]">
                  {items.length === 0 ? t.wallpaper.emptyTitle : t.wallpaper.emptySearchTitle}
                </div>
                {currentFolder && (
                  <div className="text-[11.5px] text-[#858EA3] max-w-full truncate px-2">
                    {currentFolder}
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={handlePickFolder}
                    className="px-4 py-1.5 rounded-full bg-white text-[#0D111A] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/90"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{t.wallpaper.pickFolder}</span>
                  </button>
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setKindFilter('all');
                        setSearchQuery('');
                      }}
                      className="px-4 py-1.5 rounded-full bg-white/10 text-[#F2F5FB] text-[12.5px] font-medium cursor-pointer hover:bg-white/15"
                    >
                      {t.wallpaper.resetFilter}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div
                  onPointerDown={handleCarouselPointerDown}
                  onPointerMove={handleCarouselPointerMove}
                  onPointerUp={finishCarouselDrag}
                  onPointerCancel={finishCarouselDrag}
                  onWheel={handleCarouselWheel}
                  style={{
                    height: `${stageHeight}px`,
                    maskImage:
                      'linear-gradient(to right, transparent 0%, black 7%, black 93%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to right, transparent 0%, black 7%, black 93%, transparent 100%)',
                  }}
                  className="relative w-full overflow-hidden cursor-grab active:cursor-grabbing touch-none"
                >
                  {cardLayouts.map((card) => {
                    const item = filteredItems[card.index];
                    if (!item) return null;
                    const isCenter = card.distance < 0.35;
                    const isCurrentWallpaper = settings.activeWallpaperPath === item.path;
                    const titleOpacity = Math.max(0, Math.min(1, 1 - card.distance * 1.4));
                    const thumbFailed = Boolean(failedThumbs[item.id]);

                    return (
                      <div
                        key={item.id}
                        data-card-index={card.index}
                        style={{
                          position: 'absolute',
                          top: '50%',
                          left: `calc(50% + ${card.leftX}px)`,
                          width: `${card.width}px`,
                          height: `${card.height}px`,
                          transform: 'translateY(-50%)',
                          filter: `brightness(${card.brightness})`,
                          boxShadow: isCenter
                            ? '0 24px 60px rgba(0, 0, 0, 0.55)'
                            : '0 10px 26px rgba(0, 0, 0, 0.35)',
                          borderColor: `rgba(255, 255, 255, ${card.borderOpacity})`,
                        }}
                        className="rounded-[20px] overflow-hidden border bg-[#121622] will-change-[left,width,height,filter]"
                      >
                        {!thumbFailed ? (
                          <img
                            src={item.thumbUrl}
                            alt={item.name}
                            loading="eager"
                            decoding="async"
                            draggable={false}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedThumbs((prev) =>
                                prev[item.id] ? prev : { ...prev, [item.id]: true }
                              )
                            }
                            className="w-full h-full object-cover select-none pointer-events-none"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-[#1C2336] to-[#0D1018] flex items-center justify-center text-white/35">
                            <ImageIcon className="w-8 h-8" />
                          </div>
                        )}

                        {/* LIVE badge on video wallpapers */}
                        {item.kind === 'live' && card.width >= 54 && (
                          <div className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-black/55 border border-white/15 text-[10px] font-semibold tracking-wider text-white inline-flex items-center gap-1 pointer-events-none">
                            <Play className="w-2.5 h-2.5 fill-current" />
                            {card.width >= 110 && <span>{t.wallpaper.liveTag}</span>}
                          </div>
                        )}

                        {/* Active desktop wallpaper indicator */}
                        {isCurrentWallpaper && card.distance < 0.5 && (
                          <div className="absolute top-3 right-3 w-6 h-6 rounded-full bg-white text-[#0D111A] flex items-center justify-center shadow pointer-events-none">
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </div>
                        )}

                        {/* Bottom scrim & name on center card */}
                        {card.width >= 140 && (
                          <div
                            style={{ opacity: titleOpacity }}
                            className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-end px-4 pb-3 pointer-events-none"
                          >
                            <div className="text-[13.5px] font-medium text-white truncate drop-shadow">
                              {item.name}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Bar aligned strictly with center card width */}
                <div
                  style={{ width: `${centerBarWidth}px` }}
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-[calc(100vw-32px)] mt-3 flex items-center justify-between gap-3 px-1"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="text-[12.5px] font-semibold text-white/90 tabular-nums shrink-0">
                      {activeIndex + 1} / {filteredLen}
                    </span>
                    {activeItem && (
                      <span className="text-[12px] text-white/65 truncate">
                        {activeItem.kind === 'live'
                          ? t.wallpaper.kindLive
                          : t.wallpaper.kindPicture}{' '}
                        · {activeItem.fileName}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!activeItem || applying}
                    onClick={() => handleApplyItem(activeItem)}
                    className="h-8 px-4 rounded-full bg-white hover:bg-white/92 text-[#0D111A] text-[12.5px] font-semibold inline-flex items-center gap-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.38)] cursor-pointer disabled:opacity-50 transition-colors shrink-0"
                  >
                    {isCurrentlyApplied && !applying ? (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[2.4]" />
                        <span>{t.wallpaper.applied}</span>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>{applying ? t.wallpaper.applying : t.wallpaper.apply}</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
