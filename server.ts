import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';
import multer from 'multer';
import QRCode from 'qrcode';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const SHELF_DIR = path.join(DATA_DIR, 'shelf');
const CLIPBOARD_DIR = path.join(DATA_DIR, 'clipboard');
const WALLPAPERS_DIR = path.join(DATA_DIR, 'wallpapers');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SHELF_DIR, { recursive: true });
fs.mkdirSync(CLIPBOARD_DIR, { recursive: true });
fs.mkdirSync(WALLPAPERS_DIR, { recursive: true });

try {
  if (fs.readdirSync(WALLPAPERS_DIR).length === 0) {
    const sampleBackdrop = path.resolve(process.cwd(), 'src/assets/images/desktop_silk_backdrop_1796304959777.jpg');
    if (fs.existsSync(sampleBackdrop)) {
      fs.copyFileSync(sampleBackdrop, path.join(WALLPAPERS_DIR, 'desktop_silk_backdrop.jpg'));
    }
  }
} catch {
  // Ignore sample seed errors
}

const wallpaperRegistry = new Map<string, string>();

function classifyWallpaperExt(ext: string): 'picture' | 'live' | null {
  const clean = ext.trim().replace(/^\./, '').toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(clean)) return 'picture';
  if (['mp4', 'webm'].includes(clean)) return 'live';
  return null;
}

function computeWallpaperId(filePath: string): string {
  return crypto.createHash('sha256').update(filePath).digest('hex').slice(0, 32);
}

function dirHasWallpapers(dir: string): boolean {
  try {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && classifyWallpaperExt(path.extname(entry.name))) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function resolveWallpaperFolder(overrideFolder?: string, savedFolder?: string): string {
  if (overrideFolder && overrideFolder.trim()) {
    return path.resolve(overrideFolder.trim());
  }
  if (savedFolder && savedFolder.trim()) {
    const resolved = path.resolve(savedFolder.trim());
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      return resolved;
    }
  }
  const picturesWallpapers = path.join(os.homedir(), 'Pictures', 'Wallpapers');
  const pictures = path.join(os.homedir(), 'Pictures');
  if (dirHasWallpapers(picturesWallpapers)) return picturesWallpapers;
  if (dirHasWallpapers(pictures)) return pictures;
  return WALLPAPERS_DIR;
}

function scanWallpapersInDir(folder: string) {
  const items: Array<{
    id: string;
    name: string;
    fileName: string;
    path: string;
    kind: 'picture' | 'live';
    ext: string;
    sizeBytes: number;
    modifiedAt: number;
    thumbUrl: string;
    mediaUrl: string;
  }> = [];

  try {
    if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const extRaw = path.extname(entry.name).replace(/^\./, '');
        const kind = classifyWallpaperExt(extRaw);
        if (!kind) continue;
        const fullPath = path.join(folder, entry.name);
        const stat = fs.statSync(fullPath);
        const id = computeWallpaperId(fullPath);
        wallpaperRegistry.set(id, fullPath);
        items.push({
          id,
          name: path.basename(entry.name, path.extname(entry.name)),
          fileName: entry.name,
          path: fullPath,
          kind,
          ext: extRaw.toUpperCase(),
          sizeBytes: stat.size,
          modifiedAt: Math.round(stat.mtimeMs),
          thumbUrl: `/api/wallpaper/thumb/${id}`,
          mediaUrl: `/api/wallpaper/media/${id}`,
        });
      }
    }
  } catch {
    // Ignore unreadable folder
  }

  items.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
  return { folder, items };
}

const db = new DatabaseSync(path.join(DATA_DIR, 'island.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS kv_store (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS clipboard_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    preview_text TEXT NOT NULL,
    image_url TEXT,
    file_path TEXT,
    color_hex TEXT,
    source_app TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS shelf_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    ext TEXT NOT NULL,
    source TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS note_folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    content_html TEXT NOT NULL,
    tasks_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    due_at INTEGER NOT NULL,
    repeat_rule TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    snoozed_until INTEGER
  );
  CREATE TABLE IF NOT EXISTS chat_threads (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS launcher_shortcuts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    target TEXT NOT NULL,
    kind TEXT NOT NULL,
    icon_key TEXT NOT NULL,
    icon_url TEXT,
    hotkey TEXT
  );
  CREATE TABLE IF NOT EXISTS weather_cities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    country TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL
  );
