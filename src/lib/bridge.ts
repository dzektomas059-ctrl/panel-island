import type {
  ApplyWallpaperResult,
  AudioState,
  ChatMessage,
  ChatThread,
  ClipboardItem,
  DockCommandPayload,
  DockSnapshotPayload,
  DockWindowItem,
  DragShiftActionId,
  DragShiftResultPayload,
  InstalledAppItem,
  IslandSettings,
  LauncherShortcut,
  MediaTrackState,
  NoteFolder,
  ReminderItem,
  SettingsSectionId,
  ShelfItem,
  SystemControlsState,
  SystemMetrics,
  WallpaperKind,
  WallpaperListResponse,
  WallpaperMonitorInfo,
  WeatherCity,
  WeatherForecast,
} from '../types/island';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export interface BootstrapPayload {
  settings: IslandSettings;
  controls: SystemControlsState;
  audio: AudioState;
  osLocale?: string;
  clipboard: ClipboardItem[];
  shelf: ShelfItem[];
  notes: NoteFolder[];
  reminders: ReminderItem[];
  shortcuts: LauncherShortcut[];
  cities: WeatherCity[];
  chatThreads: ChatThread[];
}

export interface CaptureResultPayload {
  dataUrl: string;
  width: number;
  height: number;
  filePath?: string;
  originX?: number;
  originY?: number;
}

