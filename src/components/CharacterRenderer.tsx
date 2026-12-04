import React from 'react';
import type { CharacterId, CharacterReaction } from '../types/island';

export interface CharacterMeta {
  id: CharacterId;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  category: 'island' | 'companion' | 'holiday';
}

export const CHARACTER_CATALOG: CharacterMeta[] = [
  { id: 'liquid', nameRu: 'Жидкий остров', nameEn: 'Liquid island', descRu: 'Остров из магнитной жидкости: тянется к курсору', descEn: 'Ferrofluid island: reaches toward cursor', category: 'island' },
  { id: 'tail', nameRu: 'Хвост', nameEn: 'Tail', descRu: 'В острове кто-то живёт, видно только живой хвост', descEn: 'Someone lives inside, wagging a lively tail', category: 'island' },
  { id: 'legs', nameRu: 'Остров на ножках', nameEn: 'Island on legs', descRu: 'Персонаж — сам остров: глазки внутри, ножки снизу', descEn: 'The island itself with eyes and tiny legs', category: 'island' },
  { id: 'none', nameRu: 'Без персонажа', nameEn: 'No character', descRu: 'Просто чистый обсидиановый остров', descEn: 'Clean minimal obsidian island', category: 'island' },
  { id: 'pixel', nameRu: 'Пиксель', nameEn: 'Pixel', descRu: 'Пиксельный кот с ушками и живым взглядом', descEn: 'Pixel cat with reactive ears and eyes', category: 'companion' },
  { id: 'spark', nameRu: 'Искра', nameEn: 'Spark', descRu: 'Энергетическая искра в такт событиям', descEn: 'Energetic spark reacting to events', category: 'companion' },
  { id: 'eyes', nameRu: 'Глазки', nameEn: 'Eyes', descRu: 'Любопытные глаза, следящие за курсором', descEn: 'Curious eyes following your cursor', category: 'companion' },
  { id: 'jellyfish', nameRu: 'Медуза', nameEn: 'Jellyfish', descRu: 'Плавная неоновая медуза в глубине', descEn: 'Floating deep-sea jellyfish', category: 'companion' },
  { id: 'hamster', nameRu: 'Хомяк в колесе', nameEn: 'Hamster wheel', descRu: 'Крутит колесо, когда ПК занят', descEn: 'Runs faster as activity increases', category: 'companion' },
  { id: 'campfire', nameRu: 'Костёр', nameEn: 'Campfire', descRu: 'Уютное мерцающее пламя', descEn: 'Cozy flickering campfire', category: 'companion' },
  { id: 'lens', nameRu: 'Объектив', nameEn: 'Lens', descRu: 'Оптическая диафрагма с фокусировкой', descEn: 'Camera aperture focusing on action', category: 'companion' },
  { id: 'newton', nameRu: 'Маятник Ньютона', nameEn: "Newton's cradle", descRu: 'Ритмичные металлические шарики', descEn: 'Rhythmic kinetic spheres', category: 'companion' },
  { id: 'cat', nameRu: 'Котёнок', nameEn: 'Kitten', descRu: 'Белый пушистый кот с ошейником', descEn: 'White kitty with collar bell', category: 'companion' },
  { id: 'ghost', nameRu: 'Призрак', nameEn: 'Ghost', descRu: 'Дружелюбный полупрозрачный дух', descEn: 'Friendly floating spirit', category: 'companion' },
  { id: 'fox', nameRu: 'Лисичка', nameEn: 'Fox', descRu: 'Рыжая хитрая мордочка', descEn: 'Clever fox companion', category: 'companion' },
  { id: 'owl', nameRu: 'Сова', nameEn: 'Owl', descRu: 'Мудрая ночная сова', descEn: 'Wise night owl', category: 'companion' },
  { id: 'frog', nameRu: 'Лягушка', nameEn: 'Frog', descRu: 'Спокойная зелёная жабка', descEn: 'Chill green frog', category: 'companion' },
  { id: 'panda', nameRu: 'Панда', nameEn: 'Panda', descRu: 'Ленивая панда с бамбуком', descEn: 'Sleepy panda buddy', category: 'companion' },
  { id: 'robot', nameRu: 'Робот', nameEn: 'Robot', descRu: 'Мини-бот с LED-экраном эмоций', descEn: 'Mini bot with LED visor', category: 'companion' },
  { id: 'cloud', nameRu: 'Облачко', nameEn: 'Cloud', descRu: 'Мягкое облачко-настроение', descEn: 'Soft mood cloud', category: 'companion' },
  { id: 'planet', nameRu: 'Планета', nameEn: 'Planet', descRu: 'Сатурн с вращающимся кольцом', descEn: 'Ringed planet in orbit', category: 'companion' },
  { id: 'wave', nameRu: 'Спектр', nameEn: 'Spectrum', descRu: 'Пульсирующий ледяной кристалл', descEn: 'Pulsing ice crystal', category: 'companion' },
  { id: 'flame', nameRu: 'Огонёк', nameEn: 'Flame', descRu: 'Холодное синее пламя', descEn: 'Cold indigo flame', category: 'companion' },
  { id: 'compass', nameRu: 'Компас', nameEn: 'Compass', descRu: 'Стрелка следует за курсором', descEn: 'Needle points toward cursor', category: 'companion' },
  { id: 'clockwork', nameRu: 'Механизм', nameEn: 'Clockwork', descRu: 'Вращающиеся шестерёнки', descEn: 'Precision interlocking gears', category: 'companion' },
  { id: 'snowman', nameRu: 'Снеговик', nameEn: 'Snowman', descRu: 'Зимний снеговик в шапке и шарфе', descEn: 'Winter snowman with scarf', category: 'holiday' },
  { id: 'santa', nameRu: 'Дед Мороз', nameEn: 'Father Frost', descRu: 'Праздничный Дед Мороз', descEn: 'Festive holiday Santa', category: 'holiday' },
  { id: 'bullfinch', nameRu: 'Снегирь', nameEn: 'Bullfinch', descRu: 'Зимний красногрудый снегирь', descEn: 'Winter red-breasted bullfinch', category: 'holiday' },
  { id: 'gingerbread', nameRu: 'Пряник', nameEn: 'Gingerbread', descRu: 'Новогодний пряничный человечек', descEn: 'Holiday gingerbread cookie', category: 'holiday' },
  { id: 'reindeer', nameRu: 'Олень', nameEn: 'Reindeer', descRu: 'Оленёнок с красным носиком', descEn: 'Red-nosed winter reindeer', category: 'holiday' },
];

