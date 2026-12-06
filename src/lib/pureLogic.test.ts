import test from 'node:test';
import assert from 'node:assert/strict';
import {
  switchKeyboardLayout,
  transliterateRuToLat,
  transformTextCase,
  cleanExtraSpaces,
  removeLineBreaks,
  formatJsonText,
  encodeBase64Utf8,
  decodeBase64Utf8,
  parseNaturalReminder,
  evaluateSafeMath,
  parseCommandInput,
  resolveActivePillState,
  mergeUniqueById,
  computeIslandHitAndPull,
  shouldHoverOpenIsland,
  shouldScheduleAutoCloseOnDomLeave,
  shallowEqualMetrics,
  shallowEqualMedia,
  applySettingsPatch,
  computePhysicalSelectionRect,
  applyControlsOptimisticPatch,
  applyAudioSessionPatch,
  formatUptimeLabel,
  projectMediaPosition,
  filterInstalledApps,
  inferShortcutIconKey,
  classifyWallpaperExtension,
  filterWallpapers,
  computeAccordionCardMetrics,
  computeAccordionLayout,
  snapCarouselIndex,
  mergeMissingHotkeys,
  classifyDragShiftFiles,
  getDragShiftSectorsForPage,
  hitTestRadialSector,
  formatBytesRu,
  formatFileSizeDelta,
  buildDragShiftPreviewResult,
  extractNotePreview,
  computeDockTimerRemaining,
  formatDockDuration,
  resolveNextDockWindowAction,
  DEFAULT_DOCK_WIDGETS,
  normalizeDockTheme,
  normalizeDockWidgets,
  toggleDockWidget,
  splitDockWidgetsBySide,
  reorderDockWidget,
  computeYearProgressMetrics,
} from './pureLogic';
import { resolveLocale } from '../i18n/translations';
import type { AudioState, IslandSettings, SystemControlsState, WallpaperItem } from '../types/island';

test('switchKeyboardLayout converts QWERTY mistyped Russian and back', () => {
  assert.equal(switchKeyboardLayout('ghbdtn'), 'привет');
  assert.equal(switchKeyboardLayout('Ghbdtn? rfr ltkf&'), 'Привет, как дела?');
  assert.equal(switchKeyboardLayout('руддщ'), 'hello');
});

test('transliterateRuToLat transliterates Cyrillic correctly', () => {
  assert.equal(transliterateRuToLat('Привет мир'), 'Privet mir');
  assert.equal(transliterateRuToLat('Щука'), 'Shchuka');
});

test('transformTextCase, cleanExtraSpaces, removeLineBreaks work cleanly', () => {
  assert.equal(transformTextCase('hello world', 'title'), 'Hello World');
  assert.equal(cleanExtraSpaces('  один   два \n\n\n три  '), 'один два\n\nтри');
  assert.equal(removeLineBreaks('строка 1\nстрока 2'), 'строка 1 строка 2');
});

test('JSON and UTF-8 Base64 helpers round-trip cleanly', () => {
  const pretty = formatJsonText('{"a":1,"b":true}', true);
  assert.equal(pretty.ok, true);
  assert.equal(pretty.value.includes('\n'), true);

  const encoded = encodeBase64Utf8('Остров 2026');
  const decoded = decodeBase64Utf8(encoded);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.value, 'Остров 2026');
});

test('parseNaturalReminder handles relative, tomorrow, and daily reminders', () => {
  const base = new Date('2026-12-03T12:00:00Z').getTime();
  const rel = parseNaturalReminder('проверить билд через 25 минут', base);
  assert.equal(rel.dueAt, base + 25 * 60_000);
  assert.equal(rel.cleanText, 'проверить билд');

  const daily = parseNaturalReminder('таблетки каждый день в 23:00', base);
  assert.equal(daily.repeatRule, 'daily');
  assert.equal(daily.cleanText, 'таблетки');
});

test('evaluateSafeMath and parseCommandInput parse math, timer, brightness, qr', () => {
  assert.equal(evaluateSafeMath('= 245 * 18'), 4410);
  assert.equal(evaluateSafeMath('alert(1)'), null);

  const t = parseCommandInput('таймер 15 мин Отчёт');
  assert.equal(t.kind, 'timer');
  assert.equal(t.numberValue, 900);
  assert.equal(t.label, 'Отчёт');

  const b = parseCommandInput('brightness 65');
  assert.equal(b.kind, 'brightness');
  assert.equal(b.numberValue, 65);
});

