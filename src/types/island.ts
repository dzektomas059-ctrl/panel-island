export type IslandTabId =
  | 'home'
  | 'clipboard'
  | 'shelf'
  | 'text'
  | 'chat'
  | 'note'
  | 'weather'
  | 'controls';

export type LanguageMode = 'system' | 'ru' | 'en';
export type ThemeMode = 'system' | 'dark' | 'light';

export type CharacterId =
  | 'liquid'
  | 'tail'
  | 'legs'
  | 'none'
  | 'pixel'
  | 'spark'
  | 'eyes'
  | 'jellyfish'
  | 'hamster'
  | 'campfire'
  | 'lens'
  | 'newton'
  | 'cat'
  | 'ghost'
  | 'fox'
  | 'owl'
  | 'frog'
  | 'panda'
  | 'robot'
  | 'cloud'
  | 'planet'
  | 'wave'
  | 'flame'
  | 'compass'
  | 'clockwork'
  | 'snowman'
  | 'santa'
  | 'bullfinch'
  | 'gingerbread'
  | 'reindeer';

export type CharacterReaction =
  | 'idle'
  | 'music'
  | 'thinking'
  | 'done'
  | 'attention'
  | 'file'
  | 'sleep';

export type LivePillStateId =
  | 'liquid_default'
  | 'clock_battery'
  | 'music'
  | 'system_load'
  | 'timer'
  | 'privacy_mic_cam'
  | 'voice_to_text'
  | 'screen_record'
  | 'download'
  | 'shelf_files'
  | 'character'
  | 'holiday';

export type MusicPillStyle = 'compact' | 'wide' | 'mini_player';

export type LiveEventCardType =
  | 'reminder'
  | 'timer_done'
  | 'dictated_text'
  | 'screenshot'
  | 'color_picker'
  | 'download_done'
  | 'headphones_low'
  | 'vpn_connected'
  | 'rain_warning'
  | 'dragshift_done';

export interface LiveEventCard {
  id: string;
  type: LiveEventCardType;
  title: string;
  subtitle: string;
  meta?: string;
  accentColor: string;
  imageUrl?: string;
  colorHex?: string;
  colorPalette?: string[];
  actionLabel?: string;
  secondaryLabel?: string;
  createdAt: number;
  payload?: Record<string, unknown>;
}

export interface MediaTrackState {
  id: string;
  sourceApp: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl: string;
  accentColor: string;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  volume: number;
}

export interface AudioOutputDevice {
  id: string;
  name: string;
  kind: 'speakers' | 'headphones' | 'monitor' | 'virtual';
  isDefault: boolean;
}

export interface AudioAppSession {
  pid: number;
  name: string;
  volume: number;
  muted: boolean;
  icon: string;
}

export interface AudioState {
  masterVolume: number;
  muted: boolean;
  micMuted: boolean;
  activeDeviceId: string;
  devices: AudioOutputDevice[];
  sessions: AudioAppSession[];
  inputDevices: { id: string; name: string; isDefault: boolean }[];
  selectedInputId: string;
}

export interface LauncherShortcut {
  id: string;
  name: string;
  target: string;
  kind: 'app' | 'folder' | 'url';
  iconKey: string;
  iconUrl?: string;
  hotkey?: string;
}

export interface InstalledAppItem {
  id: string;
  name: string;
  target: string;
  kind: 'app' | 'folder' | 'url';
  source: 'start_menu' | 'desktop' | 'registry' | 'uwp' | 'system';
  iconUrl?: string;
}

export interface DockWindowItem {
  hwnd: number;
  pid: number;
  title: string;
  exeName: string;
  exePath: string;
  iconUrl?: string;
  isActive: boolean;
  isMinimized: boolean;
}

export interface ClipboardItem {
  id: string;
  kind: 'text' | 'image' | 'file' | 'color';
  content: string;
  previewText: string;
  imageUrl?: string;
  filePath?: string;
  colorHex?: string;
  sourceApp: string;
  pinned: boolean;
  createdAt: number;
}

export interface ShelfItem {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  ext: string;
  source: 'pc' | 'phone';
  previewUrl?: string;
  downloadUrl: string;
  createdAt: number;
}

export interface NoteFolder {
  id: string;
  name: string;
  contentHtml: string;
  tasks: {
    id: string;
    text: string;
    done: boolean;
    highlight?: string;
    bold?: boolean;
    italic?: boolean;
    strike?: boolean;
    listType?: 'bullet' | 'ordered';
  }[];
  updatedAt: number;
}

