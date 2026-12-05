import React, { useEffect, useState } from 'react';
import {
  Plus,
  Check,
  BellPlus,
  Copy,
  Trash2,
  Bold,
  Italic,
  Strikethrough,
  Highlighter,
  List,
  ListOrdered,
  ListChecks,
  Pause,
  Play,
  Bell,
  X,
} from 'lucide-react';
import type { NoteFolder, ReminderItem, TimerState } from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { parseNaturalReminder } from '../../lib/pureLogic';

interface NoteTabProps {
  folders: NoteFolder[];
  timer: TimerState;
  reminders: ReminderItem[];
  isLightTheme: boolean;
  t: Translations;
  onSaveFolder: (folder: NoteFolder) => void;
  onDeleteFolder: (id: string) => void;
  onUpdateTimer: (next: TimerState) => void;
  onAddReminder: (text: string, dueAt: number, repeatRule: ReminderItem['repeatRule']) => void;
  onToggleReminder: (id: string, completed: boolean) => void;
  onDeleteReminder: (id: string) => void;
  onNotify: (msg: string) => void;
}

function formatTimerClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDueLabel(ts: number): string {
  const diffMin = Math.round((ts - Date.now()) / 60_000);
  if (diffMin > 0 && diffMin < 60) return `через ${diffMin} мин`;
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `сегодня ${hh}:${mm}`;
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `завтра ${hh}:${mm}`;
  return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} ${hh}:${mm}`;
}

function getLiveRemainingSec(timer: TimerState): number {
  if (timer.running && timer.endTimeMs != null) {
    return Math.max(0, Math.round((timer.endTimeMs - Date.now()) / 1000));
  }
  return Math.max(0, timer.remainingSec);
}

const NoteTimerBlock: React.FC<{
  timer: TimerState;
  t: Translations;
  onUpdateTimer: (next: TimerState) => void;
}> = React.memo(({ timer, t, onUpdateTimer }) => {
  const [editingLabel, setEditingLabel] = useState(false);
  const [displayRemainingSec, setDisplayRemainingSec] = useState(() => getLiveRemainingSec(timer));

  useEffect(() => {
    setDisplayRemainingSec(getLiveRemainingSec(timer));
    if (!timer.running || timer.endTimeMs == null) return;
    const id = window.setInterval(() => {
      const next = getLiveRemainingSec(timer);
      setDisplayRemainingSec((prev) => (prev === next ? prev : next));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer.running, timer.endTimeMs, timer.remainingSec, timer.totalSec]);

  const progress = timer.totalSec > 0 ? displayRemainingSec / timer.totalSec : 0;
  const radius = 38;
  const circum = 2 * Math.PI * radius;

  const endTimeDate = timer.endTimeMs
    ? new Date(timer.endTimeMs)
    : new Date(Date.now() + displayRemainingSec * 1000);
  const endTimeLabel = `${String(endTimeDate.getHours()).padStart(2, '0')}:${String(endTimeDate.getMinutes()).padStart(2, '0')}`;

  return (
    <div>
      <div className="flex items-center gap-3.5">
        <div className="relative w-[88px] h-[88px] shrink-0 flex items-center justify-center">
          <svg width="88" height="88" viewBox="0 0 88 88" className="-rotate-90">
            <circle cx="44" cy="44" r={radius} fill="none" stroke="rgba(245,166,35,0.16)" strokeWidth="5.5" />
            <circle
              cx="44"
              cy="44"
              r={radius}
              fill="none"
              stroke="#F5A623"
              strokeWidth="5.5"
              strokeDasharray={circum}
              strokeDashoffset={circum * (1 - progress)}
              strokeLinecap="round"
              className="transition-all duration-300"
            />
          </svg>
          <span className="absolute text-[18px] font-semibold tabular-nums">
            {formatTimerClock(displayRemainingSec)}
          </span>
        </div>

        <div className="flex-1 space-y-2">
          <button
            type="button"
            onClick={() => {
              const nextRun = !timer.running;
              const currentRem = getLiveRemainingSec(timer);
              onUpdateTimer({
                ...timer,
                running: nextRun,
                remainingSec: currentRem,
                endTimeMs: nextRun ? Date.now() + currentRem * 1000 : null,
              });
            }}
            className="w-full py-2.5 rounded-full bg-[#1F2430] hover:bg-[#282E3D] text-[#F2F5FB] text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            {timer.running ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {timer.running ? t.note.pause : t.note.start}
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const currentRem = getLiveRemainingSec(timer);
                onUpdateTimer({
                  ...timer,
                  totalSec: timer.totalSec + 60,
                  remainingSec: currentRem + 60,
                  endTimeMs: timer.running
                    ? (timer.endTimeMs ?? Date.now() + currentRem * 1000) + 60_000
                    : null,
                });
              }}
              className="py-1.5 rounded-full bg-[#1A1E28] hover:bg-[#232836] text-[11.5px] font-medium cursor-pointer"
            >
              {t.note.addOneMin}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateTimer({
                  ...timer,
                  running: false,
                  remainingSec: timer.totalSec,
                  endTimeMs: null,
                })
              }
              className="py-1.5 rounded-full bg-[#1A1E28] hover:bg-[#232836] text-[11.5px] font-medium cursor-pointer"
            >
              {t.note.reset}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11.5px] text-[#858EA3] gap-2">
        {editingLabel ? (
          <input
            value={timer.label}
            autoFocus
            onBlur={() => setEditingLabel(false)}
            onKeyDown={(e) => e.key === 'Enter' && setEditingLabel(false)}
            onChange={(e) => onUpdateTimer({ ...timer, label: e.target.value })}
            className="bg-[#1F2430] text-[#F2F5FB] px-2 py-0.5 rounded text-[11.5px] w-24"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingLabel(true)}
            className="font-semibold text-[#F2F5FB] hover:text-[#F5A623] cursor-pointer truncate"
          >
            {timer.label}
          </button>
        )}
        <span className="tabular-nums truncate">
          · {t.note.until} {endTimeLabel} · {t.note.total} {Math.round(timer.totalSec / 60)} {t.note.min}
        </span>
      </div>

      <div className="flex items-center gap-1 mt-2">
        {[5, 15, 25, 45].map((mins) => (
          <button
            key={mins}
            type="button"
            onClick={() =>
              onUpdateTimer({
                ...timer,
                totalSec: mins * 60,
                remainingSec: mins * 60,
                running: true,
                endTimeMs: Date.now() + mins * 60_000,
              })
            }
            className="flex-1 py-1 rounded-full bg-[#181C26] hover:bg-[#232836] text-[11px] text-[#858EA3] hover:text-[#F2F5FB] tabular-nums cursor-pointer"
          >
            {mins}м
          </button>
        ))}
      </div>
    </div>
  );
});

export const NoteTab: React.FC<NoteTabProps> = ({
  folders,
  timer,
  reminders,
  isLightTheme,
  t,
  onSaveFolder,
  onDeleteFolder,
  onUpdateTimer,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onNotify,
}) => {
  const [activeFolderId, setActiveFolderId] = useState(folders[0]?.id || 'folder-note');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState('');
  const [newFolderMode, setNewFolderMode] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [reminderInput, setReminderInput] = useState('');

  const activeFolder = folders.find((f) => f.id === activeFolderId) || folders[0];

  const cardSurface = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';

  const resolveTargetTask = () => {
    if (!activeFolder || activeFolder.tasks.length === 0) return null;
    if (selectedTaskId) {
      const found = activeFolder.tasks.find((tk) => tk.id === selectedTaskId);
      if (found) return found;
    }
    return activeFolder.tasks[activeFolder.tasks.length - 1];
  };

  const selectedTask = resolveTargetTask();

  const addTask = (opts?: { listType?: 'bullet' | 'ordered' }) => {
    if (!activeFolder) return;
    if (!newTaskText.trim()) {
      if (opts?.listType) {
        const target = resolveTargetTask();
        if (target) {
          toggleFormat('listType', opts.listType);
        }
      }
      return;
    }
    const createdId = `task-${Date.now()}`;
    const updated: NoteFolder = {
      ...activeFolder,
      tasks: [
        ...activeFolder.tasks,
        { id: createdId, text: newTaskText.trim(), done: false, listType: opts?.listType },
      ],
      updatedAt: Date.now(),
    };
    onSaveFolder(updated);
    setSelectedTaskId(createdId);
    setNewTaskText('');
  };

  const toggleTask = (taskId: string) => {
    if (!activeFolder) return;
    onSaveFolder({
      ...activeFolder,
      tasks: activeFolder.tasks.map((tk) => (tk.id === taskId ? { ...tk, done: !tk.done } : tk)),
      updatedAt: Date.now(),
    });
  };

  const cycleHighlight = (taskId?: string) => {
    if (!activeFolder || activeFolder.tasks.length === 0) return;
    const tid = taskId || resolveTargetTask()?.id;
    if (!tid) return;
    onSaveFolder({
      ...activeFolder,
      tasks: activeFolder.tasks.map((tk) => {
        if (tk.id !== tid) return tk;
        const next = tk.highlight === 'amber' ? 'blue' : tk.highlight === 'blue' ? undefined : 'amber';
        return { ...tk, highlight: next };
      }),
      updatedAt: Date.now(),
    });
  };

  const toggleFormat = (
    prop: 'bold' | 'italic' | 'strike' | 'listType',
    listValue?: 'bullet' | 'ordered'
  ) => {
    if (!activeFolder || activeFolder.tasks.length === 0) return;
    const target = resolveTargetTask();
    if (!target) return;
    setSelectedTaskId(target.id);
    onSaveFolder({
      ...activeFolder,
      tasks: activeFolder.tasks.map((tk) => {
        if (tk.id !== target.id) return tk;
        if (prop === 'listType') {
          return { ...tk, listType: tk.listType === listValue ? undefined : listValue };
        }
        return { ...tk, [prop]: !tk[prop] };
      }),
      updatedAt: Date.now(),
    });
  };

  const handleReminderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderInput.trim()) return;
    const parsed = parseNaturalReminder(reminderInput);
    onAddReminder(parsed.cleanText, parsed.dueAt, parsed.repeatRule);
    setReminderInput('');
  };

  const upcomingReminders = reminders.filter((r) => !r.completed);

  return (
    <div className="px-5 pb-4 grid grid-cols-[1.38fr_1fr] gap-3.5 h-full select-none">
      {/* Left: Note Lists & Editor */}
      <div className="flex flex-col min-w-0">
        {/* Folder pills */}
        <div className="flex items-center gap-1.5 mb-2.5 overflow-x-auto no-scrollbar">
          {folders.map((f) => {
            const active = f.id === activeFolder?.id;
            return (
              <div key={f.id} className="inline-flex items-center shrink-0 group">
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolderId(f.id);
                    setSelectedTaskId(null);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer transition-colors ${
                    active
                      ? isLightTheme
                        ? 'bg-[#0D111A] text-white'
                        : 'bg-[#232836] text-[#F2F5FB]'
                      : isLightTheme
                        ? 'bg-[#ECEEF4] text-[#545C70]'
                        : 'bg-[#12151C] text-[#858EA3] hover:text-[#F2F5FB]'
                  }`}
                >
                  {f.name}
                </button>
                {folders.length > 1 && active && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFolder(f.id);
                      const fallback = folders.find((x) => x.id !== f.id);
                      if (fallback) setActiveFolderId(fallback.id);
                    }}
                    aria-label={`Удалить список ${f.name}`}
                    className="ml-1 p-1 text-[#545C70] hover:text-[#EF4444] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {newFolderMode ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFolderName.trim()) return;
                const created: NoteFolder = {
                  id: `folder-${Date.now()}`,
                  name: newFolderName.trim(),
                  contentHtml: newFolderName.trim(),
                  tasks: [],
                  updatedAt: Date.now(),
                };
                onSaveFolder(created);
                setActiveFolderId(created.id);
                setNewFolderName('');
                setNewFolderMode(false);
              }}
              className="inline-flex items-center gap-1"
            >
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t.note.folderPlaceholder}
                autoFocus
                className="px-2.5 py-1 rounded-full bg-[#1F2430] text-[12px] w-28 focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setNewFolderMode(true)}
              aria-label={t.note.newFolder}
              className="w-7 h-7 rounded-full bg-[#161922] hover:bg-[#1F2430] text-[#858EA3] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Rich Note Card */}
        <div className={`${cardSurface} rounded-[20px] p-4 flex-1 flex flex-col justify-between min-h-0`}>
          <div className="flex-1 overflow-y-auto island-scroll space-y-2 pr-1">
            {activeFolder ? (
              <>
                <input
                  value={activeFolder.contentHtml}
                  onChange={(e) =>
                    onSaveFolder({ ...activeFolder, contentHtml: e.target.value, updatedAt: Date.now() })
                  }
                  aria-label="Заголовок заметки"
                  className="w-full bg-transparent text-[14.5px] font-bold focus:outline-none"
                />

                <div className="space-y-1.5 pt-1">
                  {activeFolder.tasks.map((tk, idx) => {
                    const isSelected = selectedTask?.id === tk.id;
                    const isEditing = editingTaskId === tk.id;
                    const orderedNum =
                      activeFolder.tasks
                        .slice(0, idx + 1)
                        .filter((item) => item.listType === 'ordered').length;
                    return (
                      <div
                        key={tk.id}
                        onClick={() => setSelectedTaskId(tk.id)}
                        className={`flex items-center gap-2.5 group rounded-lg px-1.5 py-0.5 transition-colors ${
                          isSelected ? 'bg-white/4' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleTask(tk.id);
                          }}
                          aria-label={`Отметить ${tk.text}`}
                          className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            tk.done
                              ? 'bg-[#F5A623] text-[#08090C]'
                              : 'border border-[#545C70] hover:border-[#F5A623]'
                          }`}
                        >
                          {tk.done && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>

                        {tk.listType === 'bullet' && (
                          <span className="text-[#858EA3] text-[14px] leading-none shrink-0">•</span>
                        )}
                        {tk.listType === 'ordered' && (
                          <span className="text-[#858EA3] text-[12px] font-mono tabular-nums shrink-0">
                            {orderedNum}.
                          </span>
                        )}

                        {isEditing ? (
                          <input
                            value={tk.text}
                            autoFocus
                            onBlur={() => setEditingTaskId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') setEditingTaskId(null);
                            }}
                            onChange={(e) =>
                              onSaveFolder({
                                ...activeFolder,
                                tasks: activeFolder.tasks.map((x) =>
                                  x.id === tk.id ? { ...x, text: e.target.value } : x
                                ),
                                updatedAt: Date.now(),
                              })
                            }
                            className="flex-1 bg-transparent text-[13.5px] focus:outline-none"
                          />
                        ) : (
                          <span
                            onDoubleClick={() => setEditingTaskId(tk.id)}
                            className={`text-[13.5px] flex-1 leading-snug cursor-text ${
                              tk.bold ? 'font-bold' : ''
                            } ${tk.italic ? 'italic' : ''} ${
                              tk.done || tk.strike ? 'line-through' : ''
                            } ${
                              tk.done
                                ? 'text-[#545C70]'
                                : tk.highlight === 'amber'
                                  ? 'bg-[#F5A623]/28 text-[#FDE68A] px-1.5 py-0.5 rounded-md'
                                  : tk.highlight === 'blue'
                                    ? 'bg-[#6E87FF]/28 text-[#C7D2FE] px-1.5 py-0.5 rounded-md'
                                    : ''
                            }`}
                          >
                            {tk.text}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSaveFolder({
                              ...activeFolder,
                              tasks: activeFolder.tasks.filter((x) => x.id !== tk.id),
                              updatedAt: Date.now(),
                            });
                          }}
                          aria-label="Удалить строку"
                          className="opacity-0 group-hover:opacity-100 text-[#545C70] hover:text-[#EF4444] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addTask();
                  }}
                  className="pt-2"
                >
                  <input
                    value={newTaskText}
                    onChange={(e) => setNewTaskText(e.target.value)}
                    placeholder="+ Добавить задачу или строку (Enter)..."
                    className="w-full bg-transparent text-[13px] placeholder-[#545C70] focus:outline-none"
                  />
                </form>
              </>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 text-[#545C70]">
                <span className="text-[13px]">Нет заметок</span>
                <button
                  type="button"
                  onClick={() => {
                    const created: NoteFolder = {
                      id: `folder-${Date.now()}`,
                      name: 'Заметка',
                      contentHtml: 'Новая заметка',
                      tasks: [],
                      updatedAt: Date.now(),
                    };
                    onSaveFolder(created);
                    setActiveFolderId(created.id);
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-[#1F2430] hover:bg-[#282E3D] text-[#F2F5FB] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Создать заметку
                </button>
              </div>
            )}
          </div>

          {/* Formatting & Actions Toolbar */}
          <div className="pt-2.5 border-t border-white/6 flex items-center justify-between gap-2 text-[#858EA3]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => cycleHighlight()}
                title="Выделить цветом"
                aria-label="Выделить цветом"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.highlight ? 'bg-white/10 text-[#F5A623]' : ''
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => addTask()}
                title="Чекбокс"
                aria-label="Добавить задачу"
                className="p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('bold')}
                title="Жирный"
                aria-label="Жирный"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.bold ? 'bg-white/12 text-[#F2F5FB]' : ''
                }`}
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('italic')}
                title="Курсив"
                aria-label="Курсив"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.italic ? 'bg-white/12 text-[#F2F5FB]' : ''
                }`}
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('strike')}
                title="Зачёркнутый"
                aria-label="Зачёркнутый"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.strike ? 'bg-white/12 text-[#F2F5FB]' : ''
                }`}
              >
                <Strikethrough className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => addTask({ listType: 'bullet' })}
                title="Маркированный список"
                aria-label="Маркированный список"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.listType === 'bullet' ? 'bg-white/12 text-[#F2F5FB]' : ''
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => addTask({ listType: 'ordered' })}
                title="Нумерованный список"
                aria-label="Нумерованный список"
                className={`p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer ${
                  selectedTask?.listType === 'ordered' ? 'bg-white/12 text-[#F2F5FB]' : ''
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-[#22C55E]" />
              <button
                type="button"
                onClick={() => {
                  const target = selectedTask && !selectedTask.done ? selectedTask : activeFolder?.tasks.find((x) => !x.done);
                  if (target) {
                    const parsed = parseNaturalReminder(target.text);
                    onAddReminder(parsed.cleanText, parsed.dueAt, parsed.repeatRule);
                    onNotify(`Напоминание создано: ${parsed.cleanText}`);
                  }
                }}
                className="inline-flex items-center gap-1 text-[11.5px] hover:text-[#F2F5FB] cursor-pointer"
              >
                <BellPlus className="w-3.5 h-3.5" />
                {t.note.remindFromLine}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!activeFolder) return;
                  const txt = [activeFolder.contentHtml, ...activeFolder.tasks.map((tk) => `${tk.done ? '[x]' : '[ ]'} ${tk.text}`)].join('\n');
                  navigator.clipboard?.writeText(txt).catch(() => {});
                  onNotify('Заметка скопирована');
                }}
                aria-label={t.note.copyAll}
                className="p-1.5 rounded-lg hover:bg-white/8 hover:text-[#F2F5FB] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => activeFolder && onSaveFolder({ ...activeFolder, tasks: [], updatedAt: Date.now() })}
                aria-label={t.note.clear}
                className="p-1.5 rounded-lg hover:bg-white/8 hover:text-[#EF4444] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Timer + Reminders */}
      <div className={`${cardSurface} rounded-[20px] p-4 flex flex-col justify-between min-h-0`}>
        {/* Timer Block */}
        <NoteTimerBlock timer={timer} t={t} onUpdateTimer={onUpdateTimer} />

        <div className="h-[1px] bg-white/6 my-2.5" />

        {/* Reminders */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#858EA3] mb-2">
            <Bell className="w-3.5 h-3.5" />
            <span>{t.note.reminders}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#1F2430] text-[11px] text-[#F2F5FB] tabular-nums">
              {upcomingReminders.length}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto island-scroll space-y-2 pr-1">
            {upcomingReminders.length === 0 ? (
              <div className="text-[12px] text-[#545C70] py-2">{t.note.noReminders}</div>
            ) : (
              upcomingReminders.map((rem) => (
                <div key={rem.id} className="flex items-start justify-between gap-2 group">
                  <button
                    type="button"
                    onClick={() => onToggleReminder(rem.id, true)}
                    className="flex items-start gap-2 text-left min-w-0 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5 text-[#858EA3] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium truncate">{rem.text}</div>
                      <div className="text-[11px] text-[#858EA3] tabular-nums">
                        {formatDueLabel(rem.dueAt)}
                        {rem.repeatRule === 'daily' && ` · ${t.note.everyDay}`}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteReminder(rem.id)}
                    aria-label="Удалить напоминание"
                    className="opacity-0 group-hover:opacity-100 text-[#545C70] hover:text-[#EF4444] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleReminderSubmit} className="mt-2">
            <input
              value={reminderInput}
              onChange={(e) => setReminderInput(e.target.value)}
              placeholder={t.note.reminderPlaceholder}
              className={`w-full rounded-[12px] px-3 py-2 text-[12px] placeholder-[#545C70] focus:outline-none ${
                isLightTheme ? 'bg-[#E2E6F0] text-[#0D111A]' : 'bg-[#181C26] text-[#F2F5FB] border border-white/6'
              }`}
            />
          </form>
        </div>
      </div>
    </div>
  );
};