export const bridge = {
  async bootstrap(): Promise<BootstrapPayload> {
    if (isTauriRuntime()) {
      return tauriInvoke<BootstrapPayload>('bootstrap_app');
    }
    const res = await fetch('/api/bootstrap');
    if (!res.ok) throw new Error('Bootstrap failed');
    return res.json();
  },

  async saveSettings(partial: Partial<IslandSettings>): Promise<IslandSettings> {
    if (isTauriRuntime()) {
      return tauriInvoke<IslandSettings>('update_settings', { patch: partial });
    }
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    return res.json();
  },

  async getAutostart(): Promise<boolean> {
    if (isTauriRuntime()) {
      return tauriInvoke<boolean>('get_windows_autostart');
    }
    const res = await fetch('/api/bootstrap');
    if (!res.ok) return false;
    const data = (await res.json()) as BootstrapPayload;
    return Boolean(data.settings?.autoStart);
  },

  async setAutostart(enabled: boolean): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('set_windows_autostart', { enabled });
      return;
    }
    await this.saveSettings({ autoStart: enabled });
  },

  async getSystemMetrics(): Promise<SystemMetrics> {
    if (isTauriRuntime()) {
      return tauriInvoke<SystemMetrics>('get_system_metrics');
    }
    const res = await fetch('/api/system/metrics');
    return res.json();
  },

  async getSystemControls(forceRefresh = false): Promise<SystemControlsState> {
    if (isTauriRuntime()) {
      return tauriInvoke<SystemControlsState>('get_system_controls', { forceRefresh });
    }
    const res = await fetch(`/api/system/controls?refresh=${forceRefresh ? '1' : '0'}`);
    if (!res.ok) throw new Error('Не удалось получить состояние системы');
    return res.json();
  },

  async updateControls(patch: Partial<SystemControlsState>): Promise<SystemControlsState> {
    if (isTauriRuntime()) {
      return tauriInvoke<SystemControlsState>('update_system_controls', { patch });
    }
    const res = await fetch('/api/system/controls', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => 'Ошибка обновления параметров');
      throw new Error(msg);
    }
    return res.json();
  },

  async connectWifiNetwork(ssid: string): Promise<SystemControlsState> {
    if (isTauriRuntime()) {
      return tauriInvoke<SystemControlsState>('connect_wifi_network', { ssid });
    }
    const res = await fetch('/api/system/controls/wifi/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ssid }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Не удалось подключиться к Wi-Fi');
    }
    return res.json();
  },

  async openTaskManager(): Promise<{
    ok: boolean;
    mode: 'tauri' | 'web';
    hostname?: string;
    cpuCount?: number;
    memUsedPct?: number;
    totalMemGb?: number;
    uptimeSec?: number;
    processes?: Array<{ pid: number; name: string; cpu: number; mem: number }>;
  }> {
    if (isTauriRuntime()) {
      await tauriInvoke('launch_task_manager');
      return { ok: true, mode: 'tauri' };
    }
    const res = await fetch('/api/system/task-manager', { method: 'POST' });
    if (!res.ok) throw new Error('Не удалось открыть Диспетчер задач');
    return res.json();
  },

  async openBluetoothSettings(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('open_bluetooth_settings');
    }
  },

  async openVpnSettings(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('open_vpn_settings');
    }
  },

  async getAudioState(): Promise<AudioState> {
    if (isTauriRuntime()) {
      return tauriInvoke<AudioState>('get_audio_state');
    }
    const res = await fetch('/api/system/audio');
    if (!res.ok) throw new Error('Не удалось получить аудиоустройства');
    return res.json();
  },

  async updateAudio(patch: Partial<AudioState>): Promise<AudioState> {
    if (isTauriRuntime()) {
      return tauriInvoke<AudioState>('update_audio_state', { patch });
    }
    const res = await fetch('/api/system/audio', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => 'Ошибка обновления звука');
      throw new Error(msg);
    }
    return res.json();
  },

  async setAudioSessionVolume(pid: number, volume: number, muted?: boolean): Promise<AudioState> {
    if (isTauriRuntime()) {
      return tauriInvoke<AudioState>('set_audio_session_volume', { pid, volume, muted });
    }
    const res = await fetch('/api/system/audio/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid, volume, muted }),
    });
    if (!res.ok) throw new Error('Не удалось изменить громкость приложения');
    return res.json();
  },

  async getSmtcMedia(): Promise<MediaTrackState | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<MediaTrackState | null>('get_smtc_media');
    }
    return null;
  },

  async getSmtcSessions(): Promise<MediaTrackState[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<MediaTrackState[]>('get_smtc_sessions');
    }
    return [];
  },

  async switchSmtcSession(sessionId: string): Promise<MediaTrackState | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<MediaTrackState | null>('switch_smtc_session', { sessionId });
    }
    return null;
  },

  async mediaCommand(command: 'play_pause' | 'next' | 'prev' | 'seek', positionSec?: number): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('send_media_command', { command, positionSec });
    }
  },

  async addClipboardItem(item: Partial<ClipboardItem>): Promise<ClipboardItem> {
    if (isTauriRuntime()) {
      return tauriInvoke<ClipboardItem>('add_clipboard_item', { item });
    }
    const res = await fetch('/api/clipboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    return res.json();
  },

  async togglePinClipboard(id: string, pinned: boolean): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('pin_clipboard_item', { id, pinned });
      return;
    }
    await fetch(`/api/clipboard/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned }),
    });
  },

  async deleteClipboard(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_clipboard_item', { id });
      return;
    }
    await fetch(`/api/clipboard/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async readSystemClipboardText(): Promise<string | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<string | null>('read_system_clipboard_text');
    }
    if (navigator.clipboard?.readText) {
      return navigator.clipboard.readText().catch(() => null);
    }
    return null;
  },

  async pasteIntoActiveWindow(text: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('paste_text_to_active_window', { text });
      return;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text).catch(() => {});
    }
  },

  async uploadShelfFiles(files: File[], source: 'pc' | 'phone' = 'pc'): Promise<ShelfItem[]> {
    if (isTauriRuntime()) {
      const payload = await Promise.all(
        files.map(async (f) => {
          const buf = await f.arrayBuffer();
          return {
            name: f.name,
            mimeType: f.type || undefined,
            bytesBase64: uint8ToBase64(new Uint8Array(buf)),
          };
        })
      );
      return tauriInvoke<ShelfItem[]>('upload_shelf_files', { files: payload, source });
    }
    const fd = new FormData();
    fd.append('source', source);
    for (const f of files) fd.append('files', f);
    const res = await fetch('/api/shelf/upload', { method: 'POST', body: fd });
    const data = await res.json();
    return data.items || [];
  },

  async deleteShelfItem(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_shelf_item', { id });
      return;
    }
    await fetch(`/api/shelf/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getPhoneSession(): Promise<{ token: string; shareUrl: string; qrDataUrl: string; connected: boolean }> {
    if (isTauriRuntime()) {
      return tauriInvoke('get_phone_share_session');
    }
    const res = await fetch('/api/phone/session');
    return res.json();
  },

  async disconnectPhone(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('disconnect_phone_share');
      return;
    }
    await fetch('/api/phone/disconnect', { method: 'POST' });
  },

  async saveNoteFolder(folder: NoteFolder): Promise<NoteFolder> {
    if (isTauriRuntime()) {
      return tauriInvoke<NoteFolder>('save_note_folder', { folder });
    }
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(folder),
    });
    return res.json();
  },

  async deleteNoteFolder(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_note_folder', { id });
      return;
    }
    await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async createReminder(text: string, dueAt: number, repeatRule: ReminderItem['repeatRule']): Promise<ReminderItem> {
    if (isTauriRuntime()) {
      return tauriInvoke<ReminderItem>('create_reminder', { text, dueAt, repeatRule });
    }
    const res = await fetch('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, dueAt, repeatRule }),
    });
    return res.json();
  },

  async updateReminder(id: string, patch: Partial<ReminderItem>): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('update_reminder', { id, patch });
      return;
    }
    await fetch(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  async deleteReminder(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_reminder', { id });
      return;
    }
    await fetch(`/api/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listInstalledApps(forceRefresh = false): Promise<InstalledAppItem[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<InstalledAppItem[]>('list_installed_apps', { forceRefresh });
    }
    const res = await fetch(`/api/apps/installed?refresh=${forceRefresh ? '1' : '0'}`);
    if (!res.ok) return [];
    return res.json();
  },

  async addShortcut(sc: Omit<LauncherShortcut, 'id'>): Promise<LauncherShortcut> {
    if (isTauriRuntime()) {
      return tauriInvoke<LauncherShortcut>('add_launcher_shortcut', { shortcut: sc });
    }
    const res = await fetch('/api/shortcuts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sc),
    });
    if (!res.ok) throw new Error('Не удалось добавить ярлык');
    return res.json();
  },

  async deleteShortcut(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_launcher_shortcut', { id });
      return;
    }
    await fetch(`/api/shortcuts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async launchShortcut(target: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('launch_target', { target });
      return;
    }
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.location.assign(target);
    }
  },

  async revealInFolder(filePath?: string, folderPath?: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('reveal_in_folder', {
        path: filePath ?? null,
        fallbackDir: folderPath ?? null,
      });
      return;
    }
    const res = await fetch('/api/system/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: filePath ?? null, folderPath: folderPath ?? null }),
    });
    if (!res.ok) {
      throw new Error('Не удалось открыть папку загрузок');
    }
  },

  async searchWeatherCities(q: string): Promise<WeatherCity[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<WeatherCity[]>('search_weather_cities', { q });
    }
    const res = await fetch(`/api/weather/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) return [];
    return res.json();
  },

  async addWeatherCity(city: WeatherCity): Promise<WeatherCity> {
    if (isTauriRuntime()) {
      return tauriInvoke<WeatherCity>('add_weather_city', { city });
    }
    const res = await fetch('/api/weather/cities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(city),
    });
    return res.json();
  },

  async removeWeatherCity(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('remove_weather_city', { id });
      return;
    }
    await fetch(`/api/weather/cities/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getWeatherForecast(city: WeatherCity): Promise<WeatherForecast> {
    if (isTauriRuntime()) {
      return tauriInvoke<WeatherForecast>('get_weather_forecast', { city });
    }
    const res = await fetch(
      `/api/weather/forecast?lat=${city.lat}&lon=${city.lon}&name=${encodeURIComponent(city.name)}&country=${encodeURIComponent(city.country)}&id=${encodeURIComponent(city.id)}`
    );
    if (!res.ok) throw new Error('Weather API unavailable');
    return res.json();
  },

  async getLyrics(artist: string, title: string): Promise<{ syncedLyrics: string | null; plainLyrics: string | null }> {
    if (isTauriRuntime()) {
      return tauriInvoke<{ syncedLyrics: string | null; plainLyrics: string | null }>('get_lyrics', {
        artist,
        title,
      });
    }
    const res = await fetch(`/api/media/lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`);
    if (!res.ok) return { syncedLyrics: null, plainLyrics: null };
    return res.json();
  },

  async saveAiKey(scope: 'ai' | 'stt', apiKey: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('save_secret_key', { scope, apiKey });
      return;
    }
    await fetch('/api/ai/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, apiKey }),
    });
  },

  async deleteAiKey(scope: 'ai' | 'stt'): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('delete_secret_key', { scope });
      return;
    }
    await fetch(`/api/ai/key?scope=${scope}`, { method: 'DELETE' });
  },

  async testAiConnection(provider: string, baseUrl: string): Promise<{ ok: boolean; models?: string[]; error?: string }> {
    if (isTauriRuntime()) {
      return tauriInvoke<{ ok: boolean; models?: string[]; error?: string }>('test_ai_connection', {
        provider,
        baseUrl,
      });
    }
    const res = await fetch('/api/ai/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, baseUrl }),
    });
    return res.json();
  },

  async streamAiChat(
    params: { threadId?: string; title?: string; messages: ChatMessage[] },
    onDelta: (chunk: string) => void,
    onDone: () => void,
    onError: (msg: string) => void
  ): Promise<void> {
    if (isTauriRuntime()) {
      const { listen } = await import('@tauri-apps/api/event');
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      await new Promise<void>((resolve) => {
        let finished = false;
        let unlistenDelta: (() => void) | null = null;
        let unlistenDone: (() => void) | null = null;
        let unlistenError: (() => void) | null = null;

        const cleanup = () => {
          unlistenDelta?.();
          unlistenDone?.();
          unlistenError?.();
        };

        const finish = (cb: () => void) => {
          if (finished) return;
          finished = true;
          cleanup();
          cb();
          resolve();
        };

        Promise.all([
          listen<{ requestId: string; delta: string }>('island://ai-delta', (ev) => {
            if (ev.payload?.requestId === requestId && ev.payload.delta) {
              onDelta(ev.payload.delta);
            }
          }),
          listen<{ requestId: string }>('island://ai-done', (ev) => {
            if (ev.payload?.requestId === requestId) {
              finish(onDone);
            }
          }),
          listen<{ requestId: string; error: string }>('island://ai-error', (ev) => {
            if (ev.payload?.requestId === requestId) {
              finish(() => onError(ev.payload.error || 'AI error'));
            }
          }),
        ])
          .then(([u1, u2, u3]) => {
            unlistenDelta = u1;
            unlistenDone = u2;
            unlistenError = u3;
            return tauriInvoke('stream_ai_chat', {
              requestId,
              threadId: params.threadId,
              title: params.title,
              messages: params.messages,
            });
          })
          .catch((err) => {
            finish(() => onError(err instanceof Error ? err.message : String(err)));
          });
      });
      return;
    }

    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      onError(errData.error || `HTTP ${res.status}`);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const ev = JSON.parse(raw);
          if (ev.error) onError(ev.error);
          if (ev.delta) onDelta(ev.delta);
          if (ev.done) onDone();
        } catch {
          /* ignore */
        }
      }
    }
  },

  async saveChatThread(thread: ChatThread): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('save_chat_thread', { thread });
      return;
    }
    await fetch('/api/ai/threads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(thread),
    });
  },

  async checkUpdates(
    repo: string
  ): Promise<{ ok: boolean; currentVersion: string; latestTag?: string; name?: string; body?: string; htmlUrl?: string; error?: string }> {
    if (isTauriRuntime()) {
      return tauriInvoke('check_updates', { repo });
    }
    const res = await fetch(`/api/updates/check?repo=${encodeURIComponent(repo)}`);
    return res.json();
  },

  async startVoiceCapture(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('start_voice_capture');
    }
  },

  async stopVoiceCapture(cancel: boolean): Promise<string | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<string | null>('stop_voice_capture', { cancel });
    }
    return null;
  },

  async transcribeAudio(
    audioBase64: string,
    mimeType: string
  ): Promise<{ ok: boolean; text?: string; error?: string }> {
    if (isTauriRuntime()) {
      return tauriInvoke<{ ok: boolean; text?: string; error?: string }>('transcribe_audio', {
        audioBase64,
        mimeType,
      });
    }
    const res = await fetch('/api/stt/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType }),
    });
    return res.json();
  },

  async captureFullscreen(): Promise<CaptureResultPayload> {
    return tauriInvoke<CaptureResultPayload>('capture_fullscreen');
  },

  async captureRegion(x: number, y: number, width: number, height: number): Promise<CaptureResultPayload> {
    return tauriInvoke<CaptureResultPayload>('capture_screen_region', { x, y, width, height });
  },

  async ocrRegion(x: number, y: number, width: number, height: number): Promise<string> {
    return tauriInvoke<string>('ocr_screen_region', { x, y, width, height });
  },

  async ocrWebImage(imageDataUrl: string): Promise<{ ok: boolean; text?: string; error?: string }> {
    const res = await fetch('/api/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl }),
    });
    return res.json();
  },

  async scanQrRegion(x: number, y: number, width: number, height: number): Promise<string> {
    return tauriInvoke<string>('scan_qr_screen_region', { x, y, width, height });
  },

  async pickScreenColor(x: number, y: number): Promise<{ hex: string; rgb: string }> {
    return tauriInvoke<{ hex: string; rgb: string }>('pick_screen_color', { x, y });
  },

  async setSelectionFullscreen(active: boolean): Promise<{ originX: number; originY: number; scale: number }> {
    if (isTauriRuntime()) {
      return tauriInvoke<{ originX: number; originY: number; scale: number }>('set_selection_fullscreen', { active });
    }
    return { originX: 0, originY: 0, scale: 1 };
  },

  async notifyIslandReady(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('notify_island_ready');
    }
  },

  async notifyDockReady(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('notify_dock_ready');
    }
  },

  async syncIslandWindowState(state: {
    expanded: boolean;
    modalOpen: boolean;
    throughMode: boolean;
    hasLiveCard?: boolean;
    collapsedWidth: number;
    collapsedHeight: number;
    scalePct: number;
  }): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('sync_island_window_state', state);
    }
  },

  async syncDockWindowState(width: number, height: number, menuOpen?: boolean): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('sync_dock_window_state', {
        width,
        height,
        menuOpen: menuOpen ?? null,
      });
    }
  },

  async getDockWindows(): Promise<DockWindowItem[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<DockWindowItem[]>('get_dock_windows');
    }
    const res = await fetch('/api/dock/windows');
    if (!res.ok) return [];
    return res.json();
  },

  async focusDockWindow(hwnd: number): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('focus_dock_window', { hwnd });
      return;
    }
    await fetch('/api/dock/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hwnd }),
    });
  },

  async closeDockWindow(hwnd: number): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('close_dock_window', { hwnd });
    }
  },

  async syncDockSnapshot(payload: DockSnapshotPayload): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('sync_dock_snapshot', { payload });
    }
  },

  async dockDispatchCommand(command: DockCommandPayload): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('dock_dispatch_command', { command });
    }
  },

  async openLazySettingsWindow(section?: SettingsSectionId): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('open_settings_window', { section });
    }
  },

  async closeLazySettingsWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('close_settings_window');
    }
  },

  async setWindowInteractiveFocus(allowInput: boolean): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('set_window_focus_mode', { allowInput });
    }
  },

  async triggerPowerAction(action: 'lock' | 'sleep' | 'restart' | 'shutdown'): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('execute_power_action', { action });
    }
  },

  async getHotkeyStatuses(): Promise<Array<{ id: string; keys: string; ok: boolean; error?: string }>> {
    if (isTauriRuntime()) {
      return tauriInvoke('get_hotkey_statuses');
    }
    return [];
  },

  async setIslandHidden(hidden: boolean): Promise<boolean> {
    if (isTauriRuntime()) {
      return tauriInvoke<boolean>('set_island_hidden', { hidden });
    }
    return hidden;
  },

  async listWallpapers(folder?: string): Promise<WallpaperListResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<WallpaperListResponse>('list_wallpapers', {
        folder: folder ?? null,
      });
    }
    const qs = folder ? `?folder=${encodeURIComponent(folder)}` : '';
    const res = await fetch(`/api/wallpapers${qs}`);
    if (!res.ok) throw new Error('Не удалось получить список обоев');
    return res.json();
  },

  async pickWallpaperFolder(): Promise<WallpaperListResponse | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<WallpaperListResponse | null>('pick_wallpaper_folder');
    }
    return null;
  },

  async setWallpaperFolder(folder: string): Promise<WallpaperListResponse> {
    if (isTauriRuntime()) {
      await this.saveSettings({ wallpaperFolder: folder });
      return this.listWallpapers(folder);
    }
    const res = await fetch('/api/wallpapers/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Не удалось открыть папку');
    }
    return res.json();
  },

  async getWallpaperMonitors(): Promise<WallpaperMonitorInfo[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<WallpaperMonitorInfo[]>('get_wallpaper_monitors');
    }
    const res = await fetch('/api/wallpapers/monitors');
    if (!res.ok) return [];
    return res.json();
  },

  async applyWallpaper(params: {
    path: string;
    kind: WallpaperKind;
    monitorIndex?: number | null;
    syncAccent?: boolean;
  }): Promise<ApplyWallpaperResult> {
    if (isTauriRuntime()) {
      return tauriInvoke<ApplyWallpaperResult>('apply_wallpaper', {
        path: params.path,
        kind: params.kind,
        monitorIndex: params.monitorIndex ?? null,
        syncAccent: Boolean(params.syncAccent),
      });
    }
    const res = await fetch('/api/wallpapers/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: params.path,
        kind: params.kind,
        monitorIndex: params.monitorIndex ?? null,
        syncAccent: Boolean(params.syncAccent),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Не удалось применить обои');
    }
    return res.json();
  },

  async stopLiveWallpaper(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('stop_live_wallpaper');
      return;
    }
    await fetch('/api/wallpapers/stop-live', { method: 'POST' });
  },

  async dragshiftExecute(action: DragShiftActionId, paths: string[]): Promise<DragShiftResultPayload | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<DragShiftResultPayload>('dragshift_trigger_action', { action, paths });
    }
    return null;
  },

  async dragshiftClose(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('dragshift_close');
    }
  },

  async dragshiftOpenFile(path: string): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('dragshift_open_file', { path });
    }
  },

  async dragshiftUndo(paths: string[]): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('dragshift_undo', { paths });
    }
  },

  async quitApp(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('quit_app');
    }
  },
};
