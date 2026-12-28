import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  ImagePlus,
  Loader2,
  MessageSquareText,
  Mic,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { createModerationAlert } from '../lib/dataService.ts';
import { compressOcrPhoto } from '../lib/imageUtils.ts';
import { MissingBrowserKeyError } from '../lib/geminiScanner.ts';
import { detectInappropriateLanguage } from '../lib/moderation.ts';
import {
  isUrduScript,
  sendStudyChatMessage,
  type StudyChatTurn,
} from '../lib/studyChatbot.ts';
import { useSpeechToText, type SpeechLangCode } from '../lib/useSpeechToText.ts';

interface FloatingMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreviewUrl?: string;
}

const FLOATING_HISTORY_KEY = 'sparkai_floating_history_v1';

function loadSavedFloatingMessages(): FloatingMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FLOATING_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m): m is FloatingMessage => Boolean(m && typeof m === 'object' && typeof (m as FloatingMessage).text === 'string'))
      .slice(-40)
      .map((m) => ({
        id: String(m.id || `fh-${Math.random()}`),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        text: m.text.slice(0, 8000),
      }));
  } catch {
    return [];
  }
}

function saveFloatingMessages(items: FloatingMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    const compact = items.slice(-40).map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text.slice(0, 8000),
    }));
    window.localStorage.setItem(FLOATING_HISTORY_KEY, JSON.stringify(compact));
  } catch {
    // ignore storage quota errors
  }
}

const QUICK_PROMPTS: Array<{ label: string; rtl: boolean }> = [
  { label: 'How do I pay for a plan?', rtl: false },
  { label: 'فعل اور فاعل میں فرق سمجھائیں', rtl: true },
];

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={idx++} className="font-semibold text-slate-950">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={idx++} className="px-1 py-0.5 rounded bg-slate-200/70 font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

