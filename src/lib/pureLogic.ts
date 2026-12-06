import type {
  ActiveDownloadState,
  AudioState,
  DockThemeId,
  DockWidgetCategory,
  DockWidgetId,
  DockWindowItem,
  DragShiftActionId,
  DragShiftFileCategory,
  DragShiftPage,
  DragShiftResultPayload,
  DragShiftSectorSpec,
  HotkeyBinding,
  InstalledAppItem,
  IslandSettings,
  LivePillStateId,
  MediaTrackState,
  NoteFolder,
  SystemControlsState,
  SystemMetrics,
  TimerState,
  WallpaperItem,
  WallpaperKind,
} from '../types/island';

// Exact QWERTY <-> ЙЦУКЕН keyboard layout maps
const EN_TO_RU_MAP: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '/': '.',
  '`': 'ё', '~': 'Ё', '@': '"', '#': '№', '$': ';', '^': ':', '&': '?',
  Q: 'Й', W: 'Ц', E: 'У', R: 'К', T: 'Е', Y: 'Н', U: 'Г', I: 'Ш', O: 'Щ', P: 'З', '{': 'Х', '}': 'Ъ',
  A: 'Ф', S: 'Ы', D: 'В', F: 'А', G: 'П', H: 'Р', J: 'О', K: 'Л', L: 'Д', ':': 'Ж', '"': 'Э',
  Z: 'Я', X: 'Ч', C: 'С', V: 'М', B: 'И', N: 'Т', M: 'Ь', '<': 'Б', '>': 'Ю', '?': ',',
};

const RU_TO_EN_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EN_TO_RU_MAP)
    .filter(([k]) => k !== '/' && k !== '?')
    .map(([k, v]) => [v, k])
);
RU_TO_EN_MAP['.'] = '/';
RU_TO_EN_MAP[','] = '?';

export function switchKeyboardLayout(input: string): string {
  const cyrillicCount = (input.match(/[а-яёА-ЯЁ]/g) || []).length;
  const latinCount = (input.match(/[a-zA-Z]/g) || []).length;
  const map = cyrillicCount > latinCount ? RU_TO_EN_MAP : EN_TO_RU_MAP;
  return Array.from(input)
    .map((ch) => map[ch] ?? ch)
    .join('');
}

const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'Yo', Ж: 'Zh', З: 'Z', И: 'I', Й: 'Y',
  К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', У: 'U', Ф: 'F',
  Х: 'Kh', Ц: 'Ts', Ч: 'Ch', Ш: 'Sh', Щ: 'Shch', Ъ: '', Ы: 'Y', Ь: '', Э: 'E', Ю: 'Yu', Я: 'Ya',
};

export function transliterateRuToLat(input: string): string {
  return Array.from(input)
    .map((ch) => TRANSLIT_MAP[ch] ?? ch)
    .join('');
}

