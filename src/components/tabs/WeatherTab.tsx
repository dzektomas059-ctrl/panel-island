import React, { useRef, useState } from 'react';
import { MapPin, RefreshCw, Plus, Search, X, ChevronDown, Check } from 'lucide-react';
import type { WeatherCity, WeatherForecast } from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge } from '../../lib/bridge';

interface WeatherTabProps {
  cities: WeatherCity[];
  activeCity: WeatherCity;
  forecast: WeatherForecast | null;
  loading: boolean;
  isLightTheme: boolean;
  t: Translations;
  onSelectCity: (city: WeatherCity) => void;
  onAddCity: (city: WeatherCity) => void;
  onRefresh: () => void;
}

function SoftWeatherGlyph({ code, className = 'w-5 h-5' }: { code: string; className?: string }) {
  const c = code.toLowerCase();
  if (c.includes('clear') || c.includes('fair')) {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <circle cx="14" cy="14" r="6.5" fill="#FBBF24" />
        <g stroke="#FBBF24" strokeWidth="2" strokeLinecap="round" opacity="0.85">
          <line x1="14" y1="2.5" x2="14" y2="5" />
          <line x1="14" y1="23" x2="14" y2="25.5" />
          <line x1="2.5" y1="14" x2="5" y2="14" />
          <line x1="23" y1="14" x2="25.5" y2="14" />
          <line x1="5.8" y1="5.8" x2="7.6" y2="7.6" />
          <line x1="20.4" y1="20.4" x2="22.2" y2="22.2" />
          <line x1="22.2" y1="5.8" x2="20.4" y2="7.6" />
          <line x1="7.6" y1="20.4" x2="5.8" y2="22.2" />
        </g>
      </svg>
    );
  }
  if (c.includes('partly')) {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <circle cx="19" cy="10" r="4.5" fill="#FBBF24" />
        <path
          d="M8.5 21h11.2a4.3 4.3 0 0 0 .4-8.58A5.8 5.8 0 0 0 8.8 11.1 4.6 4.6 0 0 0 8.5 21Z"
          fill="#E5ECF6"
        />
      </svg>
    );
  }
  if (c.includes('snow') || c.includes('sleet')) {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <path
          d="M8 18.2h12a4 4 0 0 0 .4-7.98A5.4 5.4 0 0 0 9.9 8.9 4.4 4.4 0 0 0 8 18.2Z"
          fill="#EEF3FA"
        />
        <circle cx="9.8" cy="21.8" r="1.35" fill="#DCE6F5" />
        <circle cx="14" cy="23.2" r="1.35" fill="#DCE6F5" />
        <circle cx="18.2" cy="21.8" r="1.35" fill="#DCE6F5" />
      </svg>
    );
  }
  if (c.includes('rain') || c.includes('drizzle') || c.includes('thunder')) {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <path
          d="M8 17.8h12a4 4 0 0 0 .4-7.98A5.4 5.4 0 0 0 9.9 8.5 4.4 4.4 0 0 0 8 17.8Z"
          fill="#DCE6F5"
        />
        <line x1="10" y1="20.5" x2="9" y2="24" stroke="#7C96FF" strokeWidth="1.9" strokeLinecap="round" />
        <line x1="14.2" y1="20.5" x2="13.2" y2="24" stroke="#7C96FF" strokeWidth="1.9" strokeLinecap="round" />
        <line x1="18.4" y1="20.5" x2="17.4" y2="24" stroke="#7C96FF" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
      <path
        d="M8 19.5h12.2a4.1 4.1 0 0 0 .35-8.18 5.6 5.6 0 0 0-10.9-1.25A4.6 4.6 0 0 0 8 19.5Z"
        fill="#DCE4F0"
      />
    </svg>
  );
}