function ReplyBody({ text, rtl }: { text: string; rtl: boolean }) {
  const lines = text.split('\n');
  return (
    <div
      dir={rtl ? 'rtl' : 'ltr'}
      className={`space-y-1 ${
        rtl ? 'font-urdu text-right text-[14px] leading-[1.95]' : 'text-[13px] leading-relaxed text-slate-800'
      }`}
    >
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        const heading = /^#{1,3}\s+(.*)$/.exec(line);
        if (heading) {
          return (
            <p key={i} className="font-bold text-slate-950 pt-0.5">
              {renderInline(heading[1])}
            </p>
          );
        }
        const bullet = /^[-*•]\s+(.*)$/.exec(line);
        if (bullet) {
          return (
            <div key={i} className="flex items-start gap-1.5">
              <span className="text-[#14532D] font-bold shrink-0">•</span>
              <span className="flex-1 min-w-0">{renderInline(bullet[1])}</span>
            </div>
          );
        }
        const num = /^(\d+[.)])\s+(.*)$/.exec(line);
        if (num) {
          return (
            <div key={i} className="flex items-start gap-1.5">
              <span className="text-[#14532D] font-semibold shrink-0 tabular-nums">{num[1]}</span>
              <span className="flex-1 min-w-0">{renderInline(num[2])}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export function FloatingStudyChat() {
  const { user, profile, isAdmin } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<FloatingMessage[]>(() => loadSavedFloatingMessages());
  const [inputText, setInputText] = useState('');
  const [stagedBase64, setStagedBase64] = useState('');
  const [stagedMime, setStagedMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [stagedPreview, setStagedPreview] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<SpeechLangCode>('ur-PK');

  const {
    listening: isListening,
    stop: stopListening,
    toggle: toggleListening,
  } = useSpeechToText({
    lang: speechLang,
    onTranscriptChange: (nextText) => setInputText(nextText),
    onError: (msg) => setError(msg),
  });

  useEffect(() => {
    saveFloatingMessages(messages);
  }, [messages]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages, sending]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const processed = await compressOcrPhoto(file);
      setStagedBase64(processed.base64);
      setStagedMime(processed.mimeType);
      setStagedPreview(processed.previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clearImage = () => {
    setStagedBase64('');
    setStagedPreview('');
  };

  const sendMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? inputText).trim();
    const hasImg = Boolean(stagedBase64 && !overrideText);
    if ((!trimmed && !hasImg) || sending) return;

    if (isListening) stopListening();

    const userText =
      trimmed || 'Please solve and explain the question in this image.';

    const userMsg: FloatingMessage = {
      id: `fu-${Date.now()}`,
      role: 'user',
      text: userText,
      imagePreviewUrl: hasImg ? stagedPreview : undefined,
    };
    const nextHistory: StudyChatTurn[] = [...messages, userMsg].map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const sendBase64 = hasImg ? stagedBase64 : undefined;
    const sendMime = hasImg ? stagedMime : undefined;

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideText) {
      setInputText('');
      clearImage();
    }
    setError('');
    setSending(true);

    // Check for abusive/inappropriate language for ALL users (including admin & guests)
    const modCheck = detectInappropriateLanguage(userText);
    if (modCheck.flagged) {
      void createModerationAlert({
        senderUid: user?.uid || 'guest',
        senderEmail: user?.email || 'guest@visitor',
        senderName:
          profile?.displayName ||
          user?.displayName ||
          (user?.email ? user.email.split('@')[0] : 'Home Visitor'),
        senderRole: user ? (isAdmin ? 'admin' : 'user') : 'guest',
        source: 'floating_chat',
        messageText: userText,
        matchedTerms: modCheck.matchedTerms,
        severity: modCheck.severity,
      });
    }

    const assistantMsgId = `fa-${Date.now()}`;
    let streamMessageAdded = false;

    try {
      const reply = await sendStudyChatMessage({
        messages: nextHistory,
        imageBase64: sendBase64,
        mimeType: sendMime,
        languageMode: 'auto',
        onChunk: (accumulatedText) => {
          if (!accumulatedText) return;
          if (!streamMessageAdded) {
            streamMessageAdded = true;
            setMessages((prev) => [
              ...prev,
              { id: assistantMsgId, role: 'assistant', text: accumulatedText },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, text: accumulatedText } : m))
            );
          }
        },
      });
      if (!streamMessageAdded) {
        setMessages((prev) => [...prev, { id: assistantMsgId, role: 'assistant', text: reply }]);
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: reply } : m))
        );
      }
    } catch (err) {
      if (err instanceof MissingBrowserKeyError) {
        setError(
          !user
            ? 'Please sign in with any email to use SparkAI.'
            : isAdmin
            ? 'No shared Gemini API key set yet. Paste it in Admin Panel → AI Settings.'
            : 'SparkAI is temporarily unavailable right now. Please try again shortly.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Could not get a reply right now.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const composerIsUrdu =
    (isListening && speechLang === 'ur-PK') ||
    isUrduScript(inputText);

  const handleMicToggle = () => {
    setError('');
    toggleListening(inputText);
  };

  return (
    <>
      {/* Floating popup chat window (WhatsApp-style bottom-right widget) */}
      {open && (
        <div
          className="fixed bottom-22 right-4 sm:right-5 z-50 w-[calc(100vw-2rem)] sm:w-[390px] h-[520px] max-h-[calc(100vh-7rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          role="dialog"
          aria-label="SparkAI Chatbot"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[#14532D] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <MessageSquareText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight truncate">SparkAI</p>
                <p className="text-[11px] text-emerald-100 leading-tight truncate">
                  Study Tutor &amp; ParchaPro Help · EN / اردو
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isListening) stopListening();
                  setMessages([]);
                  saveFloatingMessages([]);
                  setError('');
                  setInputText('');
                  clearImage();
                }}
                className="p-1.5 rounded-md hover:bg-white/15 transition-colors"
                title="New chat"
                aria-label="Reset chat"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isListening) stopListening();
                  setOpen(false);
                }}
                className="p-1.5 rounded-md hover:bg-white/15 transition-colors"
                aria-label="Close SparkAI"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 text-[11px] text-red-800 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 shrink-0">
              <span className="min-w-0">{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="text-red-700 shrink-0"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Thread */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 bg-[#F8F9FA]">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-3 space-y-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#14532D]">
                  <MessageSquareText className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">Hi! I&apos;m SparkAI</p>
                  <p className="text-xs text-slate-600">
                    Ask anything in English or اردو — type, speak with the mic, or send a photo. Chats stay saved in this browser.
                  </p>
                </div>
                <div className="w-full space-y-1.5 pt-1">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      dir={q.rtl ? 'rtl' : 'ltr'}
                      onClick={() => void sendMessage(q.label)}
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white hover:border-[#14532D]/40 hover:bg-emerald-50/50 transition-colors ${
                        q.rtl ? 'font-urdu text-right text-[13px]' : 'text-left text-slate-800'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const rtl = isUrduScript(msg.text);
                return (
                  <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[88%] rounded-xl px-3 py-2 border ${
                        isUser
                          ? 'bg-[#14532D] text-white border-[#14532D]'
                          : 'bg-white text-slate-900 border-slate-200'
                      }`}
                    >
                      {msg.imagePreviewUrl && (
                        <img
                          src={msg.imagePreviewUrl}
                          alt="Uploaded question"
                          className="max-h-40 rounded border border-white/25 bg-white object-contain mb-2"
                        />
                      )}
                      {isUser ? (
                        <p
                          dir={rtl ? 'rtl' : 'ltr'}
                          className={`whitespace-pre-wrap break-words ${
                            rtl ? 'font-urdu text-right text-[14px] leading-[1.9]' : 'text-[13px] leading-relaxed'
                          }`}
                        >
                          {msg.text}
                        </p>
                      ) : (
                        <>
                          <ReplyBody text={msg.text} rtl={rtl} />
                          <div className="mt-1.5 pt-1 border-t border-slate-100 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.text)}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-slate-900"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[#14532D]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14532D]" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="p-2.5 border-t border-slate-200 bg-white space-y-2 shrink-0">
            {stagedPreview && (
              <div className="flex items-center gap-2 p-1.5 rounded border border-slate-200 bg-slate-50 w-fit max-w-full">
                <img
                  src={stagedPreview}
                  alt="Preview"
                  className="w-9 h-9 rounded object-cover bg-white border border-slate-200 shrink-0"
                />
                <span className="text-[11px] text-slate-700 truncate">Photo ready</span>
                <button
                  type="button"
                  onClick={clearImage}
                  className="p-0.5 text-slate-500 hover:text-red-700"
                  aria-label="Remove image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {isListening && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded border border-red-200 bg-red-50 text-[11px] text-red-800">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-600" />
                  </span>
                  <span className={speechLang === 'ur-PK' ? 'font-urdu truncate' : 'font-medium truncate'}>
                    {speechLang === 'ur-PK' ? 'سن رہا ہوں (اردو)...' : 'Listening (EN)...'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopListening}
                  className="px-1.5 py-0.5 text-[10px] font-semibold text-white bg-red-600 rounded shrink-0"
                >
                  Stop
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-600">
              <span>{speechLang === 'ur-PK' ? 'Mic: اردو' : 'Mic: English'}</span>
              <div className="inline-flex rounded border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  disabled={isListening}
                  onClick={() => setSpeechLang('ur-PK')}
                  className={`px-2 py-0.5 font-urdu transition-colors disabled:opacity-60 ${
                    speechLang === 'ur-PK'
                      ? 'bg-[#14532D] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  اردو
                </button>
                <button
                  type="button"
                  disabled={isListening}
                  onClick={() => setSpeechLang('en-US')}
                  className={`px-2 py-0.5 font-medium transition-colors disabled:opacity-60 ${
                    speechLang === 'en-US'
                      ? 'bg-[#14532D] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>

            <div className="flex items-end gap-1.5">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleImagePick}
                className="hidden"
                id="floating-study-chat-image"
              />
              <label
                htmlFor="floating-study-chat-image"
                className="cursor-pointer inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-[#14532D] shrink-0"
                title="Attach question photo"
                aria-label="Attach photo"
              >
                {stagedPreview ? (
                  <Camera className="w-4 h-4 text-[#14532D]" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
              </label>

              <button
                type="button"
                onClick={handleMicToggle}
                disabled={sending}
                className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors shrink-0 disabled:opacity-50 ${
                  isListening
                    ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-[#14532D]'
                }`}
                title={
                  isListening
                    ? 'Stop voice input'
                    : speechLang === 'ur-PK'
                    ? 'Speak in Urdu'
                    : 'Speak in English'
                }
                aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              >
                {isListening ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
              </button>

              <textarea
                rows={1}
                dir={composerIsUrdu ? 'rtl' : 'ltr'}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  isListening
                    ? speechLang === 'ur-PK'
                      ? 'بولیں...'
                      : 'Speak now...'
                    : 'Type, speak, or send photo...'
                }
                className={`flex-1 min-w-0 px-2.5 py-2 border border-slate-300 rounded-lg resize-none max-h-24 focus:outline-none focus:border-[#14532D] ${
                  composerIsUrdu ? 'font-urdu text-right text-[14px]' : 'text-xs'
                }`}
              />

              <button
                type="button"
                disabled={sending || (!inputText.trim() && !stagedBase64)}
                onClick={() => void sendMessage()}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#14532D] text-white hover:bg-[#166534] disabled:opacity-50 shrink-0"
                aria-label="Send message"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-style floating bottom-right button */}
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => {
            if (prev && isListening) stopListening();
            return !prev;
          });
        }}
        className="fixed bottom-5 right-5 z-50 w-14 h-14 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
        aria-label={open ? 'Close SparkAI' : 'Open SparkAI'}
        title="SparkAI — Study Tutor & Help"
      >
        {open ? <X className="w-6 h-6" /> : <MessageSquareText className="w-6 h-6" />}
        {!open && (
          <span className="absolute -top-1 -right-1 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
            <span className="relative inline-flex rounded-full h-4 w-4 bg-[#14532D] border-2 border-white" />
          </span>
        )}
      </button>
    </>
  );
}
