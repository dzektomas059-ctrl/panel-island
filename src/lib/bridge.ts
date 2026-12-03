import type {
  AudioState,
  ChatMessage,
  ChatThread,
  ClipboardItem,
  IslandSettings,
  LauncherShortcut,
  MediaTrackState,
  NoteFolder,
  ReminderItem,
  ShelfItem,
  SystemControlsState,
  SystemMetrics,
  WeatherCity,
  WeatherForecast,
} from '../types/island';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export interface BootstrapPayload {
  settings: IslandSettings;
  controls: SystemControlsState;
  audio: AudioState;
  clipboard: ClipboardItem[];
  shelf: ShelfItem[];
  notes: NoteFolder[];
  reminders: ReminderItem[];
  shortcuts: LauncherShortcut[];
  cities: WeatherCity[];
  chatThreads: ChatThread[];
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

  async updateControls(patch: Partial<SystemControlsState>): Promise<SystemControlsState> {
    if (isTauriRuntime()) {
      return tauriInvoke<SystemControlsState>('update_system_controls', { patch });
    }
    const res = await fetch('/api/system/controls', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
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
    return res.json();
  },

  async getSmtcMedia(): Promise<MediaTrackState | null> {
    if (isTauriRuntime()) {
      return tauriInvoke<MediaTrackState | null>('get_smtc_media');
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

  async addShortcut(sc: Omit<LauncherShortcut, 'id'>): Promise<LauncherShortcut> {
    if (isTauriRuntime()) {
      return tauriInvoke<LauncherShortcut>('add_launcher_shortcut', { shortcut: sc });
    }
    const res = await fetch('/api/shortcuts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sc),
    });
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

  async searchWeatherCities(q: string): Promise<WeatherCity[]> {
    const res = await fetch(`/api/weather/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) return [];
    return res.json();
  },

  async addWeatherCity(city: WeatherCity): Promise<WeatherCity> {
    const res = await fetch('/api/weather/cities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(city),
    });
    return res.json();
  },

  async removeWeatherCity(id: string): Promise<void> {
    await fetch(`/api/weather/cities/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getWeatherForecast(city: WeatherCity): Promise<WeatherForecast> {
    const res = await fetch(
      `/api/weather/forecast?lat=${city.lat}&lon=${city.lon}&name=${encodeURIComponent(city.name)}&country=${encodeURIComponent(city.country)}&id=${encodeURIComponent(city.id)}`
    );
    if (!res.ok) throw new Error('Weather API unavailable');
    return res.json();
  },

  async getLyrics(artist: string, title: string): Promise<{ syncedLyrics: string | null; plainLyrics: string | null }> {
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
        } catch { /* ignore */ }
      }
    }
  },

  async saveChatThread(thread: ChatThread): Promise<void> {
    await fetch('/api/ai/threads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(thread),
    });
  },

  async checkUpdates(repo: string): Promise<{ ok: boolean; currentVersion: string; latestTag?: string; name?: string; body?: string; htmlUrl?: string; error?: string }> {
    const res = await fetch(`/api/updates/check?repo=${encodeURIComponent(repo)}`);
    return res.json();
  },

  async openLazySettingsWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke('open_settings_window');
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
};
