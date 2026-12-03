import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Globe,
  SquarePen,
  Paperclip,
  Mic,
  ArrowUp,
  Copy,
  RotateCcw,
  FileText,
  X,
  ExternalLink,
} from 'lucide-react';
import type { ChatAttachment, ChatMessage, ChatThread, IslandSettings } from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge } from '../../lib/bridge';

interface ChatTabProps {
  settings: IslandSettings;
  threads: ChatThread[];
  isLightTheme: boolean;
  t: Translations;
  pendingPrompt?: { id: number; text: string } | null;
  onConsumePendingPrompt?: () => void;
  onUpdateThreads: (next: ChatThread[]) => void;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onToggleVoice: () => void;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
}

const WEB_AI_URLS: Record<'gemini' | 'deepseek' | 'chatgpt', { name: string; url: string }> = {
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/' },
  deepseek: { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
};

export const ChatTab: React.FC<ChatTabProps> = ({
  settings,
  threads,
  isLightTheme,
  t,
  pendingPrompt,
  onConsumePendingPrompt,
  onUpdateThreads,
  onUpdateSettings,
  onToggleVoice,
  onOpenAiSettings,
  onNotify,
}) => {
  const [activeThreadId, setActiveThreadId] = useState<string>(threads[0]?.id || 'thread-1');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [streaming, setStreaming] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastConsumedPromptIdRef = useRef<number | null>(null);

  const webMode = settings.ai.webMode || 'island';
  const currentThread = threads.find((th) => th.id === activeThreadId) || {
    id: activeThreadId,
    title: 'Новый чат',
    messages: [],
    updatedAt: Date.now(),
  };

  const startNewChat = () => {
    const id = `thread-${Date.now()}`;
    const next: ChatThread = { id, title: 'Новый чат', messages: [], updatedAt: Date.now() };
    onUpdateThreads([next, ...threads]);
    setActiveThreadId(id);
    setAttachments([]);
  };

  const handleFilesSelected = async (files: FileList) => {
    const added: ChatAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      const isImg = file.type.startsWith('image/');
      const sizeLabel = `${(file.size / 1024).toFixed(0)} КБ`;
      if (isImg) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        added.push({
          id: `att-${Date.now()}-${Math.random()}`,
          name: file.name,
          kind: 'image',
          mimeType: file.type,
          sizeLabel,
          dataUrl,
        });
      } else {
        const textContent = await file.text().catch(() => '');
        added.push({
          id: `att-${Date.now()}-${Math.random()}`,
          name: file.name,
          kind: 'document',
          mimeType: file.type || 'text/plain',
          sizeLabel,
          extractedText: textContent.slice(0, 12000),
        });
      }
    }
    setAttachments((prev) => [...prev, ...added]);
  };

  const sendMessage = async (overrideMessages?: ChatMessage[]) => {
    if (streaming) return;
    const baseMsgs = overrideMessages ?? currentThread.messages;
    let nextMsgs = baseMsgs;

    if (!overrideMessages) {
      if (!input.trim() && attachments.length === 0) return;
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        role: 'user',
        text: input.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
        createdAt: Date.now(),
      };
      nextMsgs = [...baseMsgs, userMsg];
      setInput('');
      setAttachments([]);
    }

    const assistantId = `msg-ai-${Date.now()}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: Date.now(),
    };

    const withAssistant = [...nextMsgs, placeholderAssistant];
    const title = nextMsgs[0]?.text.slice(0, 42) || 'Новый чат';
    const upsertThread = (msgs: ChatMessage[]) => {
      const updated: ChatThread = { id: currentThread.id, title, messages: msgs, updatedAt: Date.now() };
      const exists = threads.some((x) => x.id === currentThread.id);
      onUpdateThreads(exists ? threads.map((x) => (x.id === currentThread.id ? updated : x)) : [updated, ...threads]);
    };

    upsertThread(withAssistant);
    setStreaming(true);

    let fullText = '';
    await bridge.streamAiChat(
      { threadId: currentThread.id, title, messages: nextMsgs },
      (delta) => {
        fullText += delta;
        upsertThread(withAssistant.map((m) => (m.id === assistantId ? { ...m, text: fullText } : m)));
      },
      () => {
        setStreaming(false);
        bridge.saveChatThread({
          id: currentThread.id,
          title,
          messages: withAssistant.map((m) => (m.id === assistantId ? { ...m, text: fullText } : m)),
          updatedAt: Date.now(),
        });
      },
      (err) => {
        setStreaming(false);
        const errText = `Ошибка: ${err}`;
        upsertThread(withAssistant.map((m) => (m.id === assistantId ? { ...m, text: errText } : m)));
      }
    );
  };

  useEffect(() => {
    if (!pendingPrompt || !pendingPrompt.text.trim()) return;
    if (lastConsumedPromptIdRef.current === pendingPrompt.id) return;
    lastConsumedPromptIdRef.current = pendingPrompt.id;

    const userMsg: ChatMessage = {
      id: `msg-${pendingPrompt.id}`,
      role: 'user',
      text: pendingPrompt.text.trim(),
      createdAt: Date.now(),
    };
    onConsumePendingPrompt?.();
    if (webMode !== 'island') {
      onUpdateSettings({ ai: { ...settings.ai, webMode: 'island' } });
    }
    sendMessage([...currentThread.messages, userMsg]);
  }, [pendingPrompt]);

  return (
    <div className="px-5 pb-4 flex flex-col h-full select-none">
      {/* Top Provider Mode Switcher */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div
          className={`inline-flex items-center p-1 rounded-full ${
            isLightTheme ? 'bg-[#E2E6F0]' : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]'
          }`}
        >
          <button
            type="button"
            onClick={() => onUpdateSettings({ ai: { ...settings.ai, webMode: 'island' } })}
            className={`px-3 py-1 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              webMode === 'island'
                ? 'bg-[#F2F5FB] text-[#08090C]'
                : 'text-[#858EA3] hover:text-[#F2F5FB]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t.chat.islandAi}
          </button>
          {(['gemini', 'deepseek', 'chatgpt'] as const).map((site) => (
            <button
              key={site}
              type="button"
              onClick={() => onUpdateSettings({ ai: { ...settings.ai, webMode: site } })}
              className={`px-3 py-1 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                webMode === site
                  ? 'bg-[#F2F5FB] text-[#08090C]'
                  : 'text-[#858EA3] hover:text-[#F2F5FB]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              {WEB_AI_URLS[site].name}
            </button>
          ))}
        </div>

        <span className="text-[11px] text-[#545C70] font-mono truncate">{settings.ai.model}</span>
      </div>

      {/* Body: Either Island AI Chat or Web AI Launcher Card */}
      {webMode !== 'island' ? (
        <div className="flex-1 rounded-[20px] bg-[#12151C] border border-[rgba(200,220,255,0.06)] p-6 flex flex-col items-center justify-center text-center gap-3">
          <Globe className="w-8 h-8 text-[#6E87FF]" />
          <div className="text-[15px] font-semibold">{WEB_AI_URLS[webMode].name} (веб-версия без API-ключа)</div>
          <p className="text-[12.5px] text-[#858EA3] max-w-md">
            Откройте {WEB_AI_URLS[webMode].name} напрямую в вашем аккаунте без настройки ключей.
          </p>
          <a
            href={WEB_AI_URLS[webMode].url}
            target="_blank"
            rel="noreferrer"
            className="px-4 py-2 rounded-full bg-[#6E87FF] text-[#08090C] text-[13px] font-semibold inline-flex items-center gap-2"
          >
            <ExternalLink className="w-4 h-4" />
            Открыть {WEB_AI_URLS[webMode].name}
          </a>
        </div>
      ) : (
        <>
          {/* Messages */}
          <div className="flex-1 overflow-y-auto island-scroll space-y-3 pr-1">
            {currentThread.messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-6">
                <div className="w-9 h-9 rounded-full bg-[#1F2430] text-[#6E87FF] flex items-center justify-center">
                  <Sparkles className="w-4.5 h-4.5" />
                </div>
                <div className="text-[13.5px] font-medium">Чат с ИИ готов к работе</div>
                {!settings.ai.hasKey && (
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="text-[12px] text-[#6E87FF] hover:underline cursor-pointer"
                  >
                    {t.chat.noKeyHint} ({t.chat.openSettings})
                  </button>
                )}
              </div>
            ) : (
              currentThread.messages.map((msg) => (
                <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex items-center gap-2 mb-1.5">
                      {msg.attachments.map((att) =>
                        att.kind === 'image' && att.dataUrl ? (
                          <img
                            key={att.id}
                            src={att.dataUrl}
                            alt={att.name}
                            className="h-14 w-20 rounded-xl object-cover border border-white/10"
                          />
                        ) : (
                          <div
                            key={att.id}
                            className="px-3 py-2 rounded-xl bg-[#161922] border border-white/8 flex items-center gap-2 text-[12px]"
                          >
                            <FileText className="w-4 h-4 text-[#6E87FF]" />
                            <div>
                              <div className="font-medium leading-tight">{att.name}</div>
                              <div className="text-[10.5px] text-[#858EA3]">{att.sizeLabel}</div>
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <div className="max-w-[78%] rounded-[18px] px-4 py-2.5 bg-[#1C202B] text-[#F2F5FB] text-[13.5px] leading-relaxed">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="w-full flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-full bg-[#1C2133] text-[#6E87FF] flex items-center justify-center shrink-0 mt-0.5">
                        <Sparkles className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap select-text">
                          {msg.text || (streaming ? '...' : '')}
                        </div>
                        {msg.text && (
                          <div className="flex items-center gap-2 mt-1.5 text-[#545C70]">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(msg.text).catch(() => {});
                                onNotify('Ответ скопирован');
                              }}
                              aria-label={t.chat.copy}
                              className="p-1 hover:text-[#F2F5FB] cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const idx = currentThread.messages.findIndex((m) => m.id === msg.id);
                                if (idx > 0) sendMessage(currentThread.messages.slice(0, idx));
                              }}
                              aria-label={t.chat.retry}
                              className="p-1 hover:text-[#F2F5FB] cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Pending Attachments */}
          {attachments.length > 0 && (
            <div className="flex items-center gap-2 py-1.5 overflow-x-auto">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="px-2.5 py-1 rounded-xl bg-[#161922] border border-white/10 text-[11.5px] flex items-center gap-1.5"
                >
                  <span className="truncate max-w-[120px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                    className="text-[#858EA3] hover:text-[#EF4444] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Composer */}
          <div className="pt-2 flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={startNewChat}
              title={t.chat.newChat}
              aria-label={t.chat.newChat}
              className="p-2.5 rounded-full text-[#858EA3] hover:text-[#F2F5FB] hover:bg-[#161922] cursor-pointer"
            >
              <SquarePen className="w-4 h-4" />
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className={`flex-1 flex items-center gap-2 rounded-full px-3.5 py-1.5 ${
                isLightTheme ? 'bg-[#ECEEF4] border border-black/8' : 'bg-[#161922] border border-[rgba(200,220,255,0.08)]'
              }`}
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t.chat.attach}
                className="text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t.chat.inputPlaceholder}
                className="flex-1 bg-transparent text-[13.5px] placeholder-[#545C70] focus:outline-none py-1"
              />
              <button
                type="button"
                onClick={onToggleVoice}
                aria-label={t.chat.dictate}
                className="text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={streaming || (!input.trim() && attachments.length === 0)}
                aria-label={t.chat.send}
                className="w-8 h-8 rounded-full bg-[#2B3140] hover:bg-[#6E87FF] hover:text-[#08090C] text-[#F2F5FB] flex items-center justify-center disabled:opacity-40 cursor-pointer transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