export function transformTextCase(
  input: string,
  mode: 'upper' | 'lower' | 'title' | 'sentence'
): string {
  switch (mode) {
    case 'upper':
      return input.toUpperCase();
    case 'lower':
      return input.toLowerCase();
    case 'title':
      return input
        .toLowerCase()
        .replace(/(^|\s)([a-zа-яё])/gi, (_, sep: string, ch: string) => sep + ch.toUpperCase());
    case 'sentence':
      return input
        .toLowerCase()
        .replace(/(^\s*|[.!?]\s+)([a-zа-яё])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  }
}

export function cleanExtraSpaces(input: string): string {
  return input
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function removeLineBreaks(input: string): string {
  return input.replace(/[\r\n]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

export function formatJsonText(input: string, pretty: boolean): { ok: boolean; value: string } {
  try {
    const parsed = JSON.parse(input);
    return { ok: true, value: pretty ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed) };
  } catch {
    return { ok: false, value: input };
  }
}

export function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function decodeBase64Utf8(input: string): { ok: boolean; value: string } {
  try {
    const binary = atob(input.trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { ok: true, value: new TextDecoder().decode(bytes) };
  } catch {
    return { ok: false, value: input };
  }
}

export function getTextStats(input: string) {
  const chars = input.length;
  const noSpaces = input.replace(/\s/g, '').length;
  const words = input.trim() ? input.trim().split(/\s+/).length : 0;
  const lines = input ? input.split(/\r?\n/).length : 0;
  return { chars, noSpaces, words, lines };
}

export interface ParsedReminder {
  cleanText: string;
  dueAt: number;
  repeatRule: 'none' | 'daily' | 'weekdays' | 'weekly';
}

export function parseNaturalReminder(phrase: string, nowMs: number = Date.now()): ParsedReminder {
  const raw = phrase.trim();
  const base = new Date(nowMs);
  let repeatRule: ParsedReminder['repeatRule'] = 'none';
  let working = raw;

  // Detect repeat rules
  if (/каждый день|daily|every day/i.test(working)) {
    repeatRule = 'daily';
    working = working.replace(/каждый день|daily|every day/gi, '');
  } else if (/по будням|weekdays/i.test(working)) {
    repeatRule = 'weekdays';
    working = working.replace(/по будням|weekdays/gi, '');
  }

  // Relative minutes/hours: "через 20 минут", "через 2 часа", "in 15m", "in 2 hours"
  const relRu = working.match(/через\s+(\d+)\s*(мин(?:ут[уы]?)?|м|час(?:а|ов)?|ч)/i);
  const relEn = working.match(/\bin\s+(\d+)\s*(min(?:utes?)?|m|hours?|hrs?|h)\b/i);
  if (relRu) {
    const val = parseInt(relRu[1], 10);
    const unit = relRu[2].toLowerCase();
    const ms = unit.startsWith('ч') ? val * 3600_000 : val * 60_000;
    const cleanText = working.replace(relRu[0], '').replace(/\s+/g, ' ').trim() || raw;
    return { cleanText, dueAt: nowMs + ms, repeatRule };
  }
  if (relEn) {
    const val = parseInt(relEn[1], 10);
    const unit = relEn[2].toLowerCase();
    const ms = unit.startsWith('h') ? val * 3600_000 : val * 60_000;
    const cleanText = working.replace(relEn[0], '').replace(/\s+/g, ' ').trim() || raw;
    return { cleanText, dueAt: nowMs + ms, repeatRule };
  }

  let dayOffset = 0;
  if (/послезавтра|day after tomorrow/i.test(working)) {
    dayOffset = 2;
    working = working.replace(/послезавтра|day after tomorrow/gi, '');
  } else if (/завтра|tomorrow/i.test(working)) {
    dayOffset = 1;
    working = working.replace(/завтра|tomorrow/gi, '');
  } else if (/сегодня|today/i.test(working)) {
    working = working.replace(/сегодня|today/gi, '');
  }

  const target = new Date(base);
  target.setSeconds(0, 0);
  target.setDate(target.getDate() + dayOffset);

  // Explicit time: "в 18:30", "в 9", "at 9am", "at 16:45", "18:30"
  const timeMatch = working.match(/(?:(?:^|\s)(?:в|at)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (timeMatch) {
    let hour = parseInt(timeMatch[1], 10);
    const minute = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const ampm = timeMatch[3]?.toLowerCase();
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      target.setHours(hour, minute, 0, 0);
      if (dayOffset === 0 && target.getTime() <= nowMs) {
        target.setDate(target.getDate() + 1);
      }
      working = working.replace(timeMatch[0], '');
      const cleanText = working.replace(/\s+/g, ' ').trim() || raw;
      return { cleanText, dueAt: target.getTime(), repeatRule };
    }
  }

  // Default: +30 min if no explicit time parsed
  if (dayOffset > 0) {
    target.setHours(9, 0, 0, 0);
    return { cleanText: working.replace(/\s+/g, ' ').trim() || raw, dueAt: target.getTime(), repeatRule };
  }
  return { cleanText: raw, dueAt: nowMs + 30 * 60_000, repeatRule };
}

export function evaluateSafeMath(expr: string): number | null {
  const cleaned = expr.replace(/^=\s*/, '').replace(/,/g, '.').trim();
  if (!cleaned || !/^[0-9+\-*/().%\s]+$/.test(cleaned)) return null;
  try {
    const fn = new Function(`"use strict"; return (${cleaned});`);
    const result = fn();
    if (typeof result === 'number' && Number.isFinite(result)) {
      return Math.round(result * 1_000_000) / 1_000_000;
    }
    return null;
  } catch {
    return null;
  }
}

export interface CommandParseResult {
  kind: 'math' | 'timer' | 'brightness' | 'system' | 'qr' | 'search';
  value?: string;
  numberValue?: number;
  label?: string;
}

export function parseCommandInput(rawInput: string): CommandParseResult {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('=')) {
    const mathVal = evaluateSafeMath(trimmed);
    if (mathVal !== null) return { kind: 'math', numberValue: mathVal, value: String(mathVal) };
  }
  const directMath = evaluateSafeMath(trimmed);
  if (directMath !== null && /[+\-*/]/.test(trimmed)) {
    return { kind: 'math', numberValue: directMath, value: String(directMath) };
  }

  const timerMatch = trimmed.match(/^(?:timer|таймер)\s+(\d+)\s*(?:m|min|мин|м|s|sec|сек)?(?:\s+(.+))?$/i);
  if (timerMatch) {
    const mins = parseInt(timerMatch[1], 10);
    const label = timerMatch[2]?.trim() || 'Таймер';
    return { kind: 'timer', numberValue: mins * 60, label };
  }

  const brightMatch = trimmed.match(/^(?:brightness|яркость)\s+(\d{1,3})$/i);
  if (brightMatch) {
    const pct = Math.max(0, Math.min(100, parseInt(brightMatch[1], 10)));
    return { kind: 'brightness', numberValue: pct };
  }

  const qrMatch = trimmed.match(/^qr\s+(.+)$/i);
  if (qrMatch) {
    return { kind: 'qr', value: qrMatch[1].trim() };
  }

  const lower = trimmed.toLowerCase();
  if (['wifi', 'bluetooth', 'theme', 'тема', 'lock', 'заблокировать'].includes(lower)) {
    return { kind: 'system', value: lower };
  }

  return { kind: 'search', value: trimmed };
}

export function resolveActivePillState(params: {
  settings: IslandSettings;
  voiceRecording: boolean;
  screenRecording: boolean;
  download: ActiveDownloadState;
  timer: TimerState;
  metrics: SystemMetrics;
  media: MediaTrackState | null;
  shelfCount: number;
}): LivePillStateId {
  const { settings, voiceRecording, screenRecording, download, timer, metrics, media, shelfCount } = params;
  const ev = settings.liveEvents;

  if (voiceRecording && ev.voice_to_text) return 'voice_to_text';
  if (screenRecording && ev.screen_record) return 'screen_record';
  if (download.active && ev.download) return 'download';
  if (timer.running && timer.remainingSec > 0 && ev.timer) return 'timer';
  if ((metrics.micInUse || metrics.camInUse) && ev.privacy_mic_cam) return 'privacy_mic_cam';
  if (media?.isPlaying && ev.music) return 'music';
  if (shelfCount > 0 && ev.shelf_files) return 'shelf_files';
  if (settings.holidayMode !== 'off' && ev.holiday) return 'holiday';
  if (settings.character !== 'liquid' && settings.character !== 'none' && ev.character) return 'character';
  if (ev.system_load) return 'system_load';
  if (ev.clock_battery) return 'clock_battery';
  return 'liquid_default';
}

export function mergeUniqueById<T extends { id: string }>(incoming: T[], existing: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of incoming) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  for (const item of existing) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export interface IslandRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function computeIslandHitAndPull(params: {
  clientX: number;
  clientY: number;
  rect: IslandRect;
  expanded: boolean;
  scalePct: number;
  earWidth: number;
  hitMargin?: number;
}): {
  insideBody: boolean;
  pullActive: boolean;
  pullStrength: number;
  pullLocalX: number;
} {
  const { clientX, clientY, rect, expanded, scalePct, earWidth, hitMargin = 12 } = params;
  const scale = Math.max(0.5, scalePct / 100);
  const insideBody =
    clientX >= rect.left - hitMargin &&
    clientX <= rect.right + hitMargin &&
    clientY >= -2 &&
    clientY <= rect.bottom + hitMargin;

  // Magnetic pull toward cursor from below (strongest on collapsed pill, subtle near bottom edge when expanded)
  const reachY = expanded ? 36 : 82;
  const reachX = expanded ? 28 : 74;
  const inHorizZone = clientX >= rect.left - reachX && clientX <= rect.right + reachX;
  const inVertZone = clientY >= -2 && clientY <= rect.bottom + reachY;

  if (!inHorizZone || !inVertZone || rect.width <= 0) {
    return {
      insideBody,
      pullActive: false,
      pullStrength: 0,
      pullLocalX: rect.width / (2 * scale) + earWidth,
    };
  }

  const distBelow = Math.max(0, clientY - rect.bottom);
  const vFactor = Math.max(0, 1 - distBelow / reachY);
  const horizOverflow =
    clientX < rect.left
      ? rect.left - clientX
      : clientX > rect.right
        ? clientX - rect.right
        : 0;
  const hFactor = Math.max(0, 1 - horizOverflow / reachX);
  const rawStrength = Math.pow(vFactor, 1.15) * hFactor * (expanded ? 0.35 : 1);
  const clampedLocalBodyX = Math.max(0, Math.min(rect.width / scale, (clientX - rect.left) / scale));

  return {
    insideBody,
    pullActive: rawStrength > 0.02,
    pullStrength: rawStrength,
    pullLocalX: earWidth + clampedLocalBodyX,
  };
}

export function shouldHoverOpenIsland(params: {
  insideBody: boolean;
  expanded: boolean;
  throughMode: boolean;
  modalOpen: boolean;
  hasActiveCard: boolean;
}): boolean {
  return (
    params.insideBody &&
    !params.expanded &&
    !params.throughMode &&
    !params.modalOpen &&
    !params.hasActiveCard
  );
}

export function shouldScheduleAutoCloseOnDomLeave(params: {
  isTauri: boolean;
  expanded: boolean;
  pinned: boolean;
  modalOpen: boolean;
  islandHidden: boolean;
}): boolean {
  if (params.isTauri) return false;
  return params.expanded && !params.pinned && !params.modalOpen && !params.islandHidden;
}

export function shallowEqualMetrics(a: SystemMetrics, b: SystemMetrics): boolean {
  return (
    a.cpuPct === b.cpuPct &&
    a.ramPct === b.ramPct &&
    a.ramUsedGb === b.ramUsedGb &&
    a.gpuPct === b.gpuPct &&
    a.netDownMbps === b.netDownMbps &&
    a.netUpKbps === b.netUpKbps &&
    a.batteryPct === b.batteryPct &&
    a.batteryStatus === b.batteryStatus &&
    a.headphoneName === b.headphoneName &&
    a.headphonePct === b.headphonePct &&
    a.micInUse === b.micInUse &&
    a.camInUse === b.camInUse
  );
}

export function shallowEqualMedia(a: MediaTrackState, b: MediaTrackState): boolean {
  return (
    a.id === b.id &&
    a.sourceApp === b.sourceApp &&
    a.title === b.title &&
    a.artist === b.artist &&
    a.coverUrl === b.coverUrl &&
    a.accentColor === b.accentColor &&
    a.isPlaying === b.isPlaying &&
    a.positionSec === b.positionSec &&
    a.durationSec === b.durationSec &&
    a.volume === b.volume
  );
}

export function applySettingsPatch(
  current: IslandSettings,
  patch: Partial<IslandSettings>
): IslandSettings {
  return {
    ...current,
    ...patch,
    autoStart: typeof patch.autoStart === 'boolean' ? patch.autoStart : Boolean(current.autoStart),
    liveEvents: patch.liveEvents
      ? { ...current.liveEvents, ...patch.liveEvents }
      : current.liveEvents,
    ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
    stt: patch.stt ? { ...current.stt, ...patch.stt } : current.stt,
  };
}

export function computePhysicalSelectionRect(
  rect: { left: number; top: number; width: number; height: number },
  origin: { x: number; y: number },
  scale: number
): { x: number; y: number; width: number; height: number } {
  const safeScale = scale > 0 ? scale : 1;
  return {
    x: origin.x + Math.round(rect.left * safeScale),
    y: origin.y + Math.round(rect.top * safeScale),
    width: Math.max(4, Math.round(rect.width * safeScale)),
    height: Math.max(4, Math.round(rect.height * safeScale)),
  };
}

export function applyControlsOptimisticPatch(
  current: SystemControlsState,
  patch: Partial<SystemControlsState>
): SystemControlsState {
  const next: SystemControlsState = {
    ...current,
    ...patch,
  };
  if (patch.wifiEnabled === false) {
    next.wifiSsid = '';
    next.wifiNetworks = current.wifiNetworks.map((n) => ({ ...n, connected: false }));
  }
  if (patch.bluetoothEnabled === false) {
    next.bluetoothDevices = current.bluetoothDevices.map((d) => ({ ...d, connected: false }));
  }
  return next;
}

export function applyAudioSessionPatch(
  current: AudioState,
  pid: number,
  volume: number,
  muted?: boolean
): AudioState {
  const clamped = Math.max(0, Math.min(100, Math.round(volume)));
  return {
    ...current,
    sessions: current.sessions.map((s) =>
      s.pid === pid
        ? {
            ...s,
            volume: clamped,
            muted: muted !== undefined ? muted : s.muted,
          }
        : s
    ),
  };
}

export function formatUptimeLabel(uptimeSec: number): string {
  const safe = Math.max(0, Math.floor(uptimeSec));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) return `${hours}ч ${mins}м`;
  return `${mins}м`;
}

export function projectMediaPosition(
  track: Pick<MediaTrackState, 'isPlaying' | 'positionSec' | 'durationSec'>,
  elapsedSec: number
): number {
  const base = Math.max(0, Number.isFinite(track.positionSec) ? track.positionSec : 0);
  const dur = Math.max(0, Number.isFinite(track.durationSec) ? track.durationSec : 0);
  const dt = track.isPlaying && Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const projected = base + dt;
  return dur > 0 ? Math.min(dur, projected) : projected;
}

export function filterInstalledApps(apps: InstalledAppItem[], query: string): InstalledAppItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return apps;
  const prefixMatches: InstalledAppItem[] = [];
  const otherMatches: InstalledAppItem[] = [];
  for (const app of apps) {
    const nameL = app.name.toLowerCase();
    const targetL = app.target.toLowerCase();
    if (nameL.startsWith(q)) {
      prefixMatches.push(app);
    } else if (nameL.includes(q) || targetL.includes(q)) {
      otherMatches.push(app);
    }
  }
  return [...prefixMatches, ...otherMatches];
}

export function inferShortcutIconKey(
  name: string,
  target: string,
  kind: 'app' | 'folder' | 'url'
): string {
  if (kind === 'folder') return 'folder';
  if (kind === 'url') return 'url';
  const hay = `${name} ${target}`.toLowerCase();
  if (/(terminal|powershell|cmd|wt\.exe|bash|команд)/.test(hay)) return 'terminal';
  if (/(code|vscode|idea|studio|pycharm|sublime|notepad\+\+|git)/.test(hay)) return 'code';
  if (/(notepad|блокнот|word|docs|obsidian|notion)/.test(hay)) return 'notepad';
  if (/(taskmgr|диспетчер|monitor|afterburner|hwinfo)/.test(hay)) return 'monitor';
  if (/(zoom|discord|telegram|slack|teams|skype|meet)/.test(hay)) return 'zoom';
  if (/(rdp|mstsc|anydesk|teamviewer|parsec)/.test(hay)) return 'rdp';
  if (/(folder|explorer|проводник)/.test(hay)) return 'folder';
  if (/(chrome|brave|firefox|edge|opera|yandex|browser)/.test(hay)) return 'url';
  return 'app';
}

export function classifyWallpaperExtension(extOrFile: string): WallpaperKind | null {
  const cleaned = extOrFile.trim().toLowerCase();
  const dotIdx = cleaned.lastIndexOf('.');
  const ext = dotIdx >= 0 ? cleaned.slice(dotIdx + 1) : cleaned;
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp' || ext === 'bmp') {
    return 'picture';
  }
  if (ext === 'mp4' || ext === 'webm') {
    return 'live';
  }
  return null;
}

export function filterWallpapers(
  items: WallpaperItem[],
  kindFilter: 'all' | WallpaperKind,
  query: string
): WallpaperItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.fileName.toLowerCase().includes(q) ||
      item.ext.toLowerCase().includes(q)
    );
  });
}