test('resolveActivePillState respects priority hierarchy', () => {
  const settings = {
    character: 'liquid',
    holidayMode: 'off',
    liveEvents: {
      liquid_default: true,
      clock_battery: true,
      music: true,
      system_load: false,
      timer: true,
      privacy_mic_cam: true,
      voice_to_text: true,
      screen_record: true,
      download: true,
      shelf_files: true,
      character: true,
      holiday: true,
    },
  } as IslandSettings;

  const res = resolveActivePillState({
    settings,
    voiceRecording: false,
    screenRecording: false,
    download: { active: false, fileName: '', downloadedMb: 0, totalMb: 0, speedMbps: 0, progressPct: 0 },
    timer: { label: 'Отчёт', totalSec: 1500, remainingSec: 900, running: true, endTimeMs: null },
    metrics: {
      cpuPct: 12, ramPct: 40, ramUsedGb: 6, ramTotalGb: 16, gpuPct: 5,
      netDownMbps: 1, netUpKbps: 100, batteryPct: 80, batteryStatus: 'discharging',
      batteryRemainingMin: 200, headphoneName: null, headphonePct: null,
      micInUse: false, camInUse: false, hostname: 'PC',
    },
    media: {
      id: '1', sourceApp: 'Spotify', title: 'Track', artist: 'Artist',
      coverUrl: '', accentColor: '#E11D64', isPlaying: true, positionSec: 10, durationSec: 100, volume: 70,
    },
    shelfCount: 0,
  });
  assert.equal(res, 'timer');
});

test('mergeUniqueById deduplicates duplicate shelf/clipboard items across HTTP + SSE updates', () => {
  const existing = [
    { id: 'shelf-20055f45', name: 'doc.pdf' },
    { id: 'shelf-old', name: 'old.txt' },
  ];
  const incoming = [
    { id: 'shelf-20055f45', name: 'doc.pdf' },
    { id: 'shelf-new1', name: 'new.png' },
    { id: 'shelf-new1', name: 'new.png' },
  ];
  const merged = mergeUniqueById(incoming, existing);
  assert.deepEqual(
    merged.map((x) => x.id),
    ['shelf-20055f45', 'shelf-new1', 'shelf-old']
  );
});

test('computeIslandHitAndPull detects body hit, background leave, and magnetic approach', () => {
  const pillRect = { left: 600, top: 0, right: 840, bottom: 42, width: 240, height: 42 };
  const inside = computeIslandHitAndPull({
    clientX: 720,
    clientY: 20,
    rect: pillRect,
    expanded: false,
    scalePct: 100,
    earWidth: 14,
  });
  assert.equal(inside.insideBody, true);
  assert.equal(inside.pullActive, true);
  assert.equal(inside.pullStrength, 1);

  const approaching = computeIslandHitAndPull({
    clientX: 700,
    clientY: 82,
    rect: pillRect,
    expanded: false,
    scalePct: 100,
    earWidth: 14,
  });
  assert.equal(approaching.insideBody, false);
  assert.equal(approaching.pullActive, true);
  assert.ok(approaching.pullStrength > 0.3 && approaching.pullStrength < 0.7);

  const farAway = computeIslandHitAndPull({
    clientX: 700,
    clientY: 420,
    rect: pillRect,
    expanded: false,
    scalePct: 100,
    earWidth: 14,
  });
  assert.equal(farAway.insideBody, false);
  assert.equal(farAway.pullActive, false);
  assert.equal(farAway.pullStrength, 0);
});

test('shouldHoverOpenIsland suppresses auto-expand while a live card is displayed', () => {
  assert.equal(
    shouldHoverOpenIsland({
      insideBody: true,
      expanded: false,
      throughMode: false,
      modalOpen: false,
      hasActiveCard: true,
    }),
    false
  );
  assert.equal(
    shouldHoverOpenIsland({
      insideBody: true,
      expanded: false,
      throughMode: false,
      modalOpen: false,
      hasActiveCard: false,
    }),
    true
  );
});