`);

try {
  db.exec('ALTER TABLE launcher_shortcuts ADD COLUMN icon_url TEXT');
} catch {
  // Column already exists
}

function getKv<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM kv_store WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

function setKv(key: string, value: unknown): void {
  db.prepare('INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value)
  );
}

const DEFAULT_SETTINGS = {
  language: 'ru',
  theme: 'dark',
  accentColor: '#6E87FF',
  scalePct: 100,
  collapsedOpacity: 96,
  expandedOpacity: 98,
  autoStart: false,
  hideInFullscreen: true,
  peekOverFullscreen: false,
  showInCaptures: true,
  gpuAcceleration: true,
  autoHide: false,
  throughMode: false,
  notchMode: false,
  hoverOpenDelayMs: 105,
  showSeconds: false,
  character: 'liquid',
  characterScale: 100,
  keepLiquidEdgeWithCharacter: true,
  holidayMode: 'off',
  holidaySnowOnScreen: false,
  holidayGarland: true,
  musicPillStyle: 'compact',
  lyricsEnabled: true,
  liveEvents: {
    liquid_default: true,
    clock_battery: true,
    music: true,
    system_load: true,
    timer: true,
    privacy_mic_cam: true,
    voice_to_text: true,
    screen_record: true,
    download: true,
    shelf_files: true,
    character: true,
    holiday: true,
  },
  clipboardLimit: 200,
  clipboardRetentionDays: 30,
  clipboardAutoPaste: true,
  clipboardIgnoredApps: ['KeePassXC.exe', '1Password.exe', 'Bitwarden.exe'],
  enabledTabs: ['home', 'clipboard', 'shelf', 'text', 'chat', 'note', 'weather', 'controls'],
  homeShowPlayer: true,
  homeShowVolume: true,
  homeShowActions: true,
  homeShowLauncher: true,
  githubRepo: 'exuupery/island',
  dockTheme: 'midnight',
  dockWidgets: ['media', 'volume', 'wifi', 'bluetooth', 'focus', 'notes', 'stats', 'progress', 'clock', 'battery'],
  ai: {
    provider: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    hasKey: Boolean(process.env.GEMINI_API_KEY),
    proxyUrl: '',
    webMode: 'island',
  },
  stt: {
    provider: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'whisper-large-v3-turbo',
    useAiKey: true,
    hasKey: false,
    language: 'auto',
    autoPaste: true,
  },
  hotkeys: [
    { id: 'toggle_island', action: 'Показать / скрыть остров', keys: 'Ctrl+Alt+Space' },
    { id: 'command_bar', action: 'Командная строка', keys: 'Alt+Space' },
    { id: 'ai_chat', action: 'Чат ИИ', keys: 'Ctrl+Alt+A' },
    { id: 'voice_to_text', action: 'Голос в текст', keys: 'Ctrl+Alt+D' },
    { id: 'clipboard', action: 'История буфера', keys: 'Ctrl+Alt+V' },
    { id: 'screenshot_region', action: 'Скриншот области', keys: 'Ctrl+Alt+S' },
    { id: 'screenshot_full', action: 'Скриншот экрана', keys: 'Ctrl+Alt+Shift+S' },
    { id: 'ocr', action: 'Текст с экрана (OCR)', keys: 'Ctrl+Alt+O' },
    { id: 'qr_scan', action: 'QR-код с экрана', keys: 'Ctrl+Alt+Q' },
    { id: 'color_picker', action: 'Пипетка', keys: 'Ctrl+Alt+C' },
    { id: 'screen_record', action: 'Запись экрана', keys: 'Ctrl+Alt+R' },
    { id: 'plain_paste', action: 'Вставить чистый текст', keys: 'Ctrl+Alt+Shift+V' },
    { id: 'mic_mute', action: 'Микрофон вкл/выкл', keys: 'Ctrl+Alt+M' },
    { id: 'wallpaper_picker', action: 'Сменить обои', keys: 'Ctrl+Alt+W' },
  ],
};

function seedInitialData(): void {
  const settings = getKv<any>('settings', null);
  if (!settings) {
    setKv('settings', DEFAULT_SETTINGS);
  } else if (Array.isArray(settings.hotkeys) && !settings.hotkeys.some((h: any) => h?.id === 'wallpaper_picker')) {
    setKv('settings', {
      ...settings,
      hotkeys: [
        ...settings.hotkeys,
        { id: 'wallpaper_picker', action: 'Сменить обои', keys: 'Ctrl+Alt+W' },
      ],
    });
  }

  const controls = getKv('system_controls', null);
  if (!controls) {
    setKv('system_controls', {
      wifiEnabled: true,
      wifiSsid: 'Studio_5G',
      wifiNetworks: [
        { ssid: 'Studio_5G', signal: 94, secured: true, connected: true },
        { ssid: 'Office_Mesh', signal: 72, secured: true, connected: false },
        { ssid: 'Guest_WiFi', signal: 48, secured: false, connected: false },
      ],
      bluetoothEnabled: true,
      bluetoothDevices: [
        { id: 'bt-1', name: 'WH-1000XM4', kind: 'headphones', connected: true, batteryPct: 80 },
        { id: 'bt-2', name: 'MX Master 3S', kind: 'mouse', connected: true, batteryPct: 68 },
        { id: 'bt-3', name: 'Keychron K2 Pro', kind: 'keyboard', connected: false, batteryPct: 92 },
      ],
      windowsDarkTheme: true,
      vpnConnected: false,
      vpnProvider: 'WireGuard',
      vpnCountry: 'Нидерланды',
      vpnIp: '203.0.113.7',
      monitors: [
        { id: 'mon-1', name: 'DELL U2720Q', brightness: 45, supportsDdc: true },
        { id: 'mon-2', name: 'LG 27GL850', brightness: 70, supportsDdc: true },
      ],
    });
  }

  const audio = getKv('audio_state', null);
  if (!audio) {
    setKv('audio_state', {
      masterVolume: 62,
      muted: false,
      micMuted: false,
      activeDeviceId: 'dev-speakers',
      devices: [
        { id: 'dev-speakers', name: 'Динамики', kind: 'speakers', isDefault: true },
        { id: 'dev-xm4', name: 'Наушники WH-1000XM4', kind: 'headphones', isDefault: false },
        { id: 'dev-dell', name: 'DELL U2720Q (DisplayPort)', kind: 'monitor', isDefault: false },
      ],
      sessions: [
        { pid: 4120, name: 'Spotify', volume: 82, muted: false, icon: 'music' },
        { pid: 8814, name: 'Google Chrome', volume: 65, muted: false, icon: 'globe' },
        { pid: 2290, name: 'Telegram', volume: 100, muted: false, icon: 'send' },
        { pid: 1094, name: 'Discord', volume: 90, muted: false, icon: 'headphones' },
      ],
      inputDevices: [
        { id: 'mic-1', name: 'Микрофон (HyperX SoloCast)', isDefault: true },
        { id: 'mic-2', name: 'Гарнитура WH-1000XM4 Hands-Free', isDefault: false },
      ],
      selectedInputId: 'mic-1',
    });
  }

  const cityCount = (db.prepare('SELECT COUNT(*) as c FROM weather_cities').get() as { c: number }).c;
  if (cityCount === 0) {
    const insCity = db.prepare('INSERT INTO weather_cities (id, name, country, lat, lon) VALUES (?, ?, ?, ?, ?)');
    insCity.run('city-moscow', 'Москва', 'RU', 55.7558, 37.6173);
  }
}

seedInitialData();

// CPU usage delta calculation across polls
let prevCpuInfo = os.cpus().map((c) => c.times);
let prevNetBytes = { rx: 0, tx: 0, ts: Date.now() };

function readLinuxNetBytes(): { rx: number; tx: number } {
  try {
    const raw = fs.readFileSync('/proc/net/dev', 'utf8');
    let rx = 0;
    let tx = 0;
    for (const line of raw.split('\n').slice(2)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 10 && !parts[0].startsWith('lo:')) {
        rx += Number(parts[1]) || 0;
        tx += Number(parts[9]) || 0;
      }
    }
    return { rx, tx };
  } catch {
    return { rx: 0, tx: 0 };
  }
}

function sampleCpuPercent(): number {
  const current = os.cpus().map((c) => c.times);
  let idleDiff = 0;
  let totalDiff = 0;
  for (let i = 0; i < current.length; i++) {
    const cur = current[i];
    const prev = prevCpuInfo[i] || cur;
    const curTotal = cur.user + cur.nice + cur.sys + cur.idle + cur.irq;
    const prevTotal = prev.user + prev.nice + prev.sys + prev.idle + prev.irq;
    idleDiff += cur.idle - prev.idle;
    totalDiff += curTotal - prevTotal;
  }
  prevCpuInfo = current;
  if (totalDiff <= 0) return 0;
  return Math.max(1, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

// Weather cache
const weatherCache = new Map<string, { ts: number; data: unknown }>();

function mapMetSymbolToLabel(symbol: string): string {
  const s = symbol.toLowerCase();
  if (s.includes('thunder')) return 'Гроза';
  if (s.includes('snow')) return 'Снег';
  if (s.includes('sleet')) return 'Мокрый снег';
  if (s.includes('rain') || s.includes('drizzle')) return 'Дождь';
  if (s.includes('fog')) return 'Туман';
  if (s.includes('partlycloudy')) return 'Переменная облачность';
  if (s.includes('cloudy')) return 'Облачно';
  if (s.includes('fair')) return 'Малооблачно';
  return 'Ясно';
}

function computeSunriseSunset(lat: number, date: Date): { sunrise: string; sunset: string } {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / 86_400_000);
  const decl = 23.44 * Math.sin(((360 / 365) * (dayOfYear - 81) * Math.PI) / 180);
  const latRad = (lat * Math.PI) / 180;
  const declRad = (decl * Math.PI) / 180;
  const cosH = Math.max(-0.98, Math.min(0.98, -Math.tan(latRad) * Math.tan(declRad)));
  const halfDayHours = (Math.acos(cosH) * 180) / Math.PI / 15;
  const sunriseH = 12 - halfDayHours;
  const sunsetH = 12 + halfDayHours;
  const fmt = (h: number) => {
    const hrs = Math.floor(h);
    const mins = Math.round((h - hrs) * 60) % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };
  return { sunrise: fmt(sunriseH), sunset: fmt(sunsetH) };
}

// Phone share session
const phoneTokens = new Map<string, { token: string; createdAt: number; connected: boolean }>();
let activePhoneToken = crypto.randomBytes(6).toString('hex');
phoneTokens.set(activePhoneToken, { token: activePhoneToken, createdAt: Date.now(), connected: false });

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, SHELF_DIR),
  filename: (_req, file, cb) => {
    const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._\-\u0400-\u04FF ]/g, '_');
    cb(null, `${Date.now()}_${safeName}`);
  },
});
const upload = multer({ storage: uploadStorage, limits: { fileSize: 100 * 1024 * 1024 } });
const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/phone' });
  const sseClients = new Set<express.Response>();

  const broadcastPhoneEvent = (event: Record<string, unknown>) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
    for (const res of sseClients) {
      try {
        res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  wss.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code !== 'EADDRINUSE') {
      console.warn('WebSocketServer error:', err.message);
    }
  });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'hello', token: activePhoneToken }));
  });

  app.get('/favicon.ico', (_req, res) => {
    const svgPath = path.resolve(process.cwd(), 'public/icon.svg');
    if (fs.existsSync(svgPath)) {
      res.type('image/svg+xml').sendFile(svgPath);
      return;
    }
    res.status(204).end();
  });

  app.get('/api/phone/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'hello', token: activePhoneToken })}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.use(express.json({ limit: '15mb' }));
  app.use('/api/shelf/files', express.static(SHELF_DIR));

  // Bootstrap endpoint
  app.get('/api/bootstrap', (_req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const controls = getKv('system_controls', {});
    const audio = getKv('audio_state', {});
    const clipboard = db
      .prepare(
        'SELECT id, kind, content, preview_text as previewText, image_url as imageUrl, file_path as filePath, color_hex as colorHex, source_app as sourceApp, pinned, created_at as createdAt FROM clipboard_items ORDER BY pinned DESC, created_at DESC LIMIT ?'
      )
      .all(settings.clipboardLimit || 200)
      .map((r: any) => ({ ...r, pinned: Boolean(r.pinned) }));

    const shelf = db
      .prepare('SELECT id, name, size_bytes as sizeBytes, mime_type as mimeType, ext, source, stored_path as storedPath, created_at as createdAt FROM shelf_items ORDER BY created_at DESC')
      .all()
      .map((r: any) => ({
        id: r.id,
        name: r.name,
        sizeBytes: r.sizeBytes,
        mimeType: r.mimeType,
        ext: r.ext,
        source: r.source,
        previewUrl: r.mimeType.startsWith('image/') ? `/api/shelf/download/${r.id}` : undefined,
        downloadUrl: `/api/shelf/download/${r.id}`,
        createdAt: r.createdAt,
      }));

    const notes = db
      .prepare('SELECT id, name, content_html as contentHtml, tasks_json as tasksJson, updated_at as updatedAt FROM note_folders ORDER BY updated_at ASC')
      .all()
      .map((r: any) => ({
        id: r.id,
        name: r.name,
        contentHtml: r.contentHtml,
        tasks: JSON.parse(r.tasksJson),
        updatedAt: r.updatedAt,
      }));

    const reminders = db
      .prepare('SELECT id, text, due_at as dueAt, repeat_rule as repeatRule, completed, snoozed_until as snoozedUntil FROM reminders ORDER BY due_at ASC')
      .all()
      .map((r: any) => ({ ...r, completed: Boolean(r.completed) }));

    const shortcuts = db
      .prepare('SELECT id, name, target, kind, icon_key as iconKey, icon_url as iconUrl, hotkey FROM launcher_shortcuts')
      .all();

    const cities = db.prepare('SELECT id, name, country, lat, lon FROM weather_cities').all();

    const chatThreads = db
      .prepare('SELECT id, title, messages_json as messagesJson, updated_at as updatedAt FROM chat_threads ORDER BY updated_at DESC')
      .all()
      .map((r: any) => ({
        id: r.id,
        title: r.title,
        messages: JSON.parse(r.messagesJson),
        updatedAt: r.updatedAt,
      }));

    res.json({
      settings,
      controls,
      audio,
      clipboard,
      shelf,
      notes,
      reminders,
      shortcuts,
      cities,
      chatThreads,
    });
  });

  app.put('/api/settings', (req, res) => {
    const current = getKv('settings', DEFAULT_SETTINGS);
    const patch = req.body || {};
    const merged = {
      ...current,
      ...patch,
      liveEvents: patch.liveEvents ? { ...current.liveEvents, ...patch.liveEvents } : current.liveEvents,
      ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
      stt: patch.stt ? { ...current.stt, ...patch.stt } : current.stt,
    };
    setKv('settings', merged);
    res.json(merged);
  });

  app.get('/api/system/metrics', (_req, res) => {
    const cpuPct = sampleCpuPercent();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const ramPct = Math.round((usedMem / totalMem) * 100);
    const now = Date.now();
    const netNow = readLinuxNetBytes();
    const dtSec = Math.max(0.5, (now - prevNetBytes.ts) / 1000);
    const rxDiff = Math.max(0, netNow.rx - prevNetBytes.rx);
    const txDiff = Math.max(0, netNow.tx - prevNetBytes.tx);
    prevNetBytes = { ...netNow, ts: now };

    const netDownMbps = Math.round(((rxDiff * 8) / dtSec / 1_000_000) * 10) / 10;
    const netUpKbps = Math.round((txDiff / dtSec / 1024) * 10) / 10;
    const controls = getKv<any>('system_controls', {});
    const btHeadphones = (controls.bluetoothDevices || []).find((d: any) => d.kind === 'headphones' && d.connected);

    res.json({
      cpuPct,
      ramPct,
      ramUsedGb: Math.round((usedMem / 1024 ** 3) * 10) / 10,
      ramTotalGb: Math.round((totalMem / 1024 ** 3) * 10) / 10,
      gpuPct: Math.max(2, Math.min(95, Math.round(cpuPct * 0.45 + 6))),
      netDownMbps,
      netUpKbps,
      batteryPct: 82,
      batteryStatus: 'discharging',
      batteryRemainingMin: 245,
      headphoneName: btHeadphones ? btHeadphones.name : null,
      headphonePct: btHeadphones ? btHeadphones.batteryPct : null,
      micInUse: false,
      camInUse: false,
      hostname: os.hostname(),
    });
  });

  app.get('/api/system/controls', (_req, res) => {
    res.json(getKv('system_controls', {}));
  });

  app.put('/api/system/controls', (req, res) => {
    const prev = getKv<any>('system_controls', {});
    const patch = req.body || {};
    const next = { ...prev, ...patch };
    if (patch.wifiEnabled === false) {
      next.wifiSsid = '';
      next.wifiNetworks = (next.wifiNetworks || []).map((n: any) => ({ ...n, connected: false }));
    } else if (patch.wifiEnabled === true && !next.wifiSsid && Array.isArray(next.wifiNetworks) && next.wifiNetworks.length > 0) {
      const firstSsid = next.wifiNetworks[0].ssid;
      next.wifiSsid = firstSsid;
      next.wifiNetworks = next.wifiNetworks.map((n: any, i: number) => ({ ...n, connected: i === 0 }));
    }
    setKv('system_controls', next);
    res.json(next);
  });

  app.post('/api/system/controls/wifi/connect', (req, res) => {
    const ssid = String(req.body?.ssid || '').trim();
    if (!ssid) {
      res.status(400).json({ error: 'Не указано имя сети Wi-Fi' });
      return;
    }
    const prev = getKv<any>('system_controls', {});
    const networks = Array.isArray(prev.wifiNetworks) ? prev.wifiNetworks : [];
    const exists = networks.some((n: any) => n.ssid === ssid);
    const updatedNetworks = (exists ? networks : [{ ssid, signal: 88, secured: true, connected: true }, ...networks]).map(
      (n: any) => ({ ...n, connected: n.ssid === ssid })
    );
    const next = {
      ...prev,
      wifiEnabled: true,
      wifiSsid: ssid,
      wifiNetworks: updatedNetworks,
    };
    setKv('system_controls', next);
    res.json(next);
  });

  app.post('/api/system/task-manager', async (_req, res) => {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedPct = Math.round(((totalMem - freeMem) / totalMem) * 100);
    let processes: Array<{ pid: number; name: string; cpu: number; mem: number }> = [];
    try {
      const { execFile } = await import('child_process');
      const raw = await new Promise<string>((resolve) => {
        execFile('ps', ['-eo', 'pid,comm,%cpu,%mem', '--sort=-%cpu'], { timeout: 1200 }, (err, stdout) => {
          resolve(err ? '' : stdout);
        });
      });
      processes = raw
        .split('\n')
        .slice(1, 13)
        .map((line) => line.trim().split(/\s+/))
        .filter((parts) => parts.length >= 4)
        .map((parts) => ({
          pid: Number(parts[0]) || 0,
          name: parts[1] || 'process',
          cpu: Number(parts[2]) || 0,
          mem: Number(parts[3]) || 0,
        }))
        .filter((p) => p.pid > 0);
    } catch {
      processes = [];
    }
    res.json({
      ok: true,
      mode: 'web',
      hostname: os.hostname(),
      cpuCount: os.cpus().length,
      memUsedPct: usedPct,
      totalMemGb: Math.round((totalMem / 1024 ** 3) * 10) / 10,
      uptimeSec: Math.round(os.uptime()),
      processes,
    });
  });

  app.get('/api/system/audio', (_req, res) => {
    res.json(getKv('audio_state', {}));
  });

  app.put('/api/system/audio', (req, res) => {
    const prev = getKv<any>('audio_state', {});
    const patch = req.body || {};
    const next = { ...prev, ...patch };
    if (patch.activeDeviceId && Array.isArray(next.devices)) {
      next.devices = next.devices.map((d: any) => ({ ...d, isDefault: d.id === patch.activeDeviceId }));
    }
    setKv('audio_state', next);
    res.json(next);
  });

  app.post('/api/system/audio/session', (req, res) => {
    const pid = Number(req.body?.pid);
    const volume = Math.max(0, Math.min(100, Math.round(Number(req.body?.volume ?? 100))));
    const muted = typeof req.body?.muted === 'boolean' ? req.body.muted : undefined;
    const prev = getKv<any>('audio_state', {});
    const sessions = (Array.isArray(prev.sessions) ? prev.sessions : []).map((s: any) =>
      s.pid === pid
        ? { ...s, volume, muted: muted !== undefined ? muted : s.muted }
        : s
    );
    const next = { ...prev, sessions };
    setKv('audio_state', next);
    res.json(next);
  });

  // Clipboard CRUD
  app.post('/api/clipboard', (req, res) => {
    const { kind = 'text', content, previewText, imageUrl, filePath, colorHex, sourceApp = 'Island' } = req.body;
    if (!content && !imageUrl) {
      res.status(400).json({ error: 'Empty clipboard payload' });
      return;
    }
    const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = Date.now();
    const preview = previewText || String(content).slice(0, 220);
    db.prepare(
      'INSERT INTO clipboard_items (id, kind, content, preview_text, image_url, file_path, color_hex, source_app, pinned, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
    ).run(id, kind, content || '', preview, imageUrl || null, filePath || null, colorHex || null, sourceApp, createdAt);
    res.json({ id, kind, content: content || '', previewText: preview, imageUrl, filePath, colorHex, sourceApp, pinned: false, createdAt });
  });

  app.patch('/api/clipboard/:id', (req, res) => {
    const { pinned } = req.body;
    db.prepare('UPDATE clipboard_items SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/clipboard/:id', (req, res) => {
    if (req.params.id === 'unpinned') {
      db.prepare('DELETE FROM clipboard_items WHERE pinned = 0').run();
    } else {
      db.prepare('DELETE FROM clipboard_items WHERE id = ?').run(req.params.id);
    }
    res.json({ ok: true });
  });

  // Shelf CRUD + Upload
  app.post('/api/shelf/upload', upload.array('files', 20), (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    const source = req.body.source === 'phone' ? 'phone' : 'pc';
    const created: any[] = [];
    const stmt = db.prepare(
      'INSERT INTO shelf_items (id, name, size_bytes, mime_type, ext, source, stored_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const f of files) {
      const id = `shelf-${crypto.randomUUID().slice(0, 8)}`;
      const ext = path.extname(f.originalname).replace('.', '').toUpperCase() || 'FILE';
      const now = Date.now();
      stmt.run(id, f.originalname, f.size, f.mimetype || 'application/octet-stream', ext, source, f.path, now);
      const item = {
        id,
        name: f.originalname,
        sizeBytes: f.size,
        mimeType: f.mimetype || 'application/octet-stream',
        ext,
        source,
        previewUrl: f.mimetype.startsWith('image/') ? `/api/shelf/download/${id}` : undefined,
        downloadUrl: `/api/shelf/download/${id}`,
        createdAt: now,
      };
      created.push(item);
    }
    if (created.length > 0) {
      broadcastPhoneEvent({ type: 'shelf_added', source, items: created });
    }
    res.json({ items: created });
  });

  app.get('/api/shelf/download/:id', (req, res) => {
    const row = db.prepare('SELECT name, mime_type, stored_path FROM shelf_items WHERE id = ?').get(req.params.id) as any;
    if (!row || !fs.existsSync(row.stored_path)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(row.name)}"`);
    res.type(row.mime_type);
    fs.createReadStream(row.stored_path).pipe(res);
  });

  app.delete('/api/shelf/:id', (req, res) => {
    if (req.params.id === 'all') {
      const rows = db.prepare('SELECT stored_path FROM shelf_items').all() as any[];
      for (const r of rows) {
        try { if (fs.existsSync(r.stored_path)) fs.unlinkSync(r.stored_path); } catch { /* ignore */ }
      }
      db.prepare('DELETE FROM shelf_items').run();
    } else {
      const row = db.prepare('SELECT stored_path FROM shelf_items WHERE id = ?').get(req.params.id) as any;
      if (row?.stored_path && fs.existsSync(row.stored_path)) {
        try { fs.unlinkSync(row.stored_path); } catch { /* ignore */ }
      }
      db.prepare('DELETE FROM shelf_items WHERE id = ?').run(req.params.id);
    }
    broadcastPhoneEvent({ type: 'shelf_updated' });
    res.json({ ok: true });
  });

  // Phone QR Session + Mobile HTML page
  app.get('/api/phone/session', async (req, res) => {
    const hostHeader = req.headers.host || `localhost:${PORT}`;
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const shareUrl = `${proto}://${hostHeader}/phone/${activePhoneToken}`;
    const qrDataUrl = await QRCode.toDataURL(shareUrl, {
      margin: 1,
      width: 240,
      color: { dark: '#F2F5FB', light: '#12151C' },
    });
    const session = phoneTokens.get(activePhoneToken);
    res.json({ token: activePhoneToken, shareUrl, qrDataUrl, connected: Boolean(session?.connected) });
  });

  app.post('/api/phone/disconnect', (_req, res) => {
    activePhoneToken = crypto.randomBytes(6).toString('hex');
    phoneTokens.set(activePhoneToken, { token: activePhoneToken, createdAt: Date.now(), connected: false });
    res.json({ ok: true, token: activePhoneToken });
  });

  app.post('/api/phone/text/:token', (req, res) => {
    if (req.params.token !== activePhoneToken) {
      res.status(403).json({ error: 'Invalid session token' });
      return;
    }
    const text = String(req.body.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Empty text' });
      return;
    }
    const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    db.prepare(
      'INSERT INTO clipboard_items (id, kind, content, preview_text, source_app, pinned, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
    ).run(id, 'text', text, text.slice(0, 220), 'Phone', now);
    const session = phoneTokens.get(activePhoneToken);
    if (session) session.connected = true;
    broadcastPhoneEvent({
      type: 'phone_clipboard',
      item: { id, kind: 'text', content: text, previewText: text.slice(0, 220), sourceApp: 'Phone', pinned: false, createdAt: now },
    });
    res.json({ ok: true });
  });

  app.post('/api/phone/upload/:token', upload.array('files', 10), (req, res) => {
    if (req.params.token !== activePhoneToken) {
      res.status(403).json({ error: 'Invalid session token' });
      return;
    }
    const session = phoneTokens.get(activePhoneToken);
    if (session) session.connected = true;
    const files = (req.files as Express.Multer.File[]) || [];
    const created: any[] = [];
    const stmt = db.prepare(
      'INSERT INTO shelf_items (id, name, size_bytes, mime_type, ext, source, stored_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const f of files) {
      const id = `shelf-${crypto.randomUUID().slice(0, 8)}`;
      const ext = path.extname(f.originalname).replace('.', '').toUpperCase() || 'FILE';
      const now = Date.now();
      stmt.run(id, f.originalname, f.size, f.mimetype || 'application/octet-stream', ext, 'phone', f.path, now);
      created.push({
        id,
        name: f.originalname,
        sizeBytes: f.size,
        mimeType: f.mimetype || 'application/octet-stream',
        ext,
        source: 'phone',
        previewUrl: f.mimetype.startsWith('image/') ? `/api/shelf/download/${id}` : undefined,
        downloadUrl: `/api/shelf/download/${id}`,
        createdAt: now,
      });
    }
    broadcastPhoneEvent({ type: 'shelf_added', source: 'phone', items: created, phoneConnected: true });
    res.json({ ok: true, items: created });
  });

  app.get('/phone/:token', (req, res) => {
    const token = req.params.token;
    if (token !== activePhoneToken) {
      res.status(404).send('Сессия Island устарела. Отсканируйте новый QR-код.');
      return;
    }
    const session = phoneTokens.get(token);
    if (session) session.connected = true;
    broadcastPhoneEvent({ type: 'phone_connected' });
    const shelf = db.prepare('SELECT id, name, size_bytes as sizeBytes, ext FROM shelf_items ORDER BY created_at DESC').all() as any[];
    const esc = (str: string) =>
      String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const listHtml = shelf
      .map(
        (s) =>
          `<a href="/api/shelf/download/${encodeURIComponent(s.id)}" download="${esc(s.name)}" style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#161922;border:1px solid rgba(200,220,255,0.08);border-radius:14px;color:#F2F5FB;text-decoration:none;margin-bottom:8px;"><span>${esc(s.name)}</span><span style="color:#858EA3;font-size:12px;">${(s.sizeBytes / 1024).toFixed(0)} KB · ${esc(s.ext)}</span></a>`
      )
      .join('');
    res.type('html').send(`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Island · Обмен с ПК</title>
</head>
<body style="margin:0;background:#08090C;color:#F2F5FB;font-family:system-ui,-apple-system,sans-serif;padding:20px;max-width:480px;margin-inline:auto;">
  <h1 style="font-size:20px;margin:0 0 6px;">Island · Полка и Буфер</h1>
  <p style="color:#858EA3;font-size:13px;margin:0 0 18px;">Прямая передача на ПК в локальной сети</p>
  <form id="txtForm" style="display:flex;gap:8px;margin-bottom:16px;">
    <input id="txt" placeholder="Текст или ссылка в буфер ПК..." style="flex:1;padding:12px;border-radius:12px;border:1px solid rgba(200,220,255,0.1);background:#12151C;color:#F2F5FB;font-size:14px;">
    <button type="submit" style="padding:12px 16px;border-radius:12px;border:none;background:#6E87FF;color:#08090C;font-weight:600;">Отправить</button>
  </form>
  <label style="display:block;padding:18px;border:1.5px dashed rgba(200,220,255,0.18);border-radius:16px;text-align:center;background:#12151C;margin-bottom:20px;cursor:pointer;">
    <input id="fileInp" type="file" multiple style="display:none">
    <span style="font-size:14px;font-weight:500;">Выбрать фото или файлы для Полки ПК</span>
  </label>
  <div id="status" style="font-size:12px;color:#6E87FF;margin-bottom:12px;"></div>
  <h2 style="font-size:14px;color:#858EA3;margin:0 0 10px;">Файлы на Полке ПК (${shelf.length})</h2>
  <div>${listHtml || '<div style="color:#545C70;font-size:13px;">На полке пока пусто</div>'}</div>
  <script>
    const statusEl = document.getElementById('status');
    document.getElementById('txtForm').onsubmit = async (e) => {
      e.preventDefault();
      const v = document.getElementById('txt').value;
      if (!v) return;
      await fetch('/api/phone/text/${token}', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({text:v}) });
      document.getElementById('txt').value = '';
      statusEl.textContent = 'Текст отправлен в буфер ПК!';
    };
    document.getElementById('fileInp').onchange = async (e) => {
      const fd = new FormData();
      for (const f of e.target.files) fd.append('files', f);
      statusEl.textContent = 'Загрузка...';
      await fetch('/api/phone/upload/${token}', { method:'POST', body: fd });
      statusEl.textContent = 'Файлы отправлены на Полку ПК!';
      setTimeout(() => location.reload(), 600);
    };
  </script>
</body>
</html>`);
  });

  // Notes & Folders
  app.post('/api/notes', (req, res) => {
    const { id, name, contentHtml = '', tasks = [] } = req.body;
    const folderId = id || `folder-${crypto.randomUUID().slice(0, 6)}`;
    const now = Date.now();
    db.prepare(
      'INSERT INTO note_folders (id, name, content_html, tasks_json, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, content_html = excluded.content_html, tasks_json = excluded.tasks_json, updated_at = excluded.updated_at'
    ).run(folderId, name, contentHtml, JSON.stringify(tasks), now);
    res.json({ id: folderId, name, contentHtml, tasks, updatedAt: now });
  });

  app.delete('/api/notes/:id', (req, res) => {
    db.prepare('DELETE FROM note_folders WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Reminders
  app.post('/api/reminders', (req, res) => {
    const { text, dueAt, repeatRule = 'none' } = req.body;
    const id = `rem-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO reminders (id, text, due_at, repeat_rule, completed) VALUES (?, ?, ?, ?, 0)').run(
      id,
      text,
      dueAt,
      repeatRule
    );
    res.json({ id, text, dueAt, repeatRule, completed: false });
  });

  app.patch('/api/reminders/:id', (req, res) => {
    const { completed, dueAt, snoozedUntil } = req.body;
    const row = db.prepare('SELECT * FROM reminders WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    db.prepare('UPDATE reminders SET completed = ?, due_at = ?, snoozed_until = ? WHERE id = ?').run(
      completed !== undefined ? (completed ? 1 : 0) : row.completed,
      dueAt ?? row.due_at,
      snoozedUntil !== undefined ? snoozedUntil : row.snoozed_until,
      req.params.id
    );
    res.json({ ok: true });
  });

  app.delete('/api/reminders/:id', (req, res) => {
    db.prepare('DELETE FROM reminders WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Installed apps discovery (web preview / Linux fallback)
  app.get('/api/apps/installed', (_req, res) => {
    const apps: Array<{
      id: string;
      name: string;
      target: string;
      kind: 'app';
      source: 'start_menu' | 'desktop' | 'system';
    }> = [];
    const seen = new Set<string>();
    const desktopDirs = ['/usr/share/applications', path.join(os.homedir(), '.local/share/applications')];
    for (const dir of desktopDirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        for (const file of fs.readdirSync(dir)) {
          if (!file.endsWith('.desktop')) continue;
          const raw = fs.readFileSync(path.join(dir, file), 'utf8');
          if (/NoDisplay=true/i.test(raw)) continue;
          const nameMatch = raw.match(/^Name=(.+)$/m);
          const execMatch = raw.match(/^Exec=(.+)$/m);
          const name = nameMatch?.[1]?.trim();
          const exec = execMatch?.[1]?.replace(/%[a-zA-Z]/g, '').trim();
          if (name && exec && !seen.has(name.toLowerCase())) {
            seen.add(name.toLowerCase());
            apps.push({
              id: `app-${apps.length}`,
              name,
              target: exec,
              kind: 'app',
              source: 'start_menu',
            });
          }
        }
      } catch {
        // Ignore unreadable desktop dirs
      }
    }
    if (apps.length === 0) {
      const defaults = [
        { id: 'app-0', name: 'Brave Browser', target: 'brave.exe', kind: 'app' as const, source: 'desktop' as const },
        { id: 'app-1', name: 'Telegram Desktop', target: 'Telegram.exe', kind: 'app' as const, source: 'start_menu' as const },
        { id: 'app-2', name: 'Visual Studio Code', target: 'Code.exe', kind: 'app' as const, source: 'start_menu' as const },
        { id: 'app-3', name: 'Windows Terminal', target: 'wt.exe', kind: 'app' as const, source: 'system' as const },
        { id: 'app-4', name: 'Блокнот', target: 'notepad.exe', kind: 'app' as const, source: 'system' as const },
        { id: 'app-5', name: 'Проводник', target: 'explorer.exe', kind: 'app' as const, source: 'system' as const },
      ];
      apps.push(...defaults);
    }
    apps.sort((a, b) => a.name.localeCompare(b.name));
    res.json(apps);
  });

  // Shortcuts
  app.post('/api/shortcuts', (req, res) => {
    const { name, target, kind = 'app', iconKey = 'app', iconUrl = null, hotkey = null } = req.body;
    const id = `sc-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(
      'INSERT INTO launcher_shortcuts (id, name, target, kind, icon_key, icon_url, hotkey) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, name, target, kind, iconKey, iconUrl, hotkey);
    res.json({ id, name, target, kind, iconKey, iconUrl: iconUrl || undefined, hotkey });
  });

  app.delete('/api/shortcuts/:id', (req, res) => {
    db.prepare('DELETE FROM launcher_shortcuts WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Weather Cities & Real MET Norway API
  app.get('/api/weather/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json([]);
      return;
    }
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=ru&format=json`;
      const resp = await fetch(url);
      const data = (await resp.json()) as any;
      const results = (data.results || []).map((r: any) => ({
        id: `city-${r.id}`,
        name: r.name,
        country: r.country_code || r.country || '',
        lat: r.latitude,
        lon: r.longitude,
      }));
      res.json(results);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Geocoding failed' });
    }
  });

  app.post('/api/weather/cities', (req, res) => {
    const { id, name, country = '', lat, lon } = req.body;
    const cityId = id || `city-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare('INSERT OR REPLACE INTO weather_cities (id, name, country, lat, lon) VALUES (?, ?, ?, ?, ?)').run(
      cityId,
      name,
      country,
      lat,
      lon
    );
    res.json({ id: cityId, name, country, lat, lon });
  });

  app.delete('/api/weather/cities/:id', (req, res) => {
    db.prepare('DELETE FROM weather_cities WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/weather/forecast', async (req, res) => {
    const lat = Number(req.query.lat ?? 55.7558);
    const lon = Number(req.query.lon ?? 37.6173);
    const name = String(req.query.name || 'Москва');
    const country = String(req.query.country || 'RU');
    const id = String(req.query.id || 'city-moscow');
    const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    const cached = weatherCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 15 * 60_000) {
      res.json(cached.data);
      return;
    }

    try {
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'IslandDesktop/1.2.14 github.com/exuupery/island' },
      });
      if (!resp.ok) throw new Error(`MET Norway HTTP ${resp.status}`);
      const json = (await resp.json()) as any;
      const series = json.properties?.timeseries || [];
      if (series.length === 0) throw new Error('Empty forecast series');

      const cur = series[0];
      const inst = cur.data.instant.details;
      const next1h = cur.data.next_1_hours || cur.data.next_6_hours || {};
      const symbol = next1h.summary?.symbol_code || 'cloudy';
      const temp = Math.round(inst.air_temperature);
      const windMs = Math.round(inst.wind_speed || 0);
      const windDeg = Math.round(inst.wind_from_direction || 0);
      const humidityPct = Math.round(inst.relative_humidity || 50);
      const pressureHpa = Math.round(inst.air_pressure_at_sea_level || 1013);
      const pressureMmHg = Math.round(pressureHpa * 0.750062);

      // Apparent temperature (Steadman / wind chill)
      const e = (humidityPct / 100) * 6.105 * Math.exp((17.27 * inst.air_temperature) / (237.7 + inst.air_temperature));
      const feelsLikeC = Math.round(inst.air_temperature + 0.33 * e - 0.7 * windMs - 4.0);
      const dewPointC = Math.round(inst.air_temperature - (100 - humidityPct) / 5);

      const hourly = series.slice(0, 24).map((pt: any, idx: number) => {
        const d = new Date(pt.time);
        const hr = `${String(d.getHours()).padStart(2, '0')}:00`;
        const pNext = pt.data.next_1_hours || pt.data.next_6_hours || {};
        return {
          timeIso: pt.time,
          hourLabel: idx === 0 ? 'Сейчас' : hr,
          tempC: Math.round(pt.data.instant.details.air_temperature),
          symbol: pNext.summary?.symbol_code || 'cloudy',
          precipMm: Number((pNext.details?.precipitation_amount ?? 0).toFixed(1)),
        };
      });

      const byDay = new Map<string, { temps: number[]; symbols: string[]; precip: number }>();
      for (const pt of series) {
        const dayKey = pt.time.slice(0, 10);
        const entry = byDay.get(dayKey) || { temps: [], symbols: [], precip: 0 };
        entry.temps.push(pt.data.instant.details.air_temperature);
        const pSym = pt.data.next_1_hours?.summary?.symbol_code || pt.data.next_6_hours?.summary?.symbol_code;
        if (pSym) entry.symbols.push(pSym);
        entry.precip += pt.data.next_1_hours?.details?.precipitation_amount ?? 0;
        byDay.set(dayKey, entry);
      }

      const daily = Array.from(byDay.entries())
        .slice(0, 7)
        .map(([dateIso, info]) => {
          const d = new Date(dateIso + 'T12:00:00Z');
          const dayLabel = d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric' });
          return {
            dateIso,
            dayLabel,
            minC: Math.round(Math.min(...info.temps)),
            maxC: Math.round(Math.max(...info.temps)),
            symbol: info.symbols[Math.floor(info.symbols.length / 2)] || 'cloudy',
            precipMm: Math.round(info.precip * 10) / 10,
          };
        });

      const precip24hMm = Math.round(hourly.reduce((acc: number, h: any) => acc + h.precipMm, 0) * 10) / 10;
      const rainInNextHour = Boolean(
        (hourly[0]?.precipMm > 0.1 || hourly[1]?.precipMm > 0.1) &&
          (symbol.includes('rain') || symbol.includes('snow') || symbol.includes('sleet'))
      );

      const pressureFuture = series[6]?.data?.instant?.details?.air_pressure_at_sea_level ?? pressureHpa;
      const pressureTrend = pressureFuture - pressureHpa > 1 ? 'rising' : pressureFuture - pressureHpa < -1 ? 'falling' : 'steady';
      const sun = computeSunriseSunset(lat, new Date());
      const nowHr = new Date().getHours();
      const isNight = nowHr < 7 || nowHr >= 20;

      const forecast = {
        city: { id, name, country, lat, lon },
        currentTempC: temp,
        feelsLikeC,
        conditionCode: symbol,
        conditionLabel: mapMetSymbolToLabel(symbol),
        isNight,
        todayMinC: daily[0]?.minC ?? temp - 2,
        todayMaxC: daily[0]?.maxC ?? temp + 2,
        windMs,
        windDeg,
        humidityPct,
        dewPointC,
        pressureHpa,
        pressureMmHg,
        pressureTrend,
        sunrise: sun.sunrise,
        sunset: sun.sunset,
        precip24hMm,
        uvIndex: isNight ? 0 : symbol.includes('clear') ? 3 : 1,
        uvMaxTomorrow: 2,
        rainSummary: rainInNextHour
          ? `${mapMetSymbolToLabel(symbol)} в ближайший час · ночью до ${daily[0]?.minC ?? temp}°`
          : `Осадков в ближайший час не ожидается · ночью до ${daily[0]?.minC ?? temp}°`,
        rainInNextHour,
        hourly,
        daily,
        fetchedAt: Date.now(),
      };

      weatherCache.set(cacheKey, { ts: Date.now(), data: forecast });
      res.json(forecast);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Weather fetch failed' });
    }
  });

  // Real LRCLIB synced lyrics endpoint
  app.get('/api/media/lyrics', async (req, res) => {
    const artist = String(req.query.artist || '').trim();
    const title = String(req.query.title || '').trim();
    if (!artist || !title) {
      res.json({ syncedLyrics: null, plainLyrics: null });
      return;
    }
    try {
      const url = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`;
      const resp = await fetch(url, { headers: { 'User-Agent': 'IslandDesktop/1.2.14' } });
      if (!resp.ok) {
        res.json({ syncedLyrics: null, plainLyrics: null });
        return;
      }
      const data = (await resp.json()) as any;
      res.json({
        syncedLyrics: data.syncedLyrics || null,
        plainLyrics: data.plainLyrics || null,
      });
    } catch {
      res.json({ syncedLyrics: null, plainLyrics: null });
    }
  });

  // AI key storage & live streaming proxy
  app.post('/api/ai/key', (req, res) => {
    const { scope = 'ai', apiKey } = req.body;
    if (!apiKey) {
      res.status(400).json({ error: 'API key required' });
      return;
    }
    setKv(`secret_${scope}_key`, apiKey);
    const settings = getKv('settings', DEFAULT_SETTINGS);
    if (scope === 'ai') settings.ai.hasKey = true;
    if (scope === 'stt') settings.stt.hasKey = true;
    setKv('settings', settings);
    res.json({ ok: true });
  });

  app.delete('/api/ai/key', (req, res) => {
    const scope = String(req.query.scope || 'ai');
    db.prepare('DELETE FROM kv_store WHERE key = ?').run(`secret_${scope}_key`);
    const settings = getKv('settings', DEFAULT_SETTINGS);
    if (scope === 'ai') settings.ai.hasKey = Boolean(process.env.GEMINI_API_KEY);
    if (scope === 'stt') settings.stt.hasKey = false;
    setKv('settings', settings);
    res.json({ ok: true });
  });

  app.post('/api/ai/test', async (req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const baseUrl = req.body.baseUrl || settings.ai.baseUrl;
    const provider = req.body.provider || settings.ai.provider;
    const savedKey = getKv<string>('secret_ai_key', '') || (provider === 'gemini' ? process.env.GEMINI_API_KEY || '' : '');
    if (!savedKey && provider !== 'ollama') {
      res.status(400).json({ ok: false, error: 'Ключ API не сохранён' });
      return;
    }
    try {
      if (provider === 'gemini') {
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(savedKey)}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as any;
        const models = (data.models || []).map((m: any) => String(m.name).replace('models/', '')).slice(0, 25);
        res.json({ ok: true, models });
        return;
      }
      const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, {
        headers: savedKey ? { Authorization: `Bearer ${savedKey}` } : {},
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as any;
      const models = (data.data || []).map((m: any) => m.id).slice(0, 30);
      res.json({ ok: true, models });
    } catch (err: any) {
      res.status(502).json({ ok: false, error: err?.message || 'Connection failed' });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const { messages = [], threadId, title } = req.body;
    const provider = settings.ai.provider;
    const baseUrl = settings.ai.baseUrl.replace(/\/$/, '');
    const model = settings.ai.model;
    const apiKey =
      getKv<string>('secret_ai_key', '') || (process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY : '');

    if (threadId) {
      db.prepare(
        'INSERT INTO chat_threads (id, title, messages_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, messages_json = excluded.messages_json, updated_at = excluded.updated_at'
      ).run(threadId, title || 'Диалог', JSON.stringify(messages), Date.now());
    }

    if (!apiKey && provider !== 'ollama') {
      res.status(400).json({ error: 'Не задан API-ключ в Настройках → ИИ' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      if (provider === 'gemini' || (!getKv<string>('secret_ai_key', '') && process.env.GEMINI_API_KEY)) {
        const geminiModel = model.includes('gemini') ? model : 'gemini-2.5-flash';
        const contents = messages.map((m: any) => {
          const parts: any[] = [];
          if (m.text) parts.push({ text: m.text });
          for (const att of m.attachments || []) {
            if (att.extractedText) parts.push({ text: `[Файл ${att.name}]:\n${att.extractedText}` });
            if (att.dataUrl && att.dataUrl.startsWith('data:')) {
              const [meta, b64] = att.dataUrl.split(',');
              const mime = meta.match(/data:([^;]+)/)?.[1] || 'image/png';
              parts.push({ inline_data: { mime_type: mime, data: b64 } });
            }
          }
          return { role: m.role === 'assistant' ? 'model' : 'user', parts };
        });

        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents }),
          }
        );

        if (!upstream.ok || !upstream.body) {
          res.write(`data: ${JSON.stringify({ error: `Gemini HTTP ${upstream.status}` })}\n\n`);
          res.end();
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === '[DONE]') continue;
            try {
              const parsed = JSON.parse(raw);
              const delta = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
              if (delta) res.write(`data: ${JSON.stringify({ delta })}\n\n`);
            } catch { /* ignore partial */ }
          }
        }
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
        return;
      }

      // OpenAI-compatible SSE stream
      const formattedMsgs = messages.map((m: any) => {
        const contentParts: any[] = [];
        if (m.text) contentParts.push({ type: 'text', text: m.text });
        for (const att of m.attachments || []) {
          if (att.extractedText) contentParts.push({ type: 'text', text: `[Файл ${att.name}]:\n${att.extractedText}` });
          if (att.dataUrl) contentParts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
        }
        return {
          role: m.role,
          content: contentParts.length === 1 && contentParts[0].type === 'text' ? contentParts[0].text : contentParts,
        };
      });

      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ model, messages: formattedMsgs, stream: true }),
      });

      if (!upstream.ok || !upstream.body) {
        const errText = await upstream.text().catch(() => '');
        res.write(`data: ${JSON.stringify({ error: `HTTP ${upstream.status} ${errText.slice(0, 120)}` })}\n\n`);
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          if (raw === '[DONE]') {
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            continue;
          }
          try {
            const parsed = JSON.parse(raw);
            const delta = parsed.choices?.[0]?.delta?.content || '';
            if (delta) res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          } catch { /* ignore partial */ }
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err: any) {
      res.write(`data: ${JSON.stringify({ error: err?.message || 'AI request failed' })}\n\n`);
      res.end();
    }
  });

  app.post('/api/ai/threads', (req, res) => {
    const { id, title, messages } = req.body;
    db.prepare(
      'INSERT INTO chat_threads (id, title, messages_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, messages_json = excluded.messages_json, updated_at = excluded.updated_at'
    ).run(id, title, JSON.stringify(messages), Date.now());
    res.json({ ok: true });
  });

  // Voice-to-Text (Whisper / Gemini STT)
  app.post('/api/stt/transcribe', memUpload.single('audio'), async (req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const sttKey = getKv<string>('secret_stt_key', '');
    const savedAiKey = getKv<string>('secret_ai_key', '');
    const envGeminiKey = process.env.GEMINI_API_KEY || '';
    const aiKey = savedAiKey || envGeminiKey;
    const apiKey = settings.stt?.useAiKey ? (aiKey || sttKey) : (sttKey || aiKey);

    if (!apiKey) {
      res.status(400).json({ ok: false, error: 'NO_STT_KEY' });
      return;
    }

    let audioBuf: Buffer | null = req.file?.buffer || null;
    let mimeType = req.file?.mimetype || String(req.body?.mimeType || 'audio/webm');
    if (!audioBuf && typeof req.body?.audioBase64 === 'string' && req.body.audioBase64.length > 0) {
      const cleaned = req.body.audioBase64.replace(/^data:[^;]+;base64,/, '');
      audioBuf = Buffer.from(cleaned, 'base64');
    }
    if (!audioBuf || audioBuf.length === 0) {
      res.status(400).json({ ok: false, error: 'Empty audio buffer' });
      return;
    }

    try {
      const useGemini =
        settings.stt?.provider === 'gemini' ||
        (!sttKey && !savedAiKey && Boolean(envGeminiKey));

      if (useGemini) {
        const geminiModel = settings.stt?.model?.includes('gemini') ? settings.stt.model : 'gemini-2.5-flash';
        const langHint =
          settings.stt?.language && settings.stt.language !== 'auto'
            ? ` Language: ${settings.stt.language}.`
            : '';
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: `Transcribe this speech accurately and return ONLY the plain transcript text without quotes or commentary.${langHint}` },
                    { inline_data: { mime_type: mimeType.split(';')[0] || 'audio/webm', data: audioBuf.toString('base64') } },
                  ],
                },
              ],
            }),
          }
        );
        if (!resp.ok) {
          const errText = await resp.text().catch(() => '');
          res.status(502).json({ ok: false, error: `Gemini STT HTTP ${resp.status} ${errText.slice(0, 120)}` });
          return;
        }
        const data = (await resp.json()) as any;
        const text = String(data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        res.json({ ok: true, text });
        return;
      }

      const baseUrl = String(settings.stt?.baseUrl || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
      const model = settings.stt?.model || 'whisper-large-v3-turbo';
      const cleanMime = mimeType.split(';')[0] || 'audio/webm';
      const ext = cleanMime.includes('wav') ? 'wav' : cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(audioBuf)], { type: cleanMime }), `dictation.${ext}`);
      form.append('model', model);
      if (settings.stt?.language && settings.stt.language !== 'auto') {
        form.append('language', settings.stt.language);
      }

      const resp = await fetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        res.status(502).json({ ok: false, error: `STT HTTP ${resp.status} ${errText.slice(0, 140)}` });
        return;
      }
      const data = (await resp.json()) as any;
      res.json({ ok: true, text: String(data.text || '').trim() });
    } catch (err: any) {
      res.status(502).json({ ok: false, error: err?.message || 'Transcription failed' });
    }
  });

  // Web OCR via configured Vision AI (never fake text)
  app.post('/api/ocr', async (req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const savedAiKey = getKv<string>('secret_ai_key', '');
    const envGeminiKey = process.env.GEMINI_API_KEY || '';
    const apiKey = savedAiKey || envGeminiKey;
    const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';

    if (!imageDataUrl.startsWith('data:image/')) {
      res.status(400).json({ ok: false, error: 'Invalid image payload' });
      return;
    }
    if (!apiKey && settings.ai.provider !== 'ollama') {
      res.status(400).json({ ok: false, error: 'NO_OCR_KEY' });
      return;
    }

    try {
      const useGemini = settings.ai.provider === 'gemini' || (!savedAiKey && Boolean(envGeminiKey));
      if (useGemini) {
        const [meta, b64] = imageDataUrl.split(',');
        const mime = meta.match(/data:([^;]+)/)?.[1] || 'image/png';
        const geminiModel = settings.ai.model.includes('gemini') ? settings.ai.model : 'gemini-2.5-flash';
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: 'Extract all visible text from this screenshot region verbatim. Preserve line breaks. Return only the extracted text, or empty string if there is no readable text.' },
                    { inline_data: { mime_type: mime, data: b64 } },
                  ],
                },
              ],
            }),
          }
        );
        if (!resp.ok) {
          res.status(502).json({ ok: false, error: `Gemini OCR HTTP ${resp.status}` });
          return;
        }
        const data = (await resp.json()) as any;
        const text = String(data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        res.json({ ok: true, text });
        return;
      }

      const baseUrl = settings.ai.baseUrl.replace(/\/$/, '');
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: settings.ai.model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Extract all visible text from this screenshot verbatim. Return only the extracted text.' },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
        }),
      });
      if (!resp.ok) {
        res.status(502).json({ ok: false, error: `Vision OCR HTTP ${resp.status}` });
        return;
      }
      const data = (await resp.json()) as any;
      const text = String(data.choices?.[0]?.message?.content || '').trim();
      res.json({ ok: true, text });
    } catch (err: any) {
      res.status(502).json({ ok: false, error: err?.message || 'OCR failed' });
    }
  });

  // Real GitHub Releases update check
  app.get('/api/updates/check', async (req, res) => {
    const settings = getKv('settings', DEFAULT_SETTINGS);
    const repo = String(req.query.repo || settings.githubRepo || 'exuupery/island').trim();
    if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
      res.status(400).json({ ok: false, currentVersion: '1.2.14', error: 'Invalid GitHub repository format' });
      return;
    }
    try {
      const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { 'User-Agent': 'IslandDesktop/1.2.14' },
      });
      if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}`);
      const data = (await resp.json()) as any;
      res.json({
        ok: true,
        currentVersion: '1.2.14',
        latestTag: data.tag_name,
        name: data.name,
        body: data.body,
        htmlUrl: data.html_url,
        publishedAt: data.published_at,
      });
    } catch (err: any) {
      res.status(502).json({ ok: false, currentVersion: '1.2.14', error: err?.message || 'Check failed' });
    }
  });

  // Wallpapers (Web dev fallback)
  app.get('/api/wallpapers', (req, res) => {
    const settings = getKv<any>('settings', DEFAULT_SETTINGS);
    const override = typeof req.query.folder === 'string' ? req.query.folder : undefined;
    const folder = resolveWallpaperFolder(override, settings.wallpaperFolder);
    res.json(scanWallpapersInDir(folder));
  });

  app.post('/api/wallpapers/folder', (req, res) => {
    const folderRaw = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    if (!folderRaw) {
      res.json(null);
      return;
    }
    const resolved = path.resolve(folderRaw);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      res.status(400).json({ error: 'Папка не найдена' });
      return;
    }
    const current = getKv<any>('settings', DEFAULT_SETTINGS);
    setKv('settings', { ...current, wallpaperFolder: resolved });
    res.json(scanWallpapersInDir(resolved));
  });

  app.get('/api/wallpaper/thumb/:id', (req, res) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{32}$/i.test(id)) {
      res.status(400).send('Invalid wallpaper id');
      return;
    }
    const filePath = wallpaperRegistry.get(id);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).send('Not found');
      return;
    }
    const kind = classifyWallpaperExt(path.extname(filePath));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (kind === 'picture') {
      res.sendFile(filePath);
      return;
    }
    res.type('image/svg+xml').send(
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#131926"/><stop offset="100%" stop-color="#283B66"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><polygon points="218,104 274,135 218,166" fill="#F2F5FB" fill-opacity="0.82"/></svg>'
    );
  });

  app.get('/api/wallpaper/media/:id', (req, res) => {
    const id = req.params.id;
    if (!/^[a-f0-9]{32}$/i.test(id)) {
      res.status(400).send('Invalid wallpaper id');
      return;
    }
    const filePath = wallpaperRegistry.get(id);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(filePath);
  });

  app.get('/api/wallpapers/monitors', (_req, res) => {
    res.json([
      {
        index: 0,
        id: 'primary',
        name: 'Монитор 1',
        width: 1920,
        height: 1080,
        isPrimary: true,
      },
    ]);
  });

  app.post('/api/wallpapers/apply', (req, res) => {
    const filePathRaw = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
    const requestedKind = req.body?.kind === 'live' ? 'live' : 'picture';
    const monitorIndex = typeof req.body?.monitorIndex === 'number' ? req.body.monitorIndex : null;
    const syncAccent = Boolean(req.body?.syncAccent);

    if (!filePathRaw || !fs.existsSync(filePathRaw)) {
      res.status(404).json({ error: 'Файл обоев не найден' });
      return;
    }
    const detected = classifyWallpaperExt(path.extname(filePathRaw));
    if (!detected) {
      res.status(400).json({ error: 'Неподдерживаемый формат обоев' });
      return;
    }
    const kind = requestedKind === detected ? requestedKind : detected;
    const id = computeWallpaperId(filePathRaw);
    wallpaperRegistry.set(id, filePathRaw);

    let accentColor: string | null = null;
    if (syncAccent) {
      const palette = ['#6E87FF', '#58D1FF', '#A78BFA', '#34D399', '#F472B6', '#F59E0B'];
      const hashByte = crypto.createHash('md5').update(filePathRaw).digest()[0];
      accentColor = palette[hashByte % palette.length];
    }

    const current = getKv<any>('settings', DEFAULT_SETTINGS);
    const updated = {
      ...current,
      activeWallpaperPath: filePathRaw,
      activeWallpaperKind: kind,
      wallpaperMonitorIndex: monitorIndex,
      ...(accentColor ? { accentColor } : {}),
    };
    setKv('settings', updated);
    res.json({ ok: true, kind, path: filePathRaw, accentColor });
  });

  app.post('/api/wallpapers/stop-live', (_req, res) => {
    const current = getKv<any>('settings', DEFAULT_SETTINGS);
    if (current.activeWallpaperKind === 'live') {
      setKv('settings', {
        ...current,
        activeWallpaperPath: null,
        activeWallpaperKind: null,
      });
    }
    res.json({ ok: true });
  });

  // Web preview fallback for revealing downloaded files & inspecting dock windows
  const webDockWindows = [
    {
      hwnd: 1001,
      pid: 4120,
      title: 'Windows Terminal',
      exeName: 'WindowsTerminal.exe',
      exePath: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal\\WindowsTerminal.exe',
      isActive: true,
      isMinimized: false,
    },
    {
      hwnd: 1002,
      pid: 6240,
      title: 'Проводник — Загрузки',
      exeName: 'explorer.exe',
      exePath: 'C:\\Windows\\explorer.exe',
      isActive: false,
      isMinimized: false,
    },
    {
      hwnd: 1003,
      pid: 7890,
      title: 'Visual Studio Code',
      exeName: 'Code.exe',
      exePath: 'C:\\Users\\User\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
      isActive: false,
      isMinimized: true,
    },
  ];

  app.get('/api/dock/windows', (_req, res) => {
    res.json(webDockWindows);
  });

  app.post('/api/dock/action', (req, res) => {
    const hwnd = Number(req.body?.hwnd);
    const target = webDockWindows.find((w) => w.hwnd === hwnd);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Window not found' });
      return;
    }
    if (target.isActive && !target.isMinimized) {
      target.isActive = false;
      target.isMinimized = true;
    } else {
      for (const w of webDockWindows) {
        w.isActive = w.hwnd === hwnd;
      }
      target.isMinimized = false;
    }
    res.json({ ok: true, windows: webDockWindows });
  });

  app.post('/api/system/reveal', (req, res) => {
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath : null;
    const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath : null;
    res.json({
      ok: true,
      filePath,
      folderPath: folderPath || path.join(os.homedir(), 'Downloads'),
    });
  });

  // Mount Vite or static dist
  let vite: Awaited<ReturnType<typeof createViteServer>> | null = null;
  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'))) {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  } else {
    vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    wss.close();
    server.close(() => {
      Promise.resolve(vite?.close())
        .catch(() => {})
        .finally(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          process.exit(0);
        });
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  const listenWithRetry = (retriesLeft = 5): void => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (err.code === 'EADDRINUSE' && retriesLeft > 0) {
        setTimeout(() => listenWithRetry(retriesLeft - 1), 400);
        return;
      }
      console.error('Server listen error:', err);
      process.exit(1);
    };
    const onListening = () => {
      server.off('error', onError);
      console.log(`Island server listening on http://localhost:${PORT}`);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(PORT, '0.0.0.0');
  };

  listenWithRetry();
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
