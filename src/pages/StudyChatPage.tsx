import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  KeyRound,
  Loader2,
  MessageSquareText,
  Mic,
  Plus,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  appendChatMessage,
  clearSharedAiKey,
  createChatSession,
  createModerationAlert,
  deleteChatSession,
  listChatMessages,
  listChatSessions,
  saveSharedAiKey,
} from '../lib/dataService.ts';
import {
  clearGeminiApiKey,
  GEMINI_SCANNER_MODEL,
  getStoredGeminiApiKey,
  MissingBrowserKeyError,
  resolveGeminiApiKeyAsync,
  type GeminiKeySource,
} from '../lib/geminiScanner.ts';
import { compressOcrPhoto } from '../lib/imageUtils.ts';
import { detectInappropriateLanguage } from '../lib/moderation.ts';
import {
  isUrduScript,
  sendStudyChatMessage,
  type StudyChatTurn,
} from '../lib/studyChatbot.ts';
import { useSpeechToText, type SpeechLangCode } from '../lib/useSpeechToText.ts';
import type { ChatSession } from '../types/index.ts';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreviewUrl?: string;
  hasImage?: boolean;
  createdAt: number;
}

const STARTER_PROMPTS: Array<{ label: string; rtl: boolean }> = [
  { label: "Explain Newton's 3 laws with simple examples", rtl: false },
  { label: 'How do I pay via JazzCash & activate a plan?', rtl: false },
  { label: 'فعل ماضی اور فعل مضارع میں فرق آسان مثالوں سے سمجھائیں', rtl: true },
  { label: 'پرچہ پرو کے پلانز اور فیس کیا ہے؟', rtl: true },
];

function formatRelativeTime(value?: { toMillis?: () => number }): string {
  if (!value || typeof value.toMillis !== 'function') return 'Just now';
  try {
    const ms = value.toMillis();
    const diffMin = Math.floor((Date.now() - ms) / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

function renderInlineFormatted(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={keyIdx++} className="font-semibold text-slate-950">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={keyIdx++}
          className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function FormattedReply({ text, rtl }: { text: string; rtl: boolean }) {
  const lines = text.split('\n');
  return (
    <div
      dir={rtl ? 'rtl' : 'ltr'}
      className={`space-y-1.5 leading-relaxed ${
        rtl ? 'font-urdu text-right text-[15px] leading-[2]' : 'text-sm text-slate-800'
      }`}
    >
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1.5" />;
        }
        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} className="font-bold text-slate-950 pt-1">
              {renderInlineFormatted(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="font-bold text-slate-950 text-[1.05em] pt-1">
              {renderInlineFormatted(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h3 key={idx} className="font-bold text-slate-950 text-[1.08em] pt-1">
              {renderInlineFormatted(line.slice(2))}
            </h3>
          );
        }
        const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span className="text-[#14532D] font-bold shrink-0 mt-0.5">•</span>
              <span className="flex-1 min-w-0">{renderInlineFormatted(bulletMatch[1])}</span>
            </div>
          );
        }
        const numMatch = /^(\d+[.)])\s+(.*)$/.exec(line);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span className="font-semibold text-[#14532D] shrink-0 tabular-nums">
                {numMatch[1]}
              </span>
              <span className="flex-1 min-w-0">{renderInlineFormatted(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatted(line)}</p>;
      })}
    </div>
  );
}

