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
  applySettingsPatch,
} from './pureLogic';
import type { IslandSettings } from '../types/island';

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