export interface AccordionCardMetrics {
  width: number;
  height: number;
  brightness: number;
  borderOpacity: number;
}

export interface AccordionCardLayout extends AccordionCardMetrics {
  index: number;
  centerX: number;
  leftX: number;
  distance: number;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function computeAccordionCardMetrics(distance: number, scale = 1): AccordionCardMetrics {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const s = Math.max(0.45, Math.min(1.4, Number.isFinite(scale) ? scale : 1));

  let width: number;
  let height: number;
  let brightness: number;
  let borderOpacity: number;

  if (d <= 1) {
    width = lerpNum(460, 160, d);
    height = lerpNum(270, 262, d);
    brightness = lerpNum(1.0, 0.78, d);
    borderOpacity = lerpNum(0.45, 0.14, d);
  } else if (d <= 2) {
    const t = d - 1;
    width = lerpNum(160, 64, t);
    height = lerpNum(262, 256, t);
    brightness = lerpNum(0.78, 0.58, t);
    borderOpacity = lerpNum(0.14, 0.1, t);
  } else if (d <= 3) {
    const t = d - 2;
    width = lerpNum(64, 38, t);
    height = lerpNum(256, 252, t);
    brightness = lerpNum(0.58, 0.44, t);
    borderOpacity = lerpNum(0.1, 0.08, t);
  } else {
    width = 38;
    height = 252;
    brightness = 0.44;
    borderOpacity = 0.08;
  }

  return {
    width: width * s,
    height: height * s,
    brightness,
    borderOpacity,
  };
}

export function computeAccordionLayout(
  count: number,
  scrollPos: number,
  options?: { gap?: number; overscan?: number; scale?: number }
): AccordionCardLayout[] {
  if (count <= 0) return [];
  const gap = options?.gap ?? 10;
  const overscan = Math.max(2, Math.floor(options?.overscan ?? 5));
  const scale = options?.scale ?? 1;
  const clampedPos = Math.max(0, Math.min(count - 1, Number.isFinite(scrollPos) ? scrollPos : 0));

  const roundCenter = Math.round(clampedPos);
  const start = Math.max(0, roundCenter - overscan);
  const end = Math.min(count - 1, roundCenter + overscan);

  const i0 = Math.floor(clampedPos);
  const i1 = Math.min(count - 1, i0 + 1);
  const frac = clampedPos - i0;

  const rawCards: Array<AccordionCardMetrics & { index: number; distance: number; rawCenter: number }> = [];
  let cursor = 0;
  for (let i = start; i <= end; i++) {
    const distance = Math.abs(i - clampedPos);
    const metrics = computeAccordionCardMetrics(distance, scale);
    const rawCenter = cursor + metrics.width / 2;
    rawCards.push({ index: i, distance, rawCenter, ...metrics });
    cursor += metrics.width + gap;
  }

  const c0 = rawCards[i0 - start]?.rawCenter ?? 0;
  const c1 = rawCards[i1 - start]?.rawCenter ?? c0;
  const anchorX = lerpNum(c0, c1, frac);

  return rawCards.map((card) => {
    const centerX = card.rawCenter - anchorX;
    return {
      index: card.index,
      centerX,
      leftX: centerX - card.width / 2,
      width: card.width,
      height: card.height,
      distance: card.distance,
      brightness: card.brightness,
      borderOpacity: card.borderOpacity,
    };
  });
}

export function snapCarouselIndex(
  scrollPos: number,
  velocityItemsPerSec: number,
  count: number
): number {
  if (count <= 0) return 0;
  const safePos = Math.max(0, Math.min(count - 1, Number.isFinite(scrollPos) ? scrollPos : 0));
  const safeVel = Number.isFinite(velocityItemsPerSec) ? velocityItemsPerSec : 0;
  const inertia = Math.abs(safeVel) < 0.35 ? 0 : Math.max(-2.5, Math.min(2.5, safeVel * 0.14));
  return Math.max(0, Math.min(count - 1, Math.round(safePos + inertia)));
}

export function mergeMissingHotkeys(
  existing: HotkeyBinding[] | undefined,
  defaults: HotkeyBinding[]
): HotkeyBinding[] {
  const base = Array.isArray(existing) ? existing : [];
  const seen = new Set(base.map((h) => h.id));
  const missing = defaults.filter((d) => !seen.has(d.id));
  return missing.length > 0 ? [...base, ...missing] : base;
}

const DRAGSHIFT_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'ico']);

