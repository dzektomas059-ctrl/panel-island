import React, { useId } from 'react';

interface AppSvgProps {
  className?: string;
}

/**
 * Windows / LumaBar 4-tile launcher grid icon
 */
export const DockLauncherGridIcon: React.FC<{ className?: string; isWhite?: boolean }> = ({
  className = 'w-[18px] h-[18px]',
  isWhite = false,
}) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`lg1-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isWhite ? '#3B82F6' : '#60A5FA'} />
          <stop offset="100%" stopColor={isWhite ? '#1D4ED8' : '#3B82F6'} />
        </linearGradient>
        <linearGradient id={`lg2-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isWhite ? '#64748B' : '#CBD5E1'} />
          <stop offset="100%" stopColor={isWhite ? '#475569' : '#94A3B8'} />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="8" height="8" rx="2.4" fill={`url(#lg1-${uid})`} />
      <rect x="13" y="3" width="8" height="8" rx="2.4" fill={`url(#lg2-${uid})`} opacity="0.9" />
      <rect x="3" y="13" width="8" height="8" rx="2.4" fill={`url(#lg2-${uid})`} opacity="0.9" />
      <rect x="13" y="13" width="8" height="8" rx="2.4" fill={`url(#lg1-${uid})`} opacity="0.82" />
    </svg>
  );
};

/**
 * Apple Notes-style volumetric gradient SVG icon
 */
export const AppleNotesSvgIcon: React.FC<AppSvgProps> = ({ className = 'w-7 h-7' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`note-top-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={`note-body-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFDF5" />
          <stop offset="100%" stopColor="#EAE5D6" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="30" height="30" rx="8" fill={`url(#note-body-${uid})`} />
      <path d="M3 11C3 6.58172 6.58172 3 11 3H25C29.4183 3 33 6.58172 33 11V12.5H3V11Z" fill={`url(#note-top-${uid})`} />
      <line x1="7" y1="17.5" x2="29" y2="17.5" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
      <line x1="7" y1="22.5" x2="29" y2="22.5" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
      <line x1="7" y1="27.5" x2="22" y2="27.5" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
      <rect x="3" y="3" width="30" height="30" rx="8" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
    </svg>
  );
};

/**
 * Rich volumetric gradient weather SVG icons
 */