test('shouldScheduleAutoCloseOnDomLeave suppresses synthetic Tauri mouseleave and guards pinned/modal states', () => {
  assert.equal(
    shouldScheduleAutoCloseOnDomLeave({
      isTauri: true,
      expanded: true,
      pinned: false,
      modalOpen: false,
      islandHidden: false,
    }),
    false
  );
  assert.equal(
    shouldScheduleAutoCloseOnDomLeave({
      isTauri: false,
      expanded: true,
      pinned: false,
      modalOpen: false,
      islandHidden: false,
    }),
    true
  );
  assert.equal(
    shouldScheduleAutoCloseOnDomLeave({
      isTauri: false,
      expanded: true,
      pinned: true,
      modalOpen: false,
      islandHidden: false,
    }),
    false
  );
  assert.equal(
    shouldScheduleAutoCloseOnDomLeave({
      isTauri: false,
      expanded: true,
      pinned: false,
      modalOpen: true,
      islandHidden: false,
    }),
    false
  );
});

test('applySettingsPatch updates autoStart and preserves nested objects', () => {
  const base = {
    autoStart: false,
    scalePct: 100,
    ai: { provider: 'groq', model: 'llama' },
    stt: { provider: 'groq', autoPaste: true },
    liveEvents: { liquid_default: true, music: true },
  } as unknown as IslandSettings;

  const next = applySettingsPatch(base, { autoStart: true });
  assert.equal(next.autoStart, true);
  assert.equal(next.scalePct, 100);
  assert.equal(next.ai.model, 'llama');
});

test('expanded leave hysteresis margin prevents accidental close near border', () => {
  const expandedRect = { left: 240, top: 0, right: 1040, bottom: 448, width: 800, height: 448 };
  const nearEdge = computeIslandHitAndPull({
    clientX: 1054,
    clientY: 200,
    rect: expandedRect,
    expanded: true,
    scalePct: 100,
    earWidth: 16,
    hitMargin: 22,
  });
  assert.equal(nearEdge.insideBody, true);

  const outsideHysteresis = computeIslandHitAndPull({
    clientX: 1070,
    clientY: 200,
    rect: expandedRect,
    expanded: true,
    scalePct: 100,
    earWidth: 16,
    hitMargin: 22,
  });
  assert.equal(outsideHysteresis.insideBody, false);
});

test('shallowEqualMetrics and shallowEqualMedia skip unchanged snapshots', () => {
  const m1 = {
    cpuPct: 14, ramPct: 42, ramUsedGb: 6.7, ramTotalGb: 16, gpuPct: 8,
    netDownMbps: 1.5, netUpKbps: 120, batteryPct: 90, batteryStatus: 'discharging' as const,
    batteryRemainingMin: 180, headphoneName: null, headphonePct: null,
    micInUse: false, camInUse: false, hostname: 'PC',
  };
  assert.equal(shallowEqualMetrics(m1, { ...m1 }), true);
  assert.equal(shallowEqualMetrics(m1, { ...m1, cpuPct: 22 }), false);

  const t1 = {
    id: '1', sourceApp: 'Spotify', title: 'Track', artist: 'Artist',
    coverUrl: '', accentColor: '#6E87FF', isPlaying: true, positionSec: 12, durationSec: 180, volume: 70,
  };
  assert.equal(shallowEqualMedia(t1, { ...t1 }), true);
  assert.equal(shallowEqualMedia(t1, { ...t1, positionSec: 13 }), false);
});

test('computePhysicalSelectionRect applies monitor origin and DPI scale cleanly', () => {
  const phys = computePhysicalSelectionRect(
    { left: 100, top: 50, width: 320, height: 180 },
    { x: -1920, y: 0 },
    1.25
  );
  assert.deepEqual(phys, { x: -1795, y: 63, width: 400, height: 225 });
});

test('applyControlsOptimisticPatch clears connected Wi-Fi and BT state when disabling radios', () => {
  const base: SystemControlsState = {
    wifiEnabled: true,
    wifiSsid: 'Studio_5G',
    wifiNetworks: [
      { ssid: 'Studio_5G', signal: 92, secured: true, connected: true },
      { ssid: 'Guest', signal: 50, secured: false, connected: false },
    ],
    bluetoothEnabled: true,
    bluetoothDevices: [
      { id: 'bt-1', name: 'XM4', kind: 'headphones', connected: true, batteryPct: 80 },
    ],
    windowsDarkTheme: true,
    vpnConnected: false,
    vpnProvider: 'WireGuard',
    vpnCountry: '',
    vpnIp: '',
    monitors: [{ id: 'mon-1', name: 'DELL', brightness: 70, supportsDdc: true }],
  };

  const wifiOff = applyControlsOptimisticPatch(base, { wifiEnabled: false });
  assert.equal(wifiOff.wifiEnabled, false);
  assert.equal(wifiOff.wifiSsid, '');
  assert.equal(wifiOff.wifiNetworks.every((n) => !n.connected), true);

  const btOff = applyControlsOptimisticPatch(base, { bluetoothEnabled: false });
  assert.equal(btOff.bluetoothEnabled, false);
  assert.equal(btOff.bluetoothDevices[0].connected, false);
});