export interface TimerState {
  label: string;
  totalSec: number;
  remainingSec: number;
  running: boolean;
  endTimeMs: number | null;
}

export interface ReminderItem {
  id: string;
  text: string;
  dueAt: number;
  repeatRule: 'none' | 'daily' | 'weekdays' | 'weekly';
  completed: boolean;
  snoozedUntil?: number;
}

export interface WeatherCity {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
}

export interface WeatherHourlyPoint {
  timeIso: string;
  hourLabel: string;
  tempC: number;
  symbol: string;
  precipMm: number;
}

export interface WeatherDailyPoint {
  dateIso: string;
  dayLabel: string;
  minC: number;
  maxC: number;
  symbol: string;
  precipMm: number;
}

export interface WeatherForecast {
  city: WeatherCity;
  currentTempC: number;
  feelsLikeC: number;
  conditionCode: string;
  conditionLabel: string;
  isNight: boolean;
  todayMinC: number;
  todayMaxC: number;
  windMs: number;
  windDeg: number;
  humidityPct: number;
  dewPointC: number;
  pressureHpa: number;
  pressureMmHg: number;
  pressureTrend: 'rising' | 'falling' | 'steady';
  sunrise: string;
  sunset: string;
  precip24hMm: number;
  uvIndex: number;
  uvMaxTomorrow: number;
  rainSummary: string;
  rainInNextHour: boolean;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  fetchedAt: number;
}

export interface SystemMetrics {
  cpuPct: number;
  ramPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  gpuPct: number;
  netDownMbps: number;
  netUpKbps: number;
  batteryPct: number;
  batteryStatus: 'charging' | 'discharging' | 'ac';
  batteryRemainingMin: number | null;
  headphoneName: string | null;
  headphonePct: number | null;
  micInUse: boolean;
  camInUse: boolean;
  micApp?: string;
  camApp?: string;
  hostname: string;
}

export interface MonitorBrightness {
  id: string;
  name: string;
  brightness: number;
  supportsDdc: boolean;
}

export interface WifiNetwork {
  ssid: string;
  signal: number;
  secured: boolean;
  connected: boolean;
}

export interface BluetoothDevice {
  id: string;
  name: string;
  kind: 'headphones' | 'mouse' | 'keyboard' | 'speaker' | 'other';
  connected: boolean;
  batteryPct: number | null;
}

export interface SystemControlsState {
  wifiEnabled: boolean;
  wifiSsid: string;
  wifiNetworks: WifiNetwork[];
  bluetoothEnabled: boolean;
  bluetoothDevices: BluetoothDevice[];
  windowsDarkTheme: boolean;
  vpnConnected: boolean;
  vpnProvider: string;
  vpnCountry: string;
  vpnIp: string;
  monitors: MonitorBrightness[];
}

export type AiProviderId =
  | 'groq'
  | 'gemini'
  | 'openrouter'
  | 'deepseek'
  | 'openai'
  | 'ollama'
  | 'custom';

export interface AiProviderConfig {
  provider: AiProviderId;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  proxyUrl: string;
  webMode: 'island' | 'gemini' | 'deepseek' | 'chatgpt';
}

export interface VoiceToTextConfig {
  provider: 'groq' | 'gemini' | 'openai' | 'custom';
  baseUrl: string;
  model: string;
  useAiKey: boolean;
  hasKey: boolean;
  language: 'auto' | 'ru' | 'en';
  autoPaste: boolean;
}

