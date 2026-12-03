import React, { useState } from 'react';
import { ClipboardPaste, Copy, Sparkles, Wrench, Loader2 } from 'lucide-react';
import QRCode from 'qrcode';
import type { Translations } from '../../i18n/translations';
import {
  cleanExtraSpaces,
  decodeBase64Utf8,
  encodeBase64Utf8,
  formatJsonText,
  getTextStats,
  removeLineBreaks,
  switchKeyboardLayout,
  transformTextCase,
  transliterateRuToLat,
} from '../../lib/pureLogic';
import { bridge } from '../../lib/bridge';

interface TextTabProps {
  value?: string;
  onChange?: (next: string) => void;
  clipboardLatest?: string;
  isLightTheme: boolean;
  t: Translations;
  onNotify: (msg: string) => void;
}

export const TextTab: React.FC<TextTabProps> = ({
  value,
  onChange,
  clipboardLatest = '',
  isLightTheme,
  t,
  onNotify,
}) => {
  const [internalText, setInternalText] = useState('');
  const text = value !== undefined ? value : internalText;
  const setText = (updater: string | ((prev: string) => string)) => {
    const next = typeof updater === 'function' ? updater(text) : updater;
    if (onChange) onChange(next);
    else setInternalText(next);
  };
  const [mode, setMode] = useState<'tools' | 'ai'>('tools');
  const [aiLoading, setAiLoading] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  const stats = getTextStats(text);

  const runTool = async (action: string) => {
    switch (action) {
      case 'layout':
        setText((v) => switchKeyboardLayout(v));
        break;
      case 'upper':
        setText((v) => transformTextCase(v, 'upper'));
        break;
      case 'lower':
        setText((v) => transformTextCase(v, 'lower'));
        break;
      case 'title':
        setText((v) => transformTextCase(v, 'title'));
        break;
      case 'sentence':
        setText((v) => transformTextCase(v, 'sentence'));
        break;
      case 'translit':
        setText((v) => transliterateRuToLat(v));
        break;
      case 'noNewlines':
        setText((v) => removeLineBreaks(v));
        break;
      case 'extraSpaces':
        setText((v) => cleanExtraSpaces(v));
        break;
      case 'jsonPretty': {
        const res = formatJsonText(text, true);
        if (res.ok) setText(res.value);
        else onNotify('Невалидный JSON');
        break;
      }
      case 'jsonMin': {
        const res = formatJsonText(text, false);
        if (res.ok) setText(res.value);
        else onNotify('Невалидный JSON');
        break;
      }
      case 'toBase64':
        setText((v) => encodeBase64Utf8(v));
        break;
      case 'fromBase64': {
        const res = decodeBase64Utf8(text);
        if (res.ok) setText(res.value);
        else onNotify('Невалидный Base64');
        break;
      }
      case 'urlEncode':
        setText((v) => encodeURIComponent(v));
        break;
      case 'qr': {
        if (!text.trim()) return;
        const url = await QRCode.toDataURL(text.trim(), {
          width: 200,
          margin: 1,
          color: { dark: '#F2F5FB', light: '#12151C' },
        });
        setQrUrl(url);
        break;
      }
    }
  };

  const runAiTransform = async (instruction: string) => {
    if (!text.trim() || aiLoading) return;
    setAiLoading(true);
    let acc = '';
    await bridge.streamAiChat(
      {
        messages: [
          {
            id: 'txt-req',
            role: 'user',
            text: `${instruction}. Верни только итоговый текст без пояснений:\n\n${text}`,
            createdAt: Date.now(),
          },
        ],
      },
      (delta) => {
        acc += delta;
        setText(acc);
      },
      () => setAiLoading(false),
      (err) => {
        setAiLoading(false);
        onNotify(err);
      }
    );
  };

  const surfaceCls = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';
  const btnCls = isLightTheme
    ? 'bg-[#ECEEF4] hover:bg-[#E2E6F0] border border-black/8 text-[#0D111A]'
    : 'bg-[#12151C] hover:bg-[#1C202B] border border-[rgba(200,220,255,0.06)] text-[#F2F5FB]';

  return (
    <div className="px-5 pb-4 grid grid-cols-[1.35fr_1fr] gap-3.5 h-full select-none relative">
      {/* Left Editor */}
      <div className="flex flex-col min-w-0">
        <div className={`${surfaceCls} rounded-[20px] p-4 flex-1 flex flex-col`}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t.text.placeholder}
            aria-label="Редактор текста"
            className="flex-1 w-full bg-transparent resize-none text-[13.5px] leading-relaxed placeholder-[#545C70] focus:outline-none island-scroll"
          />
        </div>

        <div className="pt-2.5 flex items-center justify-between text-[11.5px] text-[#858EA3]">
          <span className="tabular-nums">
            {stats.chars} {t.text.chars} · {stats.noSpaces} {t.text.noSpaces} · {stats.words} {t.text.words} · {stats.lines} {t.text.lines}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  const clip = (await navigator.clipboard?.readText()) || clipboardLatest;
                  if (clip) setText(clip);
                } catch {
                  if (clipboardLatest) setText(clipboardLatest);
                }
              }}
              title={t.text.pullClipboard}
              aria-label={t.text.pullClipboard}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(text).catch(() => {});
                onNotify('Результат скопирован в буфер');
              }}
              title={t.text.copyResult}
              aria-label={t.text.copyResult}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Right Tools / AI Grid */}
      <div className="flex flex-col min-w-0">
        <div
          className={`grid grid-cols-2 p-1 rounded-[14px] mb-2.5 ${
            isLightTheme ? 'bg-[#E2E6F0]' : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]'
          }`}
        >
          <button
            type="button"
            onClick={() => setMode('tools')}
            className={`py-1.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'tools'
                ? isLightTheme
                  ? 'bg-white text-[#0D111A] shadow-xs'
                  : 'bg-[#1F2430] text-[#F2F5FB]'
                : 'text-[#858EA3]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            {t.text.tools}
          </button>
          <button
            type="button"
            onClick={() => setMode('ai')}
            className={`py-1.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'ai'
                ? isLightTheme
                  ? 'bg-white text-[#0D111A] shadow-xs'
                  : 'bg-[#1F2430] text-[#F2F5FB]'
                : 'text-[#858EA3]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t.text.ai}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto island-scroll pr-1">
          {mode === 'tools' ? (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['layout', t.text.actions.layout],
                  ['upper', t.text.actions.upper],
                  ['lower', t.text.actions.lower],
                  ['title', t.text.actions.title],
                  ['sentence', t.text.actions.sentence],
                  ['translit', t.text.actions.translit],
                  ['noNewlines', t.text.actions.noNewlines],
                  ['extraSpaces', t.text.actions.extraSpaces],
                  ['jsonPretty', t.text.actions.jsonPretty],
                  ['jsonMin', t.text.actions.jsonMin],
                  ['toBase64', t.text.actions.toBase64],
                  ['fromBase64', t.text.actions.fromBase64],
                  ['urlEncode', t.text.actions.urlEncode],
                  ['qr', t.text.actions.qr],
                ] as [string, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => runTool(key)}
                  className={`${btnCls} rounded-[14px] py-2.5 px-3 text-[12.5px] font-medium text-center cursor-pointer transition-colors`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {[
                { label: t.text.aiActions.translateRuEn, prompt: 'Переведи этот текст на английский (если он на русском) или на русский (если на другом языке)' },
                { label: t.text.aiActions.fixGrammar, prompt: 'Исправь орфографию и пунктуацию, сохранив смысл и стиль' },
                { label: t.text.aiActions.shorten, prompt: 'Сократи текст, оставив только главную суть' },
                { label: t.text.aiActions.formal, prompt: 'Перепиши текст в аккуратном деловом стиле' },
                { label: t.text.aiActions.explain, prompt: 'Объясни этот текст простыми словами' },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={aiLoading}
                  onClick={() => runAiTransform(item.prompt)}
                  className={`${btnCls} w-full rounded-[14px] py-2.5 px-3.5 text-[12.5px] font-medium flex items-center justify-between cursor-pointer disabled:opacity-50`}
                >
                  <span>{item.label}</span>
                  {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6E87FF]" /> : <Sparkles className="w-3.5 h-3.5 text-[#6E87FF]" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {qrUrl && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setQrUrl(null)}>
          <div className="bg-[#12151C] border border-white/10 rounded-[20px] p-4 flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img src={qrUrl} alt="Generated QR" className="w-44 h-44 rounded-xl" />
            <button type="button" onClick={() => setQrUrl(null)} className="px-4 py-1.5 rounded-full bg-[#1F2430] text-[12px] cursor-pointer">
              Закрыть
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