test('applyAudioSessionPatch updates matching PID volume clamped to 0..100 and formats uptime', () => {
  const audio: AudioState = {
    masterVolume: 70,
    muted: false,
    micMuted: false,
    activeDeviceId: 'dev-1',
    devices: [],
    sessions: [
      { pid: 101, name: 'Spotify', volume: 80, muted: false, icon: 'music' },
      { pid: 202, name: 'Chrome', volume: 50, muted: true, icon: 'globe' },
    ],
    inputDevices: [],
    selectedInputId: '',
  };

  const next = applyAudioSessionPatch(audio, 202, 135, false);
  assert.equal(next.sessions[1].volume, 100);
  assert.equal(next.sessions[1].muted, false);
  assert.equal(next.sessions[0].volume, 80);

  assert.equal(formatUptimeLabel(5430), '1ч 30м');
  assert.equal(formatUptimeLabel(420), '7м');
});

test('resolveLocale respects explicit language and falls back to Windows OS locale in system mode', () => {
  assert.equal(resolveLocale('en', 'ru-RU'), 'en');
  assert.equal(resolveLocale('ru', 'en-US'), 'ru');
  assert.equal(resolveLocale('system', 'en-US'), 'en');
  assert.equal(resolveLocale('system', 'ru-RU'), 'ru');
});

test('projectMediaPosition advances while playing, clamps to duration, and stays put when paused', () => {
  assert.equal(
    projectMediaPosition({ isPlaying: true, positionSec: 86, durationSec: 149 }, 4.5),
    90.5
  );
  assert.equal(
    projectMediaPosition({ isPlaying: true, positionSec: 145, durationSec: 149 }, 10),
    149
  );
  assert.equal(
    projectMediaPosition({ isPlaying: false, positionSec: 86, durationSec: 149 }, 12),
    86
  );
  assert.equal(
    projectMediaPosition({ isPlaying: true, positionSec: 15, durationSec: 0 }, 5),
    20
  );
});

test('filterInstalledApps prioritizes prefix matches and searches name and target', () => {
  const apps = [
    { id: '1', name: 'Telegram Desktop', target: 'C:\\Telegram.exe', kind: 'app' as const, source: 'start_menu' as const },
    { id: '2', name: 'Brave', target: 'C:\\Program Files\\Brave\\brave.exe', kind: 'app' as const, source: 'desktop' as const },
    { id: '3', name: 'Visual Studio Code', target: 'C:\\VSCode\\Code.exe', kind: 'app' as const, source: 'start_menu' as const },
    { id: '4', name: 'CodeBlocks', target: 'C:\\CB\\cb.exe', kind: 'app' as const, source: 'registry' as const },
  ];
  assert.equal(filterInstalledApps(apps, '').length, 4);
  const codeResults = filterInstalledApps(apps, 'code');
  assert.deepEqual(
    codeResults.map((a) => a.name),
    ['CodeBlocks', 'Visual Studio Code']
  );
  assert.equal(filterInstalledApps(apps, 'brave')[0].name, 'Brave');
});

test('inferShortcutIconKey selects matching icons for apps, folders, and URLs', () => {
  assert.equal(inferShortcutIconKey('Projects', 'C:\\Projects', 'folder'), 'folder');
  assert.equal(inferShortcutIconKey('Google', 'https://google.com', 'url'), 'url');
  assert.equal(inferShortcutIconKey('Windows Terminal', 'wt.exe', 'app'), 'terminal');
  assert.equal(inferShortcutIconKey('VS Code', 'C:\\Code.exe', 'app'), 'code');
  assert.equal(inferShortcutIconKey('LuminaGlass', 'C:\\LuminaGlass.exe', 'app'), 'app');
});