function windCardinal(deg: number): string {
  const dirs = [
    'Северный',
    'Северо-восточный',
    'Восточный',
    'Юго-восточный',
    'Южный',
    'Юго-западный',
    'Западный',
    'Северо-западный',
  ];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

const SKY_FLAKES = [
  { top: '16%', left: '66%', size: 3.5, opacity: 0.5 },
  { top: '23%', left: '54%', size: 4, opacity: 0.65 },
  { top: '34%', left: '78%', size: 3, opacity: 0.4 },
  { top: '46%', left: '46%', size: 3.5, opacity: 0.55 },
  { top: '53%', left: '84%', size: 4, opacity: 0.45 },
  { top: '65%', left: '62%', size: 3.5, opacity: 0.35 },
  { top: '76%', left: '72%', size: 3, opacity: 0.45 },
  { top: '87%', left: '86%', size: 4, opacity: 0.4 },
];

export const WeatherTab: React.FC<WeatherTabProps> = ({
  cities,
  activeCity,
  forecast,
  loading,
  isLightTheme,
  t,
  onSelectCity,
  onAddCity,
  onRefresh,
}) => {
  const [stripMode, setStripMode] = useState<'hours' | 'week'>('hours');
  const [showCitySearch, setShowCitySearch] = useState(false);
  const [cityMenuOpen, setCityMenuOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<WeatherCity[]>([]);

  const stripScrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ dragging: boolean; startX: number; scrollLeft: number }>({
    dragging: false,
    startX: 0,
    scrollLeft: 0,
  });

  const handleSearch = async (q: string) => {
    setSearchQ(q);
    if (q.trim().length >= 2) {
      const res = await bridge.searchWeatherCities(q);
      setSearchResults(res);
    } else {
      setSearchResults([]);
    }
  };

  const tileCls = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';

  const cond = (forecast?.conditionCode || 'snow').toLowerCase();
  const isSnow = cond.includes('snow') || cond.includes('sleet');
  const skyGradient = cond.includes('clear')
    ? forecast?.isNight
      ? 'from-[#18264A] via-[#121D38] to-[#0B1226]'
      : 'from-[#2A4A80] via-[#213B66] to-[#17284A]'
    : isSnow
      ? 'from-[#4B5B76] via-[#3D4B63] to-[#2B374C]'
      : 'from-[#3B4960] via-[#2D384B] to-[#1F2736]';

  // Gauge angle for pressure (720..780 mmHg mapped along top semicircle)
  const mmHg = forecast?.pressureMmHg ?? 751;
  const pressureRatio = Math.max(0.05, Math.min(0.95, (mmHg - 725) / 55));
  const angleRad = Math.PI - pressureRatio * Math.PI;
  const needleX = 30 + Math.cos(angleRad) * 16;
  const needleY = 31 - Math.sin(angleRad) * 16;

  // Sun dot along quadratic curve
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const sunProgress = Math.max(0.08, Math.min(0.92, (nowMinutes - 480) / 540));
  const sunX = 10 + sunProgress * 100;
  const sunY = 34 - Math.sin(sunProgress * Math.PI) * 24;

  return (
    <div className="px-5 pb-4 grid grid-cols-[232px_1fr] gap-3 h-full select-none">
      {/* Left Atmospheric Sky Card */}
      <div
        className={`rounded-[22px] p-4 flex flex-col justify-between text-[#F2F5FB] bg-gradient-to-b ${skyGradient} relative overflow-hidden border border-white/10`}
      >
        {/* Subtle snowflakes inside sky card when snowy/winter overcast */}
        {isSnow &&
          SKY_FLAKES.map((flake, idx) => (
            <span
              key={idx}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-white"
              style={{
                top: flake.top,
                left: flake.left,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                opacity: flake.opacity,
              }}
            />
          ))}

        {/* Top Location Bar (Custom in-DOM city dropdown — avoids native OS <select> blur collapse) */}
        <div className="flex items-center justify-between gap-1.5 relative z-20">
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setCityMenuOpen((o) => !o)}
              aria-label="Выбрать город"
              aria-expanded={cityMenuOpen}
              className="inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer max-w-[140px] px-1.5 py-1 -ml-1.5 rounded-lg hover:bg-white/10 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 shrink-0 text-white/80" />
              <span className="truncate">{activeCity.name}</span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/70" />
            </button>

            {cityMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-44 rounded-xl bg-[#12151C] border border-white/12 shadow-2xl p-1 z-30 max-h-48 overflow-y-auto island-scroll">
                {cities.map((c) => {
                  const selected = c.id === activeCity.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        onSelectCity(c);
                        setCityMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] flex items-center justify-between gap-2 cursor-pointer ${
                        selected ? 'bg-[#6E87FF]/20 text-[#F2F5FB] font-medium' : 'text-[#CBD5E1] hover:bg-white/8'
                      }`}
                    >
                      <span className="truncate">{c.name}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-[#6E87FF] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCityMenuOpen(false);
                setShowCitySearch((s) => !s);
              }}
              aria-label={t.weather.addCity}
              title={t.weather.addCity}
              className="p-1.5 rounded-full hover:bg-white/12 text-white/80 hover:text-white cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Обновить прогноз"
              title="Обновить прогноз"
              className={`p-1.5 rounded-full hover:bg-white/12 text-white/80 hover:text-white cursor-pointer transition-colors ${
                loading ? 'animate-spin' : ''
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showCitySearch ? (
          <div className="relative z-10 flex-1 flex flex-col gap-2 my-3 min-h-0">
            <div className="flex items-center gap-1.5 bg-black/25 rounded-xl px-2.5 py-1.5 border border-white/10">
              <Search className="w-3.5 h-3.5 opacity-70" />
              <input
                value={searchQ}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder={t.weather.searchCity}
                autoFocus
                className="bg-transparent text-[12.5px] w-full focus:outline-none placeholder-white/50"
              />
              <button
                type="button"
                onClick={() => setShowCitySearch(false)}
                aria-label="Закрыть поиск города"
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto island-scroll space-y-1">
              {searchResults.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onAddCity(c);
                    setShowCitySearch(false);
                    setSearchQ('');
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] cursor-pointer"
                >
                  {c.name}, {c.country}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="relative z-10 my-auto pt-1">
            <SoftWeatherGlyph code={forecast?.conditionCode || 'snow'} className="w-11 h-11 mb-2" />
            <div className="text-[52px] font-light leading-none tabular-nums tracking-tight">
              {forecast ? `${forecast.currentTempC}°` : '0°'}
            </div>
            <div className="text-[14.5px] font-semibold mt-2 leading-tight">
              {forecast?.conditionLabel || 'Загрузка...'}
            </div>
            {forecast && (
              <div className="text-[12px] text-white/75 mt-1 space-y-0.5 tabular-nums leading-snug">
                <div>
                  {t.weather.feelsLike} {forecast.feelsLikeC}°
                </div>
                <div>
                  {t.weather.today} {forecast.todayMinC}°..{forecast.todayMaxC}°
                </div>
              </div>
            )}
          </div>
        )}

        {/* Bottom Frosted Summary Pill + Attribution */}
        <div className="relative z-10 space-y-2">
          <div className="rounded-[14px] bg-white/10 border border-white/8 px-3 py-2 text-[11.5px] leading-snug text-white/92">
            {forecast?.rainSummary || t.weather.sourceMet}
          </div>
          <div className="text-[10.5px] text-white/55 pl-0.5">{t.weather.sourceMet}</div>
        </div>
      </div>

      {/* Right Column: Scrollable Forecast Strip + 2x3 Metric Tiles */}
      <div className="flex flex-col gap-3 min-w-0 min-h-0">
        {/* Top Hourly / Weekly Forecast Strip */}
        <div className={`${tileCls} rounded-[20px] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0`}>
          <div
            ref={stripScrollRef}
            onWheel={(e) => {
              const el = stripScrollRef.current;
              if (!el) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                el.scrollLeft += e.deltaY;
              }
            }}
            onMouseDown={(e) => {
              const el = stripScrollRef.current;
              if (!el) return;
              dragStateRef.current = {
                dragging: true,
                startX: e.pageX - el.offsetLeft,
                scrollLeft: el.scrollLeft,
              };
            }}
            onMouseMove={(e) => {
              const el = stripScrollRef.current;
              if (!el || !dragStateRef.current.dragging) return;
              e.preventDefault();
              const x = e.pageX - el.offsetLeft;
              el.scrollLeft = dragStateRef.current.scrollLeft - (x - dragStateRef.current.startX);
            }}
            onMouseUp={() => {
              dragStateRef.current.dragging = false;
            }}
            onMouseLeave={() => {
              dragStateRef.current.dragging = false;
            }}
            style={{
              maskImage: 'linear-gradient(to right, black calc(100% - 22px), transparent)',
              WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 22px), transparent)',
            }}
            className="flex-1 flex items-center gap-3 overflow-x-auto no-scrollbar pr-5 cursor-grab active:cursor-grabbing"
          >
            {stripMode === 'hours'
              ? (forecast?.hourly || []).slice(0, 24).map((h, i) => (
                  <div
                    key={h.timeIso || i}
                    className="flex flex-col items-center justify-between gap-1 min-w-[44px] shrink-0"
                  >
                    <span className="text-[11px] text-[#858EA3] tabular-nums whitespace-nowrap">
                      {h.hourLabel}
                    </span>
                    <SoftWeatherGlyph code={h.symbol} className="w-5 h-5" />
                    <span className="text-[13px] font-semibold tabular-nums">{h.tempC}°</span>
                    <span className="text-[10px] text-[#7C96FF] tabular-nums whitespace-nowrap">
                      {h.precipMm > 0 ? `${h.precipMm.toFixed(1).replace('.', ',')} мм` : '—'}
                    </span>
                  </div>
                ))
              : (forecast?.daily || []).map((d) => (
                  <div
                    key={d.dateIso}
                    className="flex flex-col items-center justify-between gap-1 min-w-[58px] shrink-0"
                  >
                    <span className="text-[11px] text-[#858EA3] truncate">{d.dayLabel}</span>
                    <SoftWeatherGlyph code={d.symbol} className="w-5 h-5" />
                    <span className="text-[12.5px] font-semibold tabular-nums">
                      {d.minC}°/{d.maxC}°
                    </span>
                    <span className="text-[10px] text-[#7C96FF] tabular-nums whitespace-nowrap">
                      {d.precipMm > 0 ? `${d.precipMm.toFixed(1).replace('.', ',')}` : '0'} мм
                    </span>
                  </div>
                ))}
          </div>

          <div
            className={`flex flex-col gap-1 p-1 rounded-[14px] shrink-0 ${
              isLightTheme ? 'bg-[#E1E5F0]' : 'bg-[#191D26]'
            }`}
          >
            <button
              type="button"
              onClick={() => setStripMode('hours')}
              className={`px-3 py-1 rounded-[10px] text-[11.5px] font-medium cursor-pointer transition-colors ${
                stripMode === 'hours'
                  ? isLightTheme
                    ? 'bg-white text-[#0D111A] shadow-xs'
                    : 'bg-[#2B3242] text-[#F2F5FB]'
                  : 'text-[#858EA3] hover:text-[#F2F5FB]'
              }`}
            >
              {t.weather.hours}
            </button>
            <button
              type="button"
              onClick={() => setStripMode('week')}
              className={`px-3 py-1 rounded-[10px] text-[11.5px] font-medium cursor-pointer transition-colors ${
                stripMode === 'week'
                  ? isLightTheme
                    ? 'bg-white text-[#0D111A] shadow-xs'
                    : 'bg-[#2B3242] text-[#F2F5FB]'
                  : 'text-[#858EA3] hover:text-[#F2F5FB]'
              }`}
            >
              {t.weather.week}
            </button>
          </div>
        </div>

        {/* 2x3 Parameter Tiles */}
        <div className="grid grid-cols-3 grid-rows-2 gap-3 flex-1 min-h-0">
          {/* 1. Wind */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.wind}
            </div>
            <div className="flex items-center gap-3 my-auto">
              <div className="w-12 h-12 rounded-full border border-white/10 bg-black/15 flex items-center justify-center relative shrink-0">
                <span className="text-[7.5px] font-medium text-[#6B7489] absolute top-0.5">С</span>
                <span className="text-[7.5px] font-medium text-[#6B7489] absolute bottom-0.5">Ю</span>
                <span className="text-[7.5px] font-medium text-[#6B7489] absolute left-1">З</span>
                <span className="text-[7.5px] font-medium text-[#6B7489] absolute right-1">В</span>
                <svg
                  width="12"
                  height="24"
                  viewBox="0 0 12 24"
                  style={{ transform: `rotate(${forecast?.windDeg || 0}deg)` }}
                  aria-hidden="true"
                >
                  <polygon points="6,2 8.5,12 3.5,12" fill="#F2F5FB" />
                  <polygon points="6,22 8.5,12 3.5,12" fill="#545C70" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="text-[19px] font-semibold tabular-nums leading-tight">
                  {forecast?.windMs ?? 0}{' '}
                  <span className="text-[12px] font-normal text-[#858EA3]">{t.weather.ms}</span>
                </div>
                <div className="text-[11px] text-[#858EA3] truncate mt-0.5">
                  {windCardinal(forecast?.windDeg || 0)}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Humidity */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.humidity}
            </div>
            <div className="text-[22px] font-semibold tabular-nums leading-none">
              {forecast?.humidityPct ?? 0}%
            </div>
            <div className="h-1.5 rounded-full bg-[#1F2430] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#34D399] via-[#5EEAD4] to-[#6E87FF]"
                style={{ width: `${forecast?.humidityPct ?? 0}%` }}
              />
            </div>
            <div className="text-[11px] text-[#858EA3] tabular-nums">
              {t.weather.dewPoint} {forecast?.dewPointC ?? 0}°
            </div>
          </div>

          {/* 3. Pressure */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.pressure}
            </div>
            <div className="flex items-center justify-between gap-2">
              <svg width="56" height="36" viewBox="0 0 60 36" aria-hidden="true">
                <path
                  d="M8 31 A22 22 0 0 1 52 31"
                  fill="none"
                  stroke="#232836"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <path
                  d="M8 31 A22 22 0 0 1 30 9"
                  fill="none"
                  stroke="#7C96FF"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <line
                  x1="30"
                  y1="31"
                  x2={needleX.toFixed(1)}
                  y2={needleY.toFixed(1)}
                  stroke="#F2F5FB"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="30" cy="31" r="2.5" fill="#F2F5FB" />
              </svg>
              <div className="text-right">
                <div className="text-[19px] font-semibold tabular-nums leading-none">{mmHg}</div>
                <div className="text-[10.5px] text-[#858EA3] mt-0.5">{t.weather.mmHg}</div>
              </div>
            </div>
            <div className="text-[11px] text-[#858EA3]">
              {forecast?.pressureTrend === 'rising'
                ? t.weather.rising
                : forecast?.pressureTrend === 'falling'
                  ? t.weather.falling
                  : t.weather.steady}
            </div>
          </div>

          {/* 4. Sun */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.sun}
            </div>
            <svg viewBox="0 0 120 40" className="w-full h-10" aria-hidden="true">
              <path
                d="M10 34 Q60 -2 110 34"
                fill="none"
                stroke="rgba(245,166,35,0.45)"
                strokeWidth="1.6"
                strokeDasharray="3 3"
              />
              <line x1="4" y1="34" x2="116" y2="34" stroke="rgba(133,142,163,0.18)" strokeWidth="1" />
              <circle cx={sunX.toFixed(1)} cy={sunY.toFixed(1)} r="4" fill="#FBBF24" />
            </svg>
            <div className="flex items-center justify-between text-[11px] text-[#858EA3] tabular-nums">
              <span>↑ {forecast?.sunrise || '08:22'}</span>
              <span>↓ {forecast?.sunset || '16:10'}</span>
            </div>
          </div>

          {/* 5. Precipitation */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.precipitation}
            </div>
            <div className="text-[19px] font-semibold tabular-nums leading-none">
              {(forecast?.precip24hMm ?? 0).toFixed(1).replace('.', ',')}{' '}
              <span className="text-[11px] font-normal text-[#858EA3]">{t.weather.per24h}</span>
            </div>
            <div className="flex items-end gap-[2px] h-7">
              {(forecast?.hourly || []).slice(0, 24).map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-full bg-[#7C96FF]"
                  style={{
                    height: `${Math.max(18, Math.min(100, h.precipMm * 48 + 18))}%`,
                    opacity: h.precipMm > 0 ? 0.95 : 0.35,
                  }}
                />
              ))}
            </div>
          </div>

          {/* 6. UV Index */}
          <div className={`${tileCls} rounded-[18px] p-3.5 flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold tracking-wider text-[#858EA3] uppercase">
              {t.weather.uvIndex}
            </div>
            <div className="text-[19px] font-semibold tabular-nums leading-none">
              {forecast?.uvIndex ?? 0}{' '}
              <span className="text-[12px] font-normal text-[#858EA3]">
                {(forecast?.uvIndex ?? 0) <= 2 ? 'низкий' : 'умеренный'}
              </span>
            </div>
            <div className="relative h-1.5 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F5A623] to-[#8B5CF6]">
              <span
                className="w-3 h-3 rounded-full bg-white border border-black/30 absolute -top-[3px] shadow-xs"
                style={{ left: `${Math.min(90, (forecast?.uvIndex ?? 0) * 10)}%` }}
              />
            </div>
            <div className="text-[11px] text-[#858EA3] tabular-nums">
              {t.weather.tomorrowTo} {forecast?.uvMaxTomorrow ?? 1}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
