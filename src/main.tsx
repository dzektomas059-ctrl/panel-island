import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

function WallpaperLiveView() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const direct = params.get('src');
    if (direct) return direct;
    const id = params.get('id');
    const port = params.get('port');
    if (!id) return '';
    return port && port !== '0'
      ? `http://127.0.0.1:${port}/api/wallpaper/media/${id}`
      : `/api/wallpaper/media/${id}`;
  });

  useEffect(() => {
    document.documentElement.style.margin = '0';
    document.documentElement.style.padding = '0';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.background = '#000';
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.overflow = 'hidden';
    document.body.style.background = '#000';
  }, []);

  useEffect(() => {
    const hasTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    );
    if (!hasTauri) return;

    let cancelled = false;
    let unlistenSource: (() => void) | null = null;
    let unlistenPlayback: (() => void) | null = null;

    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (cancelled) return;
        unlistenSource = await listen<{ mediaUrl?: string }>(
          'island://wallpaper-live-source',
          (ev) => {
            const nextUrl = ev.payload?.mediaUrl || '';
            setSrc(nextUrl);
            const v = videoRef.current;
            if (v && nextUrl) {
              v.src = nextUrl;
              v.load();
              void v.play().catch(() => {});
            }
          }
        );
        unlistenPlayback = await listen<{ playing?: boolean; clear?: boolean }>(
          'island://wallpaper-live-playback',
          (ev) => {
            const v = videoRef.current;
            if (ev.payload?.clear) {
              if (v) {
                v.pause();
                v.removeAttribute('src');
                v.load();
              }
              setSrc('');
              return;
            }
            if (!v) return;
            if (ev.payload?.playing === false) {
              v.pause();
            } else if (ev.payload?.playing === true) {
              void v.play().catch(() => {});
            }
          }
        );
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlistenSource?.();
      unlistenPlayback?.();
    };
  }, []);

  return (
    <video
      ref={videoRef}
      src={src || undefined}
      autoPlay
      loop
      muted
      playsInline
      style={{
        width: '100vw',
        height: '100vh',
        objectFit: 'cover',
        background: '#000',
        display: 'block',
      }}
    />
  );
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Island UI boundary caught render error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed top-2 inset-x-0 flex justify-center pointer-events-auto">
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="h-[38px] px-5 rounded-full bg-[#090B10]/95 border border-white/15 text-[12px] text-[#F2F5FB] shadow-xl cursor-pointer"
          >
            Island
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root')!;
const windowMode = new URLSearchParams(window.location.search).get('window');

if (windowMode === 'wallpaper-live') {
  createRoot(rootEl).render(<WallpaperLiveView />);
} else if (windowMode === 'dragshift') {
  Promise.all([import('./components/DragShiftOverlay.tsx'), import('./index.css')])
    .then(([{ DragShiftOverlay }]) => {
      createRoot(rootEl).render(
        <RootErrorBoundary>
          <DragShiftOverlay />
        </RootErrorBoundary>
      );
    })
    .catch((err) => {
      console.error('Failed to boot DragShift overlay:', err);
    });
} else {
  Promise.all([import('./App.tsx'), import('./index.css')])
    .then(([{ default: App }]) => {
      createRoot(rootEl).render(
        <RootErrorBoundary>
          <App />
        </RootErrorBoundary>
      );
    })
    .catch((err) => {
      console.error('Failed to boot Island app:', err);
    });
}