test('classifyWallpaperExtension identifies static pictures, live videos, and unsupported files', () => {
  assert.equal(classifyWallpaperExtension('sunset.JPG'), 'picture');
  assert.equal(classifyWallpaperExtension('abstract.webp'), 'picture');
  assert.equal(classifyWallpaperExtension('bg.bmp'), 'picture');
  assert.equal(classifyWallpaperExtension('aurora.mp4'), 'live');
  assert.equal(classifyWallpaperExtension('cyber.WEBM'), 'live');
  assert.equal(classifyWallpaperExtension('notes.txt'), null);
  assert.equal(classifyWallpaperExtension('archive.zip'), null);
});

test('filterWallpapers filters by kind and search query', () => {
  const items: WallpaperItem[] = [
    {
      id: 'w1',
      name: 'Neon Night',
      fileName: 'Neon Night.mp4',
      path: 'C:\\Wallpapers\\Neon Night.mp4',
      kind: 'live',
      ext: 'MP4',
      sizeBytes: 12_000_000,
      modifiedAt: 200,
      thumbUrl: '/api/wallpaper/thumb/w1',
      mediaUrl: '/api/wallpaper/media/w1',
    },
    {
      id: 'w2',
      name: 'Alpine Ridge',
      fileName: 'Alpine Ridge.webp',
      path: 'C:\\Wallpapers\\Alpine Ridge.webp',
      kind: 'picture',
      ext: 'WEBP',
      sizeBytes: 2_000_000,
      modifiedAt: 100,
      thumbUrl: '/api/wallpaper/thumb/w2',
      mediaUrl: '/api/wallpaper/media/w2',
    },
  ];
  assert.equal(filterWallpapers(items, 'all', '').length, 2);
  assert.deepEqual(
    filterWallpapers(items, 'live', '').map((i) => i.id),
    ['w1']
  );
  assert.deepEqual(
    filterWallpapers(items, 'all', 'webp').map((i) => i.id),
    ['w2']
  );
  assert.deepEqual(
    filterWallpapers(items, 'picture', 'neon').map((i) => i.id),
    []
  );
});

test('computeAccordionCardMetrics compresses card width monotonically across distance breakpoints', () => {
  const m0 = computeAccordionCardMetrics(0);
  const mHalf = computeAccordionCardMetrics(0.5);
  const m1 = computeAccordionCardMetrics(1);
  const m2 = computeAccordionCardMetrics(2);
  const m3 = computeAccordionCardMetrics(3);
  const m6 = computeAccordionCardMetrics(6);

  assert.equal(m0.width, 460);
  assert.equal(m0.height, 270);
  assert.equal(m0.brightness, 1);

  assert.equal(m1.width, 160);
  assert.equal(m2.width, 64);
  assert.equal(m3.width, 38);
  assert.equal(m6.width, 38);

  assert.ok(mHalf.width < m0.width && mHalf.width > m1.width);
  assert.equal(Math.round(mHalf.width), 310);
});

test('computeAccordionLayout centers active card, preserves exact gaps, and virtualizes large collections', () => {
  const layoutAt5 = computeAccordionLayout(320, 5, { gap: 10, overscan: 5 });
  assert.equal(layoutAt5.length, 11);
  assert.equal(layoutAt5[0].index, 0);
  assert.equal(layoutAt5[layoutAt5.length - 1].index, 10);

  const centerCard = layoutAt5.find((c) => c.index === 5)!;
  assert.ok(Math.abs(centerCard.centerX) < 1e-6);
  assert.equal(centerCard.width, 460);

  for (let i = 0; i < layoutAt5.length - 1; i++) {
    const rightEdge = layoutAt5[i].leftX + layoutAt5[i].width;
    const nextLeft = layoutAt5[i + 1].leftX;
    assert.ok(Math.abs(nextLeft - rightEdge - 10) < 1e-6);
  }

  // Sliding past the overscan boundary preserves relative spacing without jumps
  const beforeSlide = computeAccordionLayout(320, 5.49, { gap: 10, overscan: 5 }).find((c) => c.index === 5)!;
  const afterSlide = computeAccordionLayout(320, 5.51, { gap: 10, overscan: 5 }).find((c) => c.index === 5)!;
  assert.ok(Math.abs(beforeSlide.centerX - afterSlide.centerX) < 15);
});

test('snapCarouselIndex applies inertia safely and clamps bounds', () => {
  assert.equal(snapCarouselIndex(4.2, 0.1, 10), 4);
  assert.equal(snapCarouselIndex(4.6, 0.1, 10), 5);
  assert.equal(snapCarouselIndex(4.1, 8.0, 10), 5);
  assert.equal(snapCarouselIndex(9.4, 15.0, 10), 9);
  assert.equal(snapCarouselIndex(0.2, -12.0, 10), 0);
  assert.equal(snapCarouselIndex(0, 0, 0), 0);
});