interface CharacterRendererProps {
  character: CharacterId;
  reaction: CharacterReaction;
  cursorOffset?: { x: number; y: number };
  scale?: number;
  accentColor?: string;
}

const CharacterRendererInner: React.FC<CharacterRendererProps> = ({
  character,
  reaction,
  cursorOffset = { x: 0, y: 0 },
  scale = 100,
  accentColor = '#6E87FF',
}) => {
  if (character === 'none' || character === 'liquid') return null;

  const lookX = Math.max(-2.2, Math.min(2.2, cursorOffset.x * 2.2));
  const lookY = Math.max(-1.6, Math.min(1.6, cursorOffset.y * 1.6));
  const s = scale / 100;
  const isSleep = reaction === 'sleep';
  const isMusic = reaction === 'music';
  const isThinking = reaction === 'thinking';
  const isDone = reaction === 'done';
  const isAttention = reaction === 'attention';

  const bounceStyle: React.CSSProperties = {
    transform: `scale(${s}) ${isMusic ? 'translateY(-1px)' : ''}`,
    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
  };

  const renderEyes = (cx1 = 10, cx2 = 20, cy = 15, color = '#F2F5FB') => {
    if (isSleep) {
      return (
        <g stroke={color} strokeWidth="1.8" strokeLinecap="round" fill="none">
          <path d={`M${cx1 - 2.5} ${cy} Q${cx1} ${cy + 2} ${cx1 + 2.5} ${cy}`} />
          <path d={`M${cx2 - 2.5} ${cy} Q${cx2} ${cy + 2} ${cx2 + 2.5} ${cy}`} />
        </g>
      );
    }
    if (isDone) {
      return (
        <g stroke="#22C55E" strokeWidth="2" strokeLinecap="round" fill="none">
          <path d={`M${cx1 - 2.5} ${cy + 1} Q${cx1} ${cy - 2.5} ${cx1 + 2.5} ${cy + 1}`} />
          <path d={`M${cx2 - 2.5} ${cy + 1} Q${cx2} ${cy - 2.5} ${cx2 + 2.5} ${cy + 1}`} />
        </g>
      );
    }
    if (isAttention) {
      return (
        <g fill="#EF4444">
          <circle cx={cx1 + lookX} cy={cy + lookY} r="2.6" />
          <circle cx={cx2 + lookX} cy={cy + lookY} r="2.6" />
        </g>
      );
    }
    return (
      <g fill={color}>
        <ellipse cx={cx1 + lookX} cy={cy + lookY} rx="2" ry={isThinking ? '1.3' : '2.7'} />
        <ellipse cx={cx2 + lookX} cy={cy + lookY} rx="2" ry={isThinking ? '1.3' : '2.7'} />
      </g>
    );
  };

  return (
    <div style={bounceStyle} className="inline-flex items-center justify-center shrink-0 select-none">
      <svg width="28" height="24" viewBox="0 0 30 26" className="overflow-visible">
        {character === 'eyes' && (
          <g>
            <rect x="3" y="4" width="24" height="16" rx="8" fill="#161922" stroke="rgba(200,220,255,0.12)" />
            {renderEyes(10.5, 19.5, 12)}
          </g>
        )}
        {character === 'legs' && (
          <g>
            {renderEyes(10.5, 19.5, 10)}
            <path d="M10 19 L10 24 M10 24 L7.5 24" stroke="#F2F5FB" strokeWidth="2" strokeLinecap="round" />
            <path d="M20 19 L20 24 M20 24 L22.5 24" stroke="#F2F5FB" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}
        {character === 'tail' && (
          <path
            d={isMusic ? 'M6 16 Q16 6 24 14 Q28 18 25 22' : 'M6 15 Q16 22 25 14'}
            fill="none"
            stroke="#F5A623"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        )}
        {(character === 'pixel' || character === 'cat') && (
          <g>
            <path d="M5 9 L7 3 L12 7 L18 7 L23 3 L25 9 L25 19 Q25 22 20 22 L10 22 Q5 22 5 19 Z" fill="#F2F5FB" />
            <path d="M7.5 8 L8.5 5 L11 7.2 Z" fill="#F472B6" />
            <path d="M22.5 8 L21.5 5 L19 7.2 Z" fill="#F472B6" />
            {renderEyes(11, 19, 14, '#0B0D12')}
            <circle cx="15" cy="17.5" r="1.2" fill="#F472B6" />
            <circle cx="15" cy="21.5" r="1.6" fill="#F5A623" />
          </g>
        )}
        {character === 'spark' && (
          <g>
            <path
              d="M15 2 L18 10 L26 13 L18 16 L15 24 L12 16 L4 13 L12 10 Z"
              fill={isAttention ? '#EF4444' : isMusic ? accentColor : '#6E87FF'}
            />
            <circle cx="15" cy="13" r="2.2" fill="#F2F5FB" />
          </g>
        )}
        {character === 'fox' && (
          <g>
            <path d="M5 10 L7 3 L12 8 L18 8 L23 3 L25 10 L15 22 Z" fill="#EA580C" />
            <path d="M8 14 L15 22 L22 14 L15 16 Z" fill="#F8FAFC" />
            {renderEyes(11.5, 18.5, 12.5, '#0B0D12')}
            <circle cx="15" cy="19.5" r="1.3" fill="#0B0D12" />
          </g>
        )}
        {character === 'snowman' && (
          <g>
            <circle cx="15" cy="18" r="6.5" fill="#F2F5FB" />
            <circle cx="15" cy="9.5" r="4.8" fill="#F2F5FB" />
            <rect x="10.5" y="13" width="9" height="2.2" rx="1" fill="#EF4444" />
            <circle cx="13.5" cy="9" r="0.9" fill="#0B0D12" />
            <circle cx="16.5" cy="9" r="0.9" fill="#0B0D12" />
            <path d="M15 10.5 L18.5 11.2 L15 11.8 Z" fill="#F97316" />
          </g>
        )}
        {character === 'santa' && (
          <g>
            <circle cx="15" cy="14" r="6" fill="#FDBA74" />
            <path d="M8 10 Q15 1 22 10 Z" fill="#EF4444" />
            <circle cx="22" cy="8" r="2" fill="#F2F5FB" />
            <path d="M9 15 Q15 24 21 15 Z" fill="#F2F5FB" />
            {renderEyes(13, 17, 13, '#0B0D12')}
          </g>
        )}
        {character === 'bullfinch' && (
          <g>
            <circle cx="15" cy="14" r="7" fill="#EF4444" />
            <path d="M9 11 Q15 4 21 11 L21 13 L9 13 Z" fill="#18181B" />
            <path d="M21 13 L25 14 L21 15.5 Z" fill="#94A3B8" />
            <circle cx="17" cy="10.5" r="1.1" fill="#F2F5FB" />
          </g>
        )}
        {character === 'gingerbread' && (
          <g>
            <circle cx="15" cy="8" r="4.5" fill="#B45309" />
            <rect x="9" y="12" width="12" height="10" rx="4" fill="#B45309" />
            <circle cx="13.3" cy="7.5" r="0.9" fill="#F2F5FB" />
            <circle cx="16.7" cy="7.5" r="0.9" fill="#F2F5FB" />
            <circle cx="15" cy="15" r="1.1" fill="#EF4444" />
            <circle cx="15" cy="18.5" r="1.1" fill="#22C55E" />
          </g>
        )}
        {character === 'reindeer' && (
          <g>
            <path d="M9 7 L6 2 M9 5 L11 3 M21 7 L24 2 M21 5 L19 3" stroke="#D97706" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="15" cy="14" r="6.5" fill="#92400E" />
            {renderEyes(12.5, 17.5, 12.5)}
            <circle cx="15" cy="16.5" r="2" fill="#EF4444" />
          </g>
        )}
        {character === 'robot' && (
          <g>
            <line x1="15" y1="2" x2="15" y2="6" stroke="#6E87FF" strokeWidth="1.8" />
            <circle cx="15" cy="2" r="1.5" fill="#6E87FF" />
            <rect x="6" y="6" width="18" height="14" rx="4" fill="#1F2430" stroke="#6E87FF" strokeWidth="1.4" />
            {renderEyes(11.5, 18.5, 13, '#6E87FF')}
          </g>
        )}
        {character === 'ghost' && (
          <g>
            <path d="M7 14 A8 8 0 0 1 23 14 L23 22 L19.5 19.5 L15 22 L10.5 19.5 L7 22 Z" fill="#E2E8F0" />
            {renderEyes(12, 18, 13, '#0B0D12')}
          </g>
        )}
        {character === 'frog' && (
          <g>
            <circle cx="10" cy="8" r="3" fill="#22C55E" />
            <circle cx="20" cy="8" r="3" fill="#22C55E" />
            <ellipse cx="15" cy="15" rx="9" ry="6.5" fill="#22C55E" />
            {renderEyes(10, 20, 8, '#0B0D12')}
            <path d="M11 16 Q15 18.5 19 16" stroke="#0B0D12" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          </g>
        )}
        {character === 'panda' && (
          <g>
            <circle cx="8" cy="7" r="3" fill="#18181B" />
            <circle cx="22" cy="7" r="3" fill="#18181B" />
            <circle cx="15" cy="14" r="7.5" fill="#F8FAFC" />
            <ellipse cx="11.5" cy="13" rx="2.6" ry="3.2" fill="#18181B" />
            <ellipse cx="18.5" cy="13" rx="2.6" ry="3.2" fill="#18181B" />
            {renderEyes(11.5, 18.5, 13, '#F8FAFC')}
          </g>
        )}
        {character === 'owl' && (
          <g>
            <ellipse cx="15" cy="14" rx="7.5" ry="8" fill="#64748B" />
            <circle cx="11.5" cy="12" r="3.2" fill="#F8FAFC" />
            <circle cx="18.5" cy="12" r="3.2" fill="#F8FAFC" />
            {renderEyes(11.5, 18.5, 12, '#0B0D12')}
            <path d="M14 14.5 L15 17 L16 14.5 Z" fill="#F5A623" />
          </g>
        )}
        {(character === 'jellyfish' ||
          character === 'hamster' ||
          character === 'campfire' ||
          character === 'lens' ||
          character === 'newton' ||
          character === 'cloud' ||
          character === 'planet' ||
          character === 'wave' ||
          character === 'flame' ||
          character === 'compass' ||
          character === 'clockwork') && (
          <g>
            {character === 'planet' && (
              <>
                <circle cx="15" cy="13" r="5.5" fill="#6E87FF" />
                <ellipse cx="15" cy="13" rx="11" ry="3.2" fill="none" stroke="#C7D2FE" strokeWidth="1.6" transform="rotate(-18 15 13)" />
              </>
            )}
            {character === 'cloud' && (
              <path d="M8 18 H22 A4 4 0 0 0 22 10 A5.5 5.5 0 0 0 11 9 A4 4 0 0 0 8 18 Z" fill="#CBD5E1" />
            )}
            {(character === 'campfire' || character === 'flame') && (
              <path
                d="M15 3 C19 8 22 12 21 17 A6 6 0 0 1 9 17 C8 13 11 10 13 8 C13 10 15 11 15 3 Z"
                fill={character === 'campfire' ? '#F59E0B' : '#6E87FF'}
              />
            )}
            {character === 'jellyfish' && (
              <g>
                <path d="M7 13 A8 8 0 0 1 23 13 Z" fill="#818CF8" />
                <path d="M10 14 L9 22 M15 14 L15 23 M20 14 L21 22" stroke="#A5B4FC" strokeWidth="1.5" strokeLinecap="round" />
              </g>
            )}
            {character === 'lens' && (
              <g>
                <circle cx="15" cy="13" r="8" fill="#161922" stroke="#6E87FF" strokeWidth="1.8" />
                <circle cx={15 + lookX} cy={13 + lookY} r="3.5" fill="#6E87FF" opacity="0.85" />
                <circle cx={14 + lookX} cy={12 + lookY} r="1.2" fill="#F2F5FB" />
              </g>
            )}
            {character === 'compass' && (
              <g>
                <circle cx="15" cy="13" r="8" fill="#161922" stroke="rgba(200,220,255,0.28)" strokeWidth="1.5" />
                <path d={`M15 13 L${15 + lookX * 2.2} ${13 + lookY * 2.2 - 3}`} stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
                <circle cx="15" cy="13" r="1.6" fill="#F2F5FB" />
              </g>
            )}
            {character === 'clockwork' && (
              <g stroke="#94A3B8" strokeWidth="1.8" fill="none">
                <circle cx="11.5" cy="13" r="4.5" strokeDasharray="2 1.8" />
                <circle cx="19.5" cy="11" r="3.2" strokeDasharray="1.8 1.5" stroke="#6E87FF" />
              </g>
            )}
            {character === 'newton' && (
              <g>
                <line x1="7" y1="4" x2="23" y2="4" stroke="#858EA3" strokeWidth="1.5" />
                {[10, 13.5, 17, 20.5].map((x, idx) => (
                  <g key={x}>
                    <line x1={x} y1="4" x2={x + (idx === 0 && isMusic ? -3 : 0)} y2="17" stroke="#858EA3" strokeWidth="1" />
                    <circle cx={x + (idx === 0 && isMusic ? -3 : 0)} cy="18" r="1.9" fill="#CBD5E1" />
                  </g>
                ))}
              </g>
            )}
            {character === 'hamster' && (
              <g>
                <circle cx="15" cy="13" r="8" fill="none" stroke="#858EA3" strokeWidth="1.6" />
                <ellipse cx="15" cy="16" rx="4" ry="2.8" fill="#F59E0B" />
                <circle cx="17.5" cy="15" r="0.8" fill="#0B0D12" />
              </g>
            )}
            {character === 'wave' && (
              <path d="M15 3 L23 13 L15 23 L7 13 Z" fill="#6E87FF" stroke="#C7D2FE" strokeWidth="1.2" />
            )}
          </g>
        )}
      </svg>
    </div>
  );
};

export const CharacterRenderer = React.memo(CharacterRendererInner);