export const DockWeatherSvg: React.FC<{ code?: string; isNight?: boolean; className?: string }> = ({
  code,
  isNight,
  className = 'w-5 h-5',
}) => {
  const uid = useId().replace(/:/g, '');
  const c = (code || '').toLowerCase();

  if (c.includes('snow') || c.includes('sleet')) {
    return (
      <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`wc-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>
        </defs>
        <path
          d="M8.5 18.5H20a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 10 9.4a4.2 4.2 0 0 0-1.5 9.1Z"
          fill={`url(#wc-${uid})`}
        />
        <circle cx="10" cy="22" r="1.4" fill="#7DD3FC" />
        <circle cx="14.5" cy="23.5" r="1.4" fill="#BAE6FD" />
        <circle cx="19" cy="22" r="1.4" fill="#7DD3FC" />
      </svg>
    );
  }

  if (c.includes('rain') || c.includes('drizzle') || c.includes('thunder')) {
    return (
      <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`wcr-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
        </defs>
        <path
          d="M8.5 18H20a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 10 8.9 4.2 4.2 0 0 0 8.5 18Z"
          fill={`url(#wcr-${uid})`}
        />
        <line x1="10" y1="20.5" x2="8.8" y2="24" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="14.5" y1="20.5" x2="13.3" y2="24" stroke="#60A5FA" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="19" y1="20.5" x2="17.8" y2="24" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (c.includes('clear') || c.includes('fair')) {
    if (isNight) {
      return (
        <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`wmn-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="100%" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <path
            d="M17.8 5.2a8.2 8.2 0 1 0 5.4 13.7 7.1 7.1 0 0 1-5.4-13.7Z"
            fill={`url(#wmn-${uid})`}
          />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={`wsun-${uid}`} cx="0.35" cy="0.35" r="0.7">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="60%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#EA580C" />
          </radialGradient>
        </defs>
        <circle cx="14" cy="14" r="6" fill={`url(#wsun-${uid})`} />
        <g stroke="#FBBF24" strokeWidth="1.8" strokeLinecap="round">
          <line x1="14" y1="3" x2="14" y2="5.5" />
          <line x1="14" y1="22.5" x2="14" y2="25" />
          <line x1="3" y1="14" x2="5.5" y2="14" />
          <line x1="22.5" y1="14" x2="25" y2="14" />
          <line x1="6.3" y1="6.3" x2="8.1" y2="8.1" />
          <line x1="19.9" y1="19.9" x2="21.7" y2="21.7" />
          <line x1="21.7" y1="6.3" x2="19.9" y2="8.1" />
          <line x1="8.1" y1="19.9" x2="6.3" y2="21.7" />
        </g>
      </svg>
    );
  }

  // Partly cloudy / cloudy default
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`wps-${uid}`} cx="0.4" cy="0.4" r="0.65">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F97316" />
        </radialGradient>
        <linearGradient id={`wpc-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
      </defs>
      {!c.includes('overcast') && !isNight && <circle cx="18.5" cy="9.5" r="4.3" fill={`url(#wps-${uid})`} />}
      <path
        d="M8.5 21H20.5a3.8 3.8 0 0 0 .6-7.55 5.2 5.2 0 0 0-10-1.15A4 4 0 0 0 8.5 21Z"
        fill={`url(#wpc-${uid})`}
      />
    </svg>
  );
};

/**
 * Full-color volumetric gradient SVG icons for common desktop/web apps (no bulky grey boxes).
 */
export const DockAppVectorIcon: React.FC<{
  iconKey?: string;
  exeHint: string;
  label: string;
  className?: string;
}> = ({ iconKey, exeHint, label, className = 'w-[28px] h-[28px]' }) => {
  const uid = useId().replace(/:/g, '');
  const hint = `${iconKey || ''} ${exeHint} ${label}`.toLowerCase();

  // 1. Brave Browser
  if (hint.includes('brave')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`brv-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FF7A18" />
            <stop offset="55%" stopColor="#F94823" />
            <stop offset="100%" stopColor="#AF1B58" />
          </linearGradient>
        </defs>
        <path
          d="M18 3.5L29.5 7.8L27.5 21.5C26.7 26.8 22.3 30.8 18 32.5C13.7 30.8 9.3 26.8 8.5 21.5L6.5 7.8L18 3.5Z"
          fill={`url(#brv-${uid})`}
        />
        <path
          d="M12.5 11.5L18 9.5L23.5 11.5L25 17.5L21 20.5L21.5 25L18 27L14.5 25L15 20.5L11 17.5L12.5 11.5Z"
          fill="rgba(255,255,255,0.92)"
        />
        <path d="M18 17.5L20.5 19.5L18 22.5L15.5 19.5L18 17.5Z" fill="#F94823" />
      </svg>
    );
  }

  // 2. Google Chrome
  if (hint.includes('chrome')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`chr1-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="100%" stopColor="#DC2626" />
          </linearGradient>
          <linearGradient id={`chr2-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#EAB308" />
          </linearGradient>
          <linearGradient id={`chr3-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4ADE80" />
            <stop offset="100%" stopColor="#16A34A" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="14.5" fill={`url(#chr3-${uid})`} />
        <path d="M5.6 10.6A14.5 14.5 0 0 1 31.3 12.2H18l-4.9 6.1L5.6 10.6Z" fill={`url(#chr1-${uid})`} />
        <path d="M31.3 12.2A14.5 14.5 0 0 1 17.3 32.5L23.1 21.5L18 12.2H31.3Z" fill={`url(#chr2-${uid})`} />
        <circle cx="18" cy="18" r="6.8" fill="#FFFFFF" />
        <circle cx="18" cy="18" r="5.1" fill="#3B82F6" />
      </svg>
    );
  }

  // 3. Microsoft Edge / Generic Browser
  if (hint.includes('edge') || hint.includes('browser') || hint.includes('firefox') || hint.includes('opera') || hint.includes('url')) {
    if (hint.includes('firefox')) {
      return (
        <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`ff-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="45%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#E11D48" />
            </linearGradient>
          </defs>
          <circle cx="18" cy="18" r="14.5" fill="#4338CA" />
          <path d="M29.5 13C28 7.5 22 4 15.5 5C9.5 6 5 11.5 5 18C5 25.5 11 31.5 18.5 31.5C25.5 31.5 31 26 31.5 19C31.8 16.5 31 14.5 29.5 13Z" fill={`url(#ff-${uid})`} />
          <circle cx="19" cy="18.5" r="6" fill="#6366F1" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`edg1-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id={`edg2-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="14.2" fill={`url(#edg1-${uid})`} />
        <path d="M5.5 18C5.5 10.5 12 4.5 19.5 5.2C25 5.7 29.5 9.8 30.5 15.2C26.5 12.2 21 12.8 18 16C15.5 18.5 16.5 22.8 20.5 23.8C23.2 24.5 26 23.4 28 21.5C26 27.5 20.2 31.5 14 30.8C8.8 30.2 5.5 24.8 5.5 18Z" fill={`url(#edg2-${uid})`} />
        <circle cx="18.5" cy="18.5" r="5" fill="#0F172A" opacity="0.22" />
      </svg>
    );
  }

  // 4. VS Code / Cursor / Code Editor
  if (hint.includes('code') || hint.includes('vscode') || hint.includes('cursor') || hint.includes('idea')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`vsc1-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>
          <linearGradient id={`vsc2-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        <path d="M25.5 4.2L31.5 7.1V28.9L25.5 31.8L10.5 18L25.5 4.2Z" fill={`url(#vsc2-${uid})`} />
        <path d="M6.2 12.2L25.5 28.5V31.8L4.5 15.5L6.2 12.2Z" fill={`url(#vsc1-${uid})`} />
        <path d="M6.2 23.8L25.5 7.5V4.2L4.5 20.5L6.2 23.8Z" fill="#7DD3FC" />
      </svg>
    );
  }

  // 5. Windows Terminal / PowerShell / CMD
  if (hint.includes('terminal') || hint.includes('cmd') || hint.includes('powershell') || hint === 'wt') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`term-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id={`term-top-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#475569" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>
        </defs>
        <rect x="3" y="5" width="30" height="26" rx="6.5" fill={`url(#term-${uid})`} stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
        <path d="M3 11.5C3 7.91015 5.91015 5 9.5 5H26.5C30.0899 5 33 7.91015 33 11.5V12H3V11.5Z" fill={`url(#term-top-${uid})`} />
        <path d="M9.5 17L14 20.5L9.5 24" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="16.5" y1="24" x2="23.5" y2="24" stroke="#E2E8F0" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }

  // 6. Explorer / Folder
  if (hint.includes('explorer') || hint.includes('folder') || hint.includes('проводник') || hint.includes('finder')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`exp1-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
          <linearGradient id={`exp2-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        <path d="M4 9.5C4 7.567 5.567 6 7.5 6H14L17 9.5H28.5C30.433 9.5 32 11.067 32 13V26.5C32 28.433 30.433 30 28.5 30H7.5C5.567 30 4 28.433 4 26.5V9.5Z" fill={`url(#exp1-${uid})`} />
        <rect x="4" y="12.5" width="28" height="17.5" rx="3.5" fill={`url(#exp2-${uid})`} />
        <rect x="11" y="21" width="14" height="9" rx="1.5" fill="#0EA5E9" opacity="0.88" />
        <rect x="12.5" y="21" width="11" height="4" fill="#38BDF8" />
      </svg>
    );
  }

  // 7. Telegram
  if (hint.includes('telegram') || hint.includes('tg')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`tg-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="14.5" fill={`url(#tg-${uid})`} />
        <path
          d="M25.5 11.5L9.2 17.8C8.3 18.1 8.3 18.7 9 19L13.1 20.3L22.7 14.3C23.1 14 23.5 14.2 23.2 14.5L15.4 21.5L15.1 25.5C15.5 25.5 15.7 25.3 15.9 25.1L18.1 23L22.5 26.2C23.3 26.7 23.9 26.4 24.1 25.4L26.9 12.6C27.2 11.5 26.5 11 25.5 11.5Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // 8. Discord
  if (hint.includes('discord')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`dsc-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
        </defs>
        <rect x="3.5" y="3.5" width="29" height="29" rx="9" fill={`url(#dsc-${uid})`} />
        <path
          d="M24.2 12.2C22.8 11.5 21.4 11.1 20 10.8L19.5 11.8C18.5 11.6 17.5 11.6 16.5 11.8L16 10.8C14.6 11.1 13.2 11.5 11.8 12.2C9.5 15.6 8.9 18.9 9.2 22.2C10.9 23.5 12.6 24.2 14.3 24.7L15.1 23.5C14.3 23.2 13.6 22.8 13 22.3C13.2 22.4 13.4 22.5 13.6 22.6C16.5 23.9 19.5 23.9 22.4 22.6C22.6 22.5 22.8 22.4 23 22.3C22.4 22.8 21.7 23.2 20.9 23.5L21.7 24.7C23.4 24.2 25.1 23.5 26.8 22.2C27.2 18.3 26.1 15 24.2 12.2ZM15 19.8C14.1 19.8 13.4 19 13.4 18C13.4 17 14.1 16.2 15 16.2C15.9 16.2 16.6 17 16.6 18C16.6 19 15.9 19.8 15 19.8ZM21 19.8C20.1 19.8 19.4 19 19.4 18C19.4 17 20.1 16.2 21 16.2C21.9 16.2 22.6 17 22.6 18C22.6 19 21.9 19.8 21 19.8Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // 9. Spotify / Music
  if (hint.includes('spotify') || hint.includes('music') || hint.includes('yandex') || hint.includes('tidal')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`sp-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4ADE80" />
            <stop offset="100%" stopColor="#16A34A" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="14.5" fill={`url(#sp-${uid})`} />
        <path d="M10.5 14.5C15.5 13 21.5 13.4 25.8 15.8" stroke="#052E16" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M11.8 18.8C15.8 17.6 20.6 18 24.2 20" stroke="#052E16" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M13 22.8C16.2 22 19.8 22.3 22.5 23.8" stroke="#052E16" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  // 10. OBS Studio
  if (hint.includes('obs')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={`obs-${uid}`} cx="0.35" cy="0.35" r="0.7">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#090B10" />
          </radialGradient>
        </defs>
        <circle cx="18" cy="18" r="14.5" fill={`url(#obs-${uid})`} stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
        <circle cx="18" cy="12" r="4.8" fill="#E2E8F0" />
        <circle cx="12.8" cy="21" r="4.8" fill="#CBD5E1" />
        <circle cx="23.2" cy="21" r="4.8" fill="#94A3B8" />
        <circle cx="18" cy="18" r="3" fill="#0F172A" />
      </svg>
    );
  }

  // 11. Calculator
  if (hint.includes('calc')) {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`clc-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
        </defs>
        <rect x="6" y="4" width="24" height="28" rx="6" fill={`url(#clc-${uid})`} />
        <rect x="9.5" y="7.5" width="17" height="6" rx="2" fill="#38BDF8" opacity="0.9" />
        <circle cx="12" cy="18" r="2" fill="#94A3B8" />
        <circle cx="18" cy="18" r="2" fill="#94A3B8" />
        <circle cx="24" cy="18" r="2" fill="#F59E0B" />
        <circle cx="12" cy="24" r="2" fill="#94A3B8" />
        <circle cx="18" cy="24" r="2" fill="#94A3B8" />
        <circle cx="24" cy="24" r="2" fill="#F59E0B" />
      </svg>
    );
  }

  // 12. Notes / Notepad
  if (hint.includes('note') || hint.includes('obsidian') || hint.includes('notion')) {
    return <AppleNotesSvgIcon className={className} />;
  }

  // 13. Fallback volumetric desktop app icon
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`defapp-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="100%" stopColor="#4F46E5" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="28" height="28" rx="8" fill={`url(#defapp-${uid})`} />
      <rect x="9" y="10" width="18" height="4" rx="1.5" fill="rgba(255,255,255,0.9)" />
      <rect x="9" y="17" width="11" height="9" rx="2" fill="rgba(255,255,255,0.75)" />
      <rect x="22" y="17" width="5" height="9" rx="2" fill="rgba(255,255,255,0.5)" />
    </svg>
  );
};