test('mergeMissingHotkeys appends new defaults without overwriting user bindings', () => {
  const existing = [{ id: 'toggle_island', action: 'Toggle', keys: 'Ctrl+Alt+Z' }];
  const defaults = [
    { id: 'toggle_island', action: 'Default', keys: 'Ctrl+Alt+Space' },
    { id: 'wallpaper_picker', action: 'Сменить обои', keys: 'Ctrl+Alt+W' },
  ];
  const merged = mergeMissingHotkeys(existing, defaults);
  assert.deepEqual(merged, [
    { id: 'toggle_island', action: 'Toggle', keys: 'Ctrl+Alt+Z' },
    { id: 'wallpaper_picker', action: 'Сменить обои', keys: 'Ctrl+Alt+W' },
  ]);
});

test('classifyDragShiftFiles identifies image, pdf, mixed, and unknown selections', () => {
  const imgs = classifyDragShiftFiles(['C:\\Users\\demo\\a.PNG', 'C:\\Users\\demo\\b.webp']);
  assert.equal(imgs.category, 'image');
  assert.equal(imgs.suggestedPage, 'images');
  assert.deepEqual(imgs.extensions, ['png', 'webp']);

  const pdfs = classifyDragShiftFiles(['D:\\Docs\\contract.PDF']);
  assert.equal(pdfs.category, 'pdf');
  assert.equal(pdfs.suggestedPage, 'pdf');

  const mixed = classifyDragShiftFiles(['a.jpg', 'b.pdf']);
  assert.equal(mixed.category, 'mixed');

  const empty = classifyDragShiftFiles([]);
  assert.equal(empty.category, 'unknown');
  assert.equal(empty.suggestedPage, 'images');
});

test('getDragShiftSectorsForPage filters enabled actions by category and count', () => {
  const pdfSectorsOnPdf = getDragShiftSectorsForPage('pdf', 'pdf', 1);
  const split = pdfSectorsOnPdf.find((s) => s.id === 'pdf_split')!;
  const merge = pdfSectorsOnPdf.find((s) => s.id === 'pdf_merge')!;
  const imgToPdf = pdfSectorsOnPdf.find((s) => s.id === 'images_to_pdf')!;
  assert.equal(split.enabled, true);
  assert.equal(merge.enabled, false);
  assert.equal(imgToPdf.enabled, false);

  const imgSectorsOnPdf = getDragShiftSectorsForPage('images', 'pdf', 1);
  assert.equal(imgSectorsOnPdf.every((s) => !s.enabled), true);

  const pdfSectorsMulti = getDragShiftSectorsForPage('pdf', 'pdf', 2);
  assert.equal(pdfSectorsMulti.find((s) => s.id === 'pdf_merge')?.enabled, true);
});

test('hitTestRadialSector maps 6 radial sectors clockwise from top and respects center/outer bounds', () => {
  assert.equal(hitTestRadialSector(0, 0), -1);
  assert.equal(hitTestRadialSector(12, -15), -1);
  assert.equal(hitTestRadialSector(0, -195), -1);

  assert.equal(hitTestRadialSector(0, -90), 0);
  assert.equal(hitTestRadialSector(78, -45), 1);
  assert.equal(hitTestRadialSector(78, 45), 2);
  assert.equal(hitTestRadialSector(0, 90), 3);
  assert.equal(hitTestRadialSector(-78, 45), 4);
  assert.equal(hitTestRadialSector(-78, -45), 5);
});

test('formatBytesRu and formatFileSizeDelta format Russian sizes and compression savings', () => {
  assert.equal(formatBytesRu(512), '512 Б');
  assert.equal(formatBytesRu(480 * 1024), '480 КБ');
  assert.equal(formatFileSizeDelta(2.4 * 1024 * 1024, 480 * 1024), '2.4 МБ → 480 КБ (−80%)');
  assert.equal(formatFileSizeDelta(100 * 1024, 120 * 1024), '100 КБ → 120 КБ');
});