export function StudyChatPage() {
  const { user, profile, isAdmin } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [inputText, setInputText] = useState('');

  const [stagedImageBase64, setStagedImageBase64] = useState('');
  const [stagedImageMime, setStagedImageMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>(
    'image/jpeg'
  );
  const [stagedImagePreview, setStagedImagePreview] = useState('');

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

  const [keySource, setKeySource] = useState<GeminiKeySource>('none');
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKeyValue, setShowKeyValue] = useState(false);
  const [keyNotice, setKeyNotice] = useState('');

  const syncKeyState = useCallback(async (forceRefresh = false) => {
    const resolved = await resolveGeminiApiKeyAsync({ forceRefresh });
    setKeySource(resolved.source);
    setHasSavedKey(resolved.source === 'shared' || Boolean(getStoredGeminiApiKey()));
    return resolved;
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void syncKeyState();
    }
  }, [isAdmin, syncKeyState]);

  const refreshSessions = useCallback(async () => {
    if (!user?.uid) return;
    setLoadingSessions(true);
    try {
      const list = await listChatSessions(user.uid);
      setSessions(list);
    } catch {
      // Keep UI usable even if rules are not yet deployed
    } finally {
      setLoadingSessions(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleOpenSession = async (session: ChatSession) => {
    if (isListening) stopListening();
    setError('');
    setActiveSessionId(session.id);
    if (session.languageMode === 'ur') setSpeechLang('ur-PK');
    if (session.languageMode === 'en') setSpeechLang('en-US');
    setHistoryOpen(false);
    setLoadingMessages(true);
    try {
      const recs = await listChatMessages(session.id);
      setMessages(
        recs.map((r) => ({
          id: r.id,
          role: r.role,
          text: r.text,
          hasImage: r.hasImage,
          createdAt:
            r.createdAt && typeof r.createdAt.toMillis === 'function'
              ? r.createdAt.toMillis()
              : Date.now(),
        }))
      );
    } catch {
      setError('Could not load messages for this chat. Please try again.');
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleDeleteSession = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    setDeletingSessionId(sessionId);
    try {
      await deleteChatSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch {
      setError('Could not delete this saved chat right now.');
    } finally {
      setDeletingSessionId(null);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const processed = await compressOcrPhoto(file);
      setStagedImageBase64(processed.base64);
      setStagedImageMime(processed.mimeType);
      setStagedImagePreview(processed.previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clearStagedImage = () => {
    setStagedImageBase64('');
    setStagedImagePreview('');
  };

  const handleSaveApiKey = async () => {
    if (!user?.uid) return;
    setError('');
    setKeyNotice('');
    setSavingKey(true);
    try {
      await saveSharedAiKey(user.uid, apiKeyDraft, GEMINI_SCANNER_MODEL);
      setApiKeyDraft('');
      setShowKeyEditor(false);
      setShowKeyValue(false);
      await syncKeyState(true);
      setKeyNotice(
        `Shared Gemini API key saved for ALL signed-in users (${GEMINI_SCANNER_MODEL}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save shared API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearApiKey = async () => {
    setError('');
    setKeyNotice('');
    setSavingKey(true);
    try {
      if (keySource === 'shared') {
        await clearSharedAiKey();
      }
      clearGeminiApiKey();
      setApiKeyDraft('');
      setKeyNotice('Saved API key cleared.');
      await syncKeyState(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const sendMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? inputText).trim();
    const hasImg = Boolean(stagedImageBase64 && !overrideText);

    if ((!trimmed && !hasImg) || sending) return;

    if (isListening) stopListening();

    const displayPrompt =
      trimmed || 'Please explain and solve the question in this image.';

    const userMsg: ChatMessageItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: displayPrompt,
      imagePreviewUrl: hasImg ? stagedImagePreview : undefined,
      hasImage: hasImg,
      createdAt: Date.now(),
    };

    const nextHistory: StudyChatTurn[] = [...messages, userMsg].map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const sendBase64 = hasImg ? stagedImageBase64 : undefined;
    const sendMime = hasImg ? stagedImageMime : undefined;
    const baseCount = messages.length;

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideText) {
      setInputText('');
      clearStagedImage();
    }
    setError('');
    setKeyNotice('');
    setSending(true);

    // Check for inappropriate/abusive words for ALL users (including admins!)
    if (user?.uid) {
      const modCheck = detectInappropriateLanguage(displayPrompt);
      if (modCheck.flagged) {
        void createModerationAlert({
          senderUid: user.uid,
          senderEmail: user.email || '',
          senderName:
            profile?.displayName ||
            user.displayName ||
            (user.email ? user.email.split('@')[0] : 'User'),
          senderRole: isAdmin ? 'admin' : 'user',
          source: 'study_chat',
          messageText: displayPrompt,
          matchedTerms: modCheck.matchedTerms,
          severity: modCheck.severity,
        });
      }
    }

    // Run Firestore session creation & user-message save in parallel so the AI request starts immediately
    const persistUserTurnPromise: Promise<string | null> = (async () => {
      if (!user?.uid) return null;
      let sid = activeSessionId;
      try {
        if (!sid) {
          sid = await createChatSession(user.uid, {
            title: displayPrompt.replace(/\s+/g, ' ').slice(0, 60) || 'New Chat',
            languageMode: 'auto',
            classLevel: '',
            firstPreview: displayPrompt,
          });
          setActiveSessionId(sid);
        }
        await appendChatMessage(user.uid, sid, {
          role: 'user',
          text: displayPrompt,
          hasImage: hasImg,
          nextMessageCount: baseCount + 1,
          languageMode: 'auto',
          classLevel: '',
        });
        void refreshSessions();
        return sid;
      } catch {
        return sid;
      }
    })();

    const assistantMsgId = `a-${Date.now()}`;
    let streamMessageAdded = false;

    try {
      const reply = await sendStudyChatMessage({
        messages: nextHistory,
        imageBase64: sendBase64,
        mimeType: sendMime,
        languageMode: 'auto',
        classLevel: '',
        onChunk: (accumulatedText) => {
          if (!accumulatedText) return;
          if (!streamMessageAdded) {
            streamMessageAdded = true;
            setMessages((prev) => [
              ...prev,
              {
                id: assistantMsgId,
                role: 'assistant',
                text: accumulatedText,
                createdAt: Date.now(),
              },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, text: accumulatedText } : m))
            );
          }
        },
      });

      if (!streamMessageAdded) {
        setMessages((prev) => [
          ...prev,
          {
            id: assistantMsgId,
            role: 'assistant',
            text: reply,
            createdAt: Date.now(),
          },
        ]);
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: reply } : m))
        );
      }

      if (user?.uid) {
        void persistUserTurnPromise.then(async (sid) => {
          if (!sid) return;
          try {
            await appendChatMessage(user.uid, sid, {
              role: 'assistant',
              text: reply,
              hasImage: false,
              nextMessageCount: baseCount + 2,
              languageMode: 'auto',
              classLevel: '',
            });
            void refreshSessions();
          } catch {
            // ignore
          }
        });
      }
    } catch (err) {
      if (err instanceof MissingBrowserKeyError) {
        if (isAdmin) {
          setShowKeyEditor(true);
          setError(err.message);
        } else {
          setError('SparkAI is temporarily unavailable right now. Please try again later.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Could not get an answer right now.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetChat = () => {
    if (isListening) stopListening();
    setActiveSessionId(null);
    setMessages([]);
    setError('');
    setInputText('');
    clearStagedImage();
    setHistoryOpen(false);
  };

  const handleMicToggle = () => {
    setError('');
    toggleListening(inputText);
  };

  const composerIsUrdu =
    (isListening && speechLang === 'ur-PK') ||
    isUrduScript(inputText);

  const renderSessionList = () => (
    <div className="flex flex-col h-full">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-semibold text-slate-900">Saved Chats</span>
        <button
          type="button"
          onClick={handleResetChat}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
        >
          <Plus className="w-3 h-3" />
          <span>New</span>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loadingSessions ? (
          <div className="py-6 flex items-center justify-center text-xs text-slate-500 gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Loading...</span>
          </div>
        ) : sessions.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-slate-500">
            No saved chats yet. Your conversations will automatically appear here.
          </p>
        ) : (
          sessions.map((s) => {
            const active = s.id === activeSessionId;
            const rtlTitle = isUrduScript(s.title);
            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => void handleOpenSession(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleOpenSession(s);
                  }
                }}
                className={`group flex items-start justify-between gap-1.5 p-2 rounded-md border cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-50 border-[#14532D]/40 text-slate-950'
                    : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200 text-slate-700'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p
                    dir={rtlTitle ? 'rtl' : 'ltr'}
                    className={`truncate font-medium ${
                      rtlTitle ? 'font-urdu text-[13px] text-right' : 'text-xs'
                    }`}
                  >
                    {s.title}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {s.messageCount || 0} msgs · {formatRelativeTime(s.updatedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => void handleDeleteSession(e, s.id)}
                  disabled={deletingSessionId === s.id}
                  className="p-1 text-slate-400 hover:text-red-700 rounded opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0"
                  title="Delete chat"
                  aria-label="Delete saved chat"
                >
                  {deletingSessionId === s.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <Layout
      title="SparkAI"
      subtitle="Ask anything in English or اردو — type, speak with mic, attach photos, and revisit saved chats"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5" />
            <span>Chats ({sessions.length})</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setShowKeyEditor((prev) => !prev);
                setKeyNotice('');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              title="Manage browser API key for static hosting"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Change / Clear API Key</span>
              <span className="sm:hidden">API Key</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleResetChat}
            disabled={messages.length === 0 && !stagedImagePreview && !inputText && !activeSessionId}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>
      }
    >
      <div className="max-w-6xl mx-auto flex gap-4 h-[calc(100vh-11.5rem)] min-h-[520px] relative">
        {/* Desktop Saved Chats sidebar */}
        <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-white border border-slate-200 rounded-lg overflow-hidden">
          {renderSessionList()}
        </aside>

        {/* Mobile Saved Chats drawer */}
        {historyOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setHistoryOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full shadow-xl border-r border-slate-200 flex flex-col">
              <div className="flex justify-end p-2 border-b border-slate-100">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="p-1 text-slate-500 hover:text-slate-900"
                  aria-label="Close saved chats"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderSessionList()}</div>
            </div>
          </div>
        )}

        {/* Main chat panel */}
        <div className="flex-1 min-w-0 flex flex-col bg-white border border-slate-200 rounded-lg overflow-hidden">

          {/* Optional browser API key editor (Admin only) */}
          {isAdmin && showKeyEditor && (
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                <span>
                  {keySource === 'shared'
                    ? `Using shared Admin key for ALL signed-in users (${GEMINI_SCANNER_MODEL})`
                    : keySource === 'localStorage'
                    ? `Using saved browser key (${GEMINI_SCANNER_MODEL})`
                    : keySource === 'env'
                    ? `Using VITE_GEMINI_API_KEY (${GEMINI_SCANNER_MODEL})`
                    : `Save one shared Gemini API key for ALL signed-in users (SparkAI + Scanner)`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowKeyEditor(false)}
                  className="text-slate-500 hover:text-slate-800"
                  aria-label="Close key settings"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type={showKeyValue ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="Paste Gemini API key (AIza...)"
                    className="w-full pr-9 pl-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyValue((p) => !p)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                    aria-label={showKeyValue ? 'Hide key' : 'Show key'}
                  >
                    {showKeyValue ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveApiKey()}
                  disabled={!apiKeyDraft.trim() || savingKey}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50"
                >
                  {savingKey && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Save Key</span>
                </button>
                {hasSavedKey && (
                  <button
                    type="button"
                    disabled={savingKey}
                    onClick={() => void handleClearApiKey()}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50"
                  >
                    {keySource === 'shared' ? 'Clear Shared Key' : 'Clear Saved Key'}
                  </button>
                )}
              </div>
            </div>
          )}

          {isAdmin && keyNotice && (
            <div className="px-4 py-2 text-xs text-emerald-900 bg-emerald-50 border-b border-emerald-200 shrink-0">
              {keyNotice}
            </div>
          )}

          {error && (
            <div className="px-4 py-2.5 text-xs text-red-800 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 shrink-0">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="text-red-700 hover:text-red-950 shrink-0"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Message thread */}
          <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4">
            {loadingMessages ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
                <span>Loading saved chat...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8 space-y-5">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#14532D]">
                  <MessageSquareText className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-slate-900">
                    Hi, I&apos;m SparkAI
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Ask anything in English or اردو — type, speak using the mic button, or upload a photo. All your chats are saved automatically.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-1">
                  {STARTER_PROMPTS.map((item) => {
                    const rtl = item.rtl;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        dir={rtl ? 'rtl' : 'ltr'}
                        onClick={() => void sendMessage(item.label)}
                        className={`p-3 text-xs border border-slate-200 rounded-lg bg-slate-50/70 hover:bg-emerald-50/70 hover:border-[#14532D]/40 transition-colors ${
                          rtl ? 'font-urdu text-right text-[13px] leading-[1.8]' : 'text-left text-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const rtl = isUrduScript(msg.text);
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-lg px-4 py-3 border ${
                        isUser
                          ? 'bg-[#14532D] text-white border-[#14532D]'
                          : 'bg-slate-50 text-slate-900 border-slate-200'
                      }`}
                    >
                      {msg.imagePreviewUrl ? (
                        <img
                          src={msg.imagePreviewUrl}
                          alt="Uploaded study question"
                          className="max-h-56 rounded border border-white/25 bg-white object-contain mb-2.5"
                        />
                      ) : msg.hasImage ? (
                        <p className="text-[11px] opacity-80 mb-1 italic">[Photo attached in previous session]</p>
                      ) : null}
                      {isUser ? (
                        <p
                          dir={rtl ? 'rtl' : 'ltr'}
                          className={`whitespace-pre-wrap break-words ${
                            rtl ? 'font-urdu text-right text-[15px] leading-[2]' : 'text-sm leading-relaxed'
                          }`}
                        >
                          {msg.text}
                        </p>
                      ) : (
                        <>
                          <FormattedReply text={msg.text} rtl={rtl} />
                          <div className="mt-2 pt-1.5 border-t border-slate-200/80 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.text)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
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
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14532D]" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="p-3 sm:p-4 border-t border-slate-200 bg-white space-y-2.5 shrink-0">
            {stagedImagePreview && (
              <div className="flex items-center gap-3 p-2 rounded-md border border-slate-200 bg-slate-50 w-fit max-w-full">
                <img
                  src={stagedImagePreview}
                  alt="Attached preview"
                  className="w-12 h-12 rounded object-cover border border-slate-200 bg-white shrink-0"
                />
                <span className="text-xs text-slate-700 truncate">Image attached</span>
                <button
                  type="button"
                  onClick={clearStagedImage}
                  className="p-1 text-slate-500 hover:text-red-700 rounded"
                  aria-label="Remove attached image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {isListening && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                  </span>
                  <span className={speechLang === 'ur-PK' ? 'font-urdu text-[13px]' : 'font-medium'}>
                    {speechLang === 'ur-PK'
                      ? 'سن رہا ہوں (اردو)... بولیں، لفظ خود لکھے جائیں گے'
                      : 'Listening (English)... speak now'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopListening}
                  className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                >
                  Stop
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <span className="truncate">
                {speechLang === 'ur-PK' ? 'Voice input: اردو (ur-PK)' : 'Voice input: English (en-US)'}
              </span>
              <div className="inline-flex rounded border border-slate-300 bg-white overflow-hidden shrink-0">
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

            <div className="flex items-end gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleImagePick}
                className="hidden"
                id="study-chat-image-input"
              />
              <label
                htmlFor="study-chat-image-input"
                className="cursor-pointer inline-flex items-center justify-center w-10 h-10 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#14532D] transition-colors shrink-0"
                title="Attach or take a photo of a question"
                aria-label="Attach photo"
              >
                {stagedImagePreview ? (
                  <Camera className="w-4 h-4 text-[#14532D]" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
              </label>

              <button
                type="button"
                onClick={handleMicToggle}
                disabled={sending}
                className={`inline-flex items-center justify-center w-10 h-10 rounded-md border transition-colors shrink-0 disabled:opacity-50 ${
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
                rows={2}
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
                      ? 'بولیں... یہاں اردو میں لکھا جائے گا'
                      : 'Speak now... words will appear here'
                    : 'Ask anything in any language — type, use mic, or attach a photo...'
                }
                className={`flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D] ${
                  composerIsUrdu ? 'font-urdu text-right text-[15px] leading-[1.8]' : 'text-sm'
                }`}
              />

              <button
                type="button"
                disabled={sending || (!inputText.trim() && !stagedImageBase64)}
                onClick={() => void sendMessage()}
                className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-50 shrink-0 whitespace-nowrap"
                aria-label="Send question"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