export interface DragShiftFileClassification {
  category: DragShiftFileCategory;
  suggestedPage: DragShiftPage;
  extensions: string[];
  count: number;
}

export function classifyDragShiftFiles(paths: string[]): DragShiftFileClassification {
  if (!Array.isArray(paths) || paths.length === 0) {
    return { category: 'unknown', suggestedPage: 'images', extensions: [], count: 0 };
  }
  const exts: string[] = [];
  let imgCount = 0;
  let pdfCount = 0;
  let otherCount = 0;

  for (const raw of paths) {
    const clean = raw.trim();
    const dot = clean.lastIndexOf('.');
    const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
    const ext = dot > slash && dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
    if (ext && !exts.includes(ext)) exts.push(ext);
    if (DRAGSHIFT_IMAGE_EXTS.has(ext)) {
      imgCount += 1;
    } else if (ext === 'pdf') {
      pdfCount += 1;
    } else {
      otherCount += 1;
    }
  }

  let category: DragShiftFileCategory = 'unknown';
  if (imgCount > 0 && pdfCount === 0 && otherCount === 0) {
    category = 'image';
  } else if (pdfCount > 0 && imgCount === 0 && otherCount === 0) {
    category = 'pdf';
  } else if (imgCount > 0 || pdfCount > 0) {
    category = 'mixed';
  }

  const suggestedPage: DragShiftPage = category === 'pdf' ? 'pdf' : 'images';
  return {
    category,
    suggestedPage,
    extensions: exts,
    count: paths.length,
  };
}