test('buildDragShiftPreviewResult builds realistic output name and size delta for image and PDF actions', () => {
  const compressed = buildDragShiftPreviewResult('compress', ['C:\\Demo\\photo.jpg'], [2_000_000]);
  assert.equal(compressed.outputName, 'photo_compressed.jpg');
  assert.equal(compressed.actionLabel, 'Сжатие');
  assert.ok(compressed.afterBytes < compressed.beforeBytes);

  const merged = buildDragShiftPreviewResult('pdf_merge', ['a.pdf', 'b.pdf'], [500_000, 700_000]);
  assert.equal(merged.outputName, 'a_merged.pdf');
  assert.equal(merged.inputCount, 2);
  assert.equal(merged.beforeBytes, 1_200_000);
});

test('extractNotePreview picks open tasks or strips HTML content safely', () => {
  const empty = extractNotePreview([]);
  assert.equal(empty.title, 'Заметки');
  assert.equal(empty.openTasks, 0);

  const folders = [
    {
      id: 'n1',
      name: 'Спринт',
      contentHtml: '<p>План <b>релиза</b></p>',
      tasks: [
        { id: 't1', text: 'Готово', done: true },
        { id: 't2', text: 'Фикс дока', done: false },
        { id: 't3', text: 'Тесты', done: false },
      ],
      updatedAt: 1000,
    },
  ];
  const preview = extractNotePreview(folders);
  assert.equal(preview.title, 'Спринт');
  assert.equal(preview.subtitle, 'Фикс дока (+1)');
  assert.equal(preview.openTasks, 2);
});

test('computeDockTimerRemaining and resolveNextDockWindowAction handle repeat click minimize', () => {
  const now = 1_000_000;
  assert.equal(
    computeDockTimerRemaining(
      { label: 'Фокус', totalSec: 1500, remainingSec: 1500, running: true, endTimeMs: now + 90_000 },
      now
    ),
    90
  );
  assert.equal(formatDockDuration(90), '01:30');

  const activeSingle = [
    { hwnd: 111, pid: 1, title: 'Chrome', exeName: 'chrome.exe', exePath: '', isActive: true, isMinimized: false },
  ];
  assert.deepEqual(resolveNextDockWindowAction(activeSingle), { action: 'minimize', targetHwnd: 111 });

  const inactiveSingle = [
    { hwnd: 111, pid: 1, title: 'Chrome', exeName: 'chrome.exe', exePath: '', isActive: false, isMinimized: true },
  ];
  assert.deepEqual(resolveNextDockWindowAction(inactiveSingle), { action: 'focus', targetHwnd: 111 });
});

test('dock widget helpers normalize, toggle, split by side, and reorder cleanly', () => {
  assert.equal(normalizeDockTheme('liquid'), 'liquid');
  assert.equal(normalizeDockTheme('white'), 'white');
  assert.equal(normalizeDockTheme('unknown'), 'midnight');

  assert.deepEqual(normalizeDockWidgets(undefined), DEFAULT_DOCK_WIDGETS);
  assert.deepEqual(normalizeDockWidgets(['media', 'invalid', 'media', 'clock']), ['media', 'clock']);

  const toggledOff = toggleDockWidget(['media', 'volume', 'clock'], 'volume');
  assert.deepEqual(toggledOff, ['media', 'clock']);
  const toggledOn = toggleDockWidget(toggledOff, 'battery');
  assert.deepEqual(toggledOn, ['media', 'clock', 'battery']);

  const split = splitDockWidgetsBySide(['media', 'clock', 'volume', 'notes', 'focus']);
  assert.deepEqual(split.left, ['media', 'volume', 'focus']);
  assert.deepEqual(split.right, ['clock', 'notes']);

  const moved = reorderDockWidget(['media', 'volume', 'focus', 'notes', 'clock'], 'volume', -1, 'left');
  assert.deepEqual(moved, ['volume', 'media', 'focus', 'notes', 'clock']);
});

test('computeYearProgressMetrics calculates leap/non-leap year completion accurately', () => {
  const jan1 = computeYearProgressMetrics(new Date(2026, 0, 1), 36);
  assert.equal(jan1.dayOfYear, 1);
  assert.equal(jan1.totalDays, 365);
  assert.equal(jan1.yearPct, 1);

  const dec6 = computeYearProgressMetrics(new Date(2026, 11, 6), 36);
  assert.equal(dec6.dayOfYear, 340);
  assert.equal(dec6.yearPct, 93);
  assert.ok(dec6.filledDots >= 32 && dec6.filledDots <= 35);
});


