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
} from './pureLogic';
import { resolveLocale } from '../i18n/translations';
import type { AudioState, IslandSettings, SystemControlsState } from '../types/island';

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