export function getDragShiftSectorsForPage(
  page: DragShiftPage,
  category: DragShiftFileCategory = 'unknown',
  fileCount = 0
): DragShiftSectorSpec[] {
  const allowImages = category === 'image' || category === 'mixed' || category === 'unknown';
  const allowPdf = category === 'pdf' || category === 'mixed' || category === 'unknown';
  const allowMerge = allowPdf && (fileCount === 0 || fileCount >= 2 || category === 'unknown');

  if (page === 'images') {
    return [
      { id: 'to_jpg', label: 'В JPG', badge: 'JPG', accent: '#6E87FF', enabled: allowImages },
      { id: 'to_png', label: 'В PNG', badge: 'PNG', accent: '#38BDF8', enabled: allowImages },
      { id: 'to_webp', label: 'В WEBP', badge: 'WEBP', accent: '#22C55E', enabled: allowImages },
      { id: 'compress', label: 'Сжать', badge: '−%', accent: '#F59E0B', enabled: allowImages },
      { id: 'resize_50', label: 'Размер 50%', badge: '50%', accent: '#A855F7', enabled: allowImages },
      { id: 'strip_exif', label: 'Без EXIF', badge: 'EXIF', accent: '#EC4899', enabled: allowImages },
    ];
  }

  return [
    { id: 'images_to_pdf', label: 'Фото → PDF', badge: 'PDF', accent: '#6E87FF', enabled: allowImages },
    { id: 'pdf_merge', label: 'Склеить PDF', badge: '+PDF', accent: '#22C55E', enabled: allowMerge },
    { id: 'pdf_split', label: 'Разбить PDF', badge: '1..N', accent: '#38BDF8', enabled: allowPdf },
    { id: 'pdf_rotate_90', label: 'Поворот 90°', badge: '90°', accent: '#F59E0B', enabled: allowPdf },
    { id: 'to_ico', label: 'Иконка ICO', badge: 'ICO', accent: '#A855F7', enabled: allowImages },
    { id: 'resize_1920', label: 'До 1920px', badge: '1920', accent: '#EC4899', enabled: allowImages },
  ];
}