export interface ChatAttachment {
  id: string;
  name: string;
  kind: 'image' | 'document';
  mimeType: string;
  sizeLabel: string;
  dataUrl?: string;
  extractedText?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: ChatAttachment[];
  createdAt: number;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface ActiveDownloadState {
  active: boolean;
  fileName: string;
  filePath?: string;
  folderPath?: string;
  downloadedMb: number;
  totalMb: number;
  speedMbps: number;
  progressPct: number;
}

export interface HotkeyBinding {
  id: string;
  action: string;
  keys: string;
}

export interface IslandSettings {
  language: LanguageMode;
  theme: ThemeMode;
  accentColor: string;
  scalePct: number;
  collapsedOpacity: number;
  expandedOpacity: number;
  autoStart: boolean;
  hideInFullscreen: boolean;
  peekOverFullscreen: boolean;
  showInCaptures: boolean;
  gpuAcceleration: boolean;
  autoHide: boolean;
  throughMode: boolean;
  notchMode: boolean;
  hoverOpenDelayMs: number;
  showSeconds: boolean;
  character: CharacterId;
  characterScale: number;
  keepLiquidEdgeWithCharacter: boolean;
  holidayMode: 'off' | 'winter' | 'always';
  holidaySnowOnScreen: boolean;
  holidayGarland: boolean;
  musicPillStyle: MusicPillStyle;
  lyricsEnabled: boolean;
  liveEvents: Record<LivePillStateId, boolean>;
  clipboardLimit: number;
  clipboardRetentionDays: number;
  clipboardAutoPaste: boolean;
  clipboardIgnoredApps: string[];
  enabledTabs: IslandTabId[];
  homeShowPlayer: boolean;
  homeShowVolume: boolean;
  homeShowActions: boolean;
  homeShowLauncher: boolean;
  githubRepo: string;
  wallpaperFolder?: string;
  activeWallpaperPath?: string;
  activeWallpaperKind?: WallpaperKind;
  wallpaperSyncAccent?: boolean;
  wallpaperMonitorIndex?: number | null;
  dockTheme?: DockThemeId;
  dockWidgets?: DockWidgetId[];
  ai: AiProviderConfig;
  stt: VoiceToTextConfig;
  hotkeys: HotkeyBinding[];
}

export type WallpaperKind = 'picture' | 'live';

export interface WallpaperItem {
  id: string;
  name: string;
  fileName: string;
  path: string;
  kind: WallpaperKind;
  ext: string;
  sizeBytes: number;
  modifiedAt: number;
  thumbUrl: string;
  mediaUrl: string;
}

export interface WallpaperListResponse {
  folder: string;
  items: WallpaperItem[];
}

export interface WallpaperMonitorInfo {
  index: number;
  id: string;
  name: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface ApplyWallpaperResult {
  ok: boolean;
  kind: WallpaperKind;
  path: string;
  accentColor?: string;
}

export type SettingsSectionId =
  | 'character'
  | 'holidays'
  | 'general'
  | 'autostart'
  | 'hotkeys'
  | 'ai'
  | 'voice'
  | 'weather'
  | 'sound'
  | 'live_events'
  | 'clipboard'
  | 'modules'
  | 'updates';

export type SelectionOverlayMode =
  | 'region_screenshot'
  | 'ocr'
  | 'qr_scan'
  | 'color_picker'
  | 'record_region';

export type DragShiftPage = 'images' | 'pdf';

export type DragShiftFileCategory = 'image' | 'pdf' | 'mixed' | 'unknown';

export type DragShiftActionId =
  | 'to_jpg'
  | 'to_png'
  | 'to_webp'
  | 'to_ico'
  | 'compress'
  | 'resize_50'
  | 'resize_1920'
  | 'strip_exif'
  | 'images_to_pdf'
  | 'pdf_merge'
  | 'pdf_split'
  | 'pdf_rotate_90';

export interface DragShiftSectorSpec {
  id: DragShiftActionId;
  label: string;
  badge: string;
  accent: string;
  enabled: boolean;
}

export interface DragShiftOpenPayload {
  page: DragShiftPage;
  files: string[];
  category: DragShiftFileCategory;
  cursorX?: number;
  cursorY?: number;
}

export interface DragShiftHoverPayload {
  localX: number;
  localY: number;
}

export interface DragShiftResultPayload {
  action: DragShiftActionId;
  actionLabel: string;
  outputPath: string;
  outputName: string;
  createdPaths: string[];
  inputCount: number;
  beforeBytes: number;
  afterBytes: number;
  folderPath?: string;
}

export type DockThemeId = 'midnight' | 'liquid' | 'white';

export type DockWidgetId =
  | 'media'
  | 'volume'
  | 'wifi'
  | 'bluetooth'
  | 'focus'
  | 'notes'
  | 'stats'
  | 'progress'
  | 'clock'
  | 'battery';

export type DockWidgetCategory =
  | 'all'
  | 'clocks'
  | 'productivity'
  | 'system'
  | 'media';

export type DockCommandPayload =
  | { kind: 'open_tab'; tab: IslandTabId }
  | { kind: 'timer_toggle' }
  | { kind: 'timer_reset' }
  | { kind: 'open_command_bar' }
  | { kind: 'open_all_widgets' }
  | { kind: 'media_switch_session' };

export interface DockSnapshotPayload {
  timer?: TimerState;
  forecast?: WeatherForecast | null;
  notes?: NoteFolder[];
  metrics?: SystemMetrics;
  media?: MediaTrackState;
  mediaSessions?: MediaTrackState[];
  audio?: AudioState;
  controls?: SystemControlsState;
}