export function getDragShiftActionLabel(action: DragShiftActionId): string {
  switch (action) {
    case 'to_jpg':
      return 'Конвертация в JPG';
    case 'to_png':
      return 'Конвертация в PNG';
    case 'to_webp':
      return 'Конвертация в WEBP';
    case 'to_ico':
      return 'Иконка ICO';
    case 'compress':
      return 'Сжатие';
    case 'resize_50':
      return 'Уменьшение 50%';
    case 'resize_1920':
      return 'Ресайз до 1920px';
    case 'strip_exif':
      return 'Очистка EXIF';
    case 'images_to_pdf':
      return 'Сборка PDF';
    case 'pdf_merge':
      return 'Склейка PDF';
    case 'pdf_split':
      return 'Разбиение PDF';
    case 'pdf_rotate_90':
      return 'Поворот PDF 90°';
  }
}

export function hitTestRadialSector(
  dx: number,
  dy: number,
  sectorCount = 6,
  innerRadius = 40,
  outerRadius = 168
): number {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || sectorCount <= 0) return -1;
  const dist = Math.hypot(dx, dy);
  if (dist < innerRadius || dist > outerRadius) return -1;
  const stepDeg = 360 / sectorCount;
  const angleDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const shifted = (((angleDeg + stepDeg / 2) % 360) + 360) % 360;
  return Math.floor(shifted / stepDeg) % sectorCount;
}

export function formatBytesRu(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${Math.round(safe)} Б`;
  if (safe < 1024 * 1024) return `${Math.round(safe / 1024)} КБ`;
  return `${(safe / (1024 * 1024)).toFixed(1)} МБ`;
}

export function formatFileSizeDelta(beforeBytes: number, afterBytes: number): string {
  const beforeStr = formatBytesRu(beforeBytes);
  const afterStr = formatBytesRu(afterBytes);
  if (beforeBytes > 0 && afterBytes >= 0 && afterBytes < beforeBytes) {
    const pct = Math.round(((beforeBytes - afterBytes) / beforeBytes) * 100);
    if (pct >= 2) {
      return `${beforeStr} → ${afterStr} (−${pct}%)`;
    }
  }
  return `${beforeStr} → ${afterStr}`;
}

export function buildDragShiftPreviewResult(
  action: DragShiftActionId,
  files: string[],
  fileSizes?: number[]
): DragShiftResultPayload {
  const cleanFiles = files.map((f) => f.trim()).filter(Boolean);
  const first = cleanFiles[0] || 'sample_image.png';
  const baseName = first.split(/[\\/]/).pop() || 'sample_image.png';
  const dot = baseName.lastIndexOf('.');
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const origExt = dot > 0 ? baseName.slice(dot + 1).toLowerCase() : 'png';

  const defaultPerFile = action.startsWith('pdf_') ? 1_450_000 : 1_840_000;
  const beforeBytes =
    Array.isArray(fileSizes) && fileSizes.length > 0
      ? Math.max(1024, fileSizes.reduce((acc, s) => acc + Math.max(0, s || 0), 0))
      : Math.max(1, cleanFiles.length) * defaultPerFile;

  const ratioMap: Record<DragShiftActionId, number> = {
    to_jpg: 0.34,
    to_png: 0.92,
    to_webp: 0.24,
    to_ico: 0.08,
    compress: 0.31,
    resize_50: 0.38,
    resize_1920: 0.56,
    strip_exif: 0.89,
    images_to_pdf: 0.72,
    pdf_merge: 0.95,
    pdf_split: 1.0,
    pdf_rotate_90: 1.0,
  };
  const afterBytes = Math.max(1024, Math.round(beforeBytes * (ratioMap[action] ?? 0.6)));

  let outputName = `${stem}.${origExt}`;
  switch (action) {
    case 'to_jpg':
      outputName = `${stem}.jpg`;
      break;
    case 'to_png':
      outputName = `${stem}.png`;
      break;
    case 'to_webp':
      outputName = `${stem}.webp`;
      break;
    case 'to_ico':
      outputName = `${stem}.ico`;
      break;
    case 'compress':
      outputName = `${stem}_compressed.${origExt === 'png' || origExt === 'webp' ? origExt : 'jpg'}`;
      break;
    case 'resize_50':
      outputName = `${stem}_50pct.${origExt}`;
      break;
    case 'resize_1920':
      outputName = `${stem}_1920px.${origExt}`;
      break;
    case 'strip_exif':
      outputName = `${stem}_clean.${origExt}`;
      break;
    case 'images_to_pdf':
      outputName = cleanFiles.length > 1 ? `${stem}_bundle.pdf` : `${stem}.pdf`;
      break;
    case 'pdf_merge':
      outputName = `${stem}_merged.pdf`;
      break;
    case 'pdf_split':
      outputName = `${Math.max(cleanFiles.length * 4, 4)} стр. в папке`;
      break;
    case 'pdf_rotate_90':
      outputName = `${stem}_rotated.pdf`;
      break;
  }

  const folderPath = 'C:\\Users\\Demo\\Desktop';
  const outputPath = `${folderPath}\\${outputName}`;
  return {
    action,
    actionLabel: getDragShiftActionLabel(action),
    outputPath,
    outputName,
    createdPaths: [outputPath],
    inputCount: Math.max(1, cleanFiles.length),
    beforeBytes,
    afterBytes,
    folderPath,
  };
}

export function extractNotePreview(folders: NoteFolder[]): {
  title: string;
  subtitle: string;
  openTasks: number;
  totalTasks: number;
} {
  if (!Array.isArray(folders) || folders.length === 0) {
    return { title: 'Заметки', subtitle: 'Нет записей', openTasks: 0, totalTasks: 0 };
  }
  const active = folders.find((f) => f.tasks.some((t) => !t.done)) || folders[0];
  const totalTasks = active.tasks.length;
  const openTasks = active.tasks.filter((t) => !t.done).length;
  const firstOpenTask = active.tasks.find((t) => !t.done)?.text?.trim();
  const plainHtml = (active.contentHtml || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let subtitle = 'Пусто';
  if (firstOpenTask) {
    subtitle = openTasks > 1 ? `${firstOpenTask} (+${openTasks - 1})` : firstOpenTask;
  } else if (plainHtml) {
    subtitle = plainHtml;
  } else if (totalTasks > 0) {
    subtitle = `Выполнено ${totalTasks}/${totalTasks}`;
  }

  return {
    title: active.name || 'Заметки',
    subtitle,
    openTasks,
    totalTasks,
  };
}

export function computeDockTimerRemaining(timer: TimerState, nowMs = Date.now()): number {
  if (timer.running && timer.endTimeMs != null) {
    return Math.max(0, Math.round((timer.endTimeMs - nowMs) / 1000));
  }
  return Math.max(0, Math.round(timer.remainingSec));
}

export function formatDockDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function resolveNextDockWindowAction(
  windows: DockWindowItem[]
): { action: 'focus' | 'minimize'; targetHwnd: number } | null {
  if (!Array.isArray(windows) || windows.length === 0) return null;
  const activeIdx = windows.findIndex((w) => w.isActive && !w.isMinimized);
  if (activeIdx >= 0) {
    if (windows.length === 1) {
      return { action: 'minimize', targetHwnd: windows[activeIdx].hwnd };
    }
    const nextWin = windows[(activeIdx + 1) % windows.length];
    return { action: 'focus', targetHwnd: nextWin.hwnd };
  }
  const restorable = windows.find((w) => !w.isMinimized) || windows[0];
  return { action: 'focus', targetHwnd: restorable.hwnd };
}

export interface DockWidgetMeta {
  id: DockWidgetId;
  category: Exclude<DockWidgetCategory, 'all'>;
  defaultSide: 'left' | 'right';
  titleRu: string;
  titleEn: string;
  descRu: string;
  descEn: string;
}

export const DEFAULT_DOCK_WIDGETS: DockWidgetId[] = [
  'media',
  'volume',
  'wifi',
  'bluetooth',
  'focus',
  'notes',
  'stats',
  'progress',
  'clock',
  'battery',
];

export const DOCK_WIDGET_CATALOG: DockWidgetMeta[] = [
  {
    id: 'media',
    category: 'media',
    defaultSide: 'left',
    titleRu: 'Медиа и эквалайзер',
    titleEn: 'Media & Equalizer',
    descRu: 'Обложка трека с живым эквалайзером, Play/Pause и смена плеера по ПКМ',
    descEn: 'Album cover with animated equalizer, play/pause, right-click to switch player',
  },
  {
    id: 'volume',
    category: 'media',
    defaultSide: 'left',
    titleRu: 'Громкость (Speakers)',
    titleEn: 'Speakers Volume',
    descRu: 'Точный слайдер системной громкости WASAPI и быстрый Mute',
    descEn: 'Smooth WASAPI master volume slider with device label and quick mute',
  },
  {
    id: 'wifi',
    category: 'system',
    defaultSide: 'left',
    titleRu: 'Wi-Fi',
    titleEn: 'Wi-Fi',
    descRu: 'Переключатель Wi-Fi и всплывающий список доступных сетей',
    descEn: 'Wi-Fi toggle pill with upward network picker popover',
  },
  {
    id: 'bluetooth',
    category: 'system',
    defaultSide: 'left',
    titleRu: 'Bluetooth',
    titleEn: 'Bluetooth',
    descRu: 'Переключатель Bluetooth и список подключённых устройств',
    descEn: 'Bluetooth toggle pill with upward device list popover',
  },
  {
    id: 'focus',
    category: 'productivity',
    defaultSide: 'left',
    titleRu: 'Фокус-таймер',
    titleEn: 'Focus Timer',
    descRu: 'Таймер Pomodoro с обратным отсчётом, паузой и сбросом',
    descEn: 'Focus countdown synced with Island timer with play/pause and reset',
  },
  {
    id: 'notes',
    category: 'productivity',
    defaultSide: 'right',
    titleRu: 'Заметки',
    titleEn: 'Notes',
    descRu: 'Быстрый просмотр активной заметки и задач с переходом к редактору',
    descEn: 'Live preview of your active note and tasks, click to open editor',
  },
  {
    id: 'stats',
    category: 'system',
    defaultSide: 'right',
    titleRu: 'Система (CPU / RAM)',
    titleEn: 'System Rings (CPU / RAM)',
    descRu: 'Кольцевые индикаторы загрузки процессора и памяти в реальном времени',
    descEn: 'Real-time circular SVG progress rings for CPU and RAM load',
  },
  {
    id: 'progress',
    category: 'clocks',
    defaultSide: 'right',
    titleRu: 'Матрица года',
    titleEn: 'Year Matrix',
    descRu: 'Сетка прогресса года в точках с текущей датой и процентом',
    descEn: 'Compact dot matrix showing year completion percentage and current date',
  },
  {
    id: 'clock',
    category: 'clocks',
    defaultSide: 'right',
    titleRu: 'Часы и погода',
    titleEn: 'Clock & Weather',
    descRu: 'День недели, дата, время и температура по данным MET Norway',
    descEn: 'Weekday, date, clock, and live MET Norway temperature',
  },
  {
    id: 'battery',
    category: 'system',
    defaultSide: 'right',
    titleRu: 'Батарея',
    titleEn: 'Battery',
    descRu: 'Градиентный индикатор заряда и статуса питания ноутбука/ПК',
    descEn: 'Vibrant gradient tile showing battery level and charging status',
  },
];

const VALID_DOCK_WIDGET_IDS = new Set<DockWidgetId>(DOCK_WIDGET_CATALOG.map((w) => w.id));
const WIDGET_SIDE_MAP = new Map<DockWidgetId, 'left' | 'right'>(
  DOCK_WIDGET_CATALOG.map((w) => [w.id, w.defaultSide])
);

export function normalizeDockTheme(raw: unknown): DockThemeId {
  if (raw === 'liquid' || raw === 'white' || raw === 'midnight') return raw;
  return 'midnight';
}

export function normalizeDockWidgets(raw: unknown): DockWidgetId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_DOCK_WIDGETS];
  const seen = new Set<DockWidgetId>();
  const result: DockWidgetId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_DOCK_WIDGET_IDS.has(item as DockWidgetId)) {
      const id = item as DockWidgetId;
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  return result;
}

export function toggleDockWidget(current: DockWidgetId[], id: DockWidgetId): DockWidgetId[] {
  const normalized = normalizeDockWidgets(current);
  if (normalized.includes(id)) {
    return normalized.filter((w) => w !== id);
  }
  return [...normalized, id];
}

export function splitDockWidgetsBySide(active: DockWidgetId[]): {
  left: DockWidgetId[];
  right: DockWidgetId[];
} {
  const left: DockWidgetId[] = [];
  const right: DockWidgetId[] = [];
  for (const id of normalizeDockWidgets(active)) {
    if (WIDGET_SIDE_MAP.get(id) === 'right') right.push(id);
    else left.push(id);
  }
  return { left, right };
}

export function reorderDockWidget(
  current: DockWidgetId[],
  id: DockWidgetId,
  dir: -1 | 1,
  side?: 'left' | 'right'
): DockWidgetId[] {
  const normalized = normalizeDockWidgets(current);
  const { left, right } = splitDockWidgetsBySide(normalized);
  const targetSide = side ?? WIDGET_SIDE_MAP.get(id) ?? 'left';
  const bucket = targetSide === 'left' ? [...left] : [...right];
  const idx = bucket.indexOf(id);
  if (idx === -1) return normalized;
  const nextIdx = idx + dir;
  if (nextIdx < 0 || nextIdx >= bucket.length) return normalized;
  const tmp = bucket[idx];
  bucket[idx] = bucket[nextIdx];
  bucket[nextIdx] = tmp;
  return targetSide === 'left' ? [...bucket, ...right] : [...left, ...bucket];
}

export function computeYearProgressMetrics(
  date: Date = new Date(),
  totalDots = 36
): {
  yearPct: number;
  dayOfYear: number;
  totalDays: number;
  filledDots: number;
  totalDots: number;
} {
  const year = date.getFullYear();
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const totalDays = isLeap ? 366 : 365;
  const startOfYear = new Date(year, 0, 1);
  const currentDayMidnight = new Date(year, date.getMonth(), date.getDate());
  const diffDays = Math.round((currentDayMidnight.getTime() - startOfYear.getTime()) / 86_400_000) + 1;
  const dayOfYear = Math.max(1, Math.min(totalDays, diffDays));
  const yearPct = Math.max(1, Math.min(100, Math.round((dayOfYear / totalDays) * 100)));
  const safeDots = Math.max(12, totalDots);
  const filledDots = Math.max(1, Math.min(safeDots, Math.round((dayOfYear / totalDays) * safeDots)));
  return { yearPct, dayOfYear, totalDays, filledDots, totalDots: safeDots };
}

