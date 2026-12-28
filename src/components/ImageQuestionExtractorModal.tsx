import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Eye, EyeOff, KeyRound, Loader2, Trash2, Upload, X } from 'lucide-react';
import { compressOcrPhoto } from '../lib/imageUtils.ts';
import {
  clearSharedAiKey,
  saveSharedAiKey,
  type QuestionInput,
} from '../lib/dataService.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  clearGeminiApiKey,
  extractQuestionsFromImage,
  GEMINI_SCANNER_MODEL,
  getStoredGeminiApiKey,
  MissingBrowserKeyError,
  resolveGeminiApiKeyAsync,
  type GeminiKeySource,
} from '../lib/geminiScanner.ts';
import {
  DEFAULT_QUESTION_TYPES,
  filterTypesForSubject,
  isUrduType,
  isWordsMeaningType,
} from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  CustomQuestionType,
  DifficultyLevel,
  LanguageMode,
  QuestionType,
  QuestionVisibility,
  Subject,
} from '../types/index.ts';

interface ExtractedDraft {
  uid: string;
  selected: boolean;
  type: QuestionType;
  language: LanguageMode;
  questionText: string;
  questionTextUr: string;
  options: string[];
  correctOptionIndex: number;
  answerText: string;
  marks: number;
  difficulty: DifficultyLevel;
}

interface ImageQuestionExtractorModalProps {
  open: boolean;
  onClose: () => void;
  onCommit: (items: QuestionInput[]) => Promise<void>;
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  questionTypes?: CustomQuestionType[];
  defaultClassId?: string;
  defaultSubjectId?: string;
  defaultChapterId?: string;
  defaultVisibility: QuestionVisibility;
  allowVisibilityToggle?: boolean;
  commitLabel: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function ImageQuestionExtractorModal({
  open,
  onClose,
  onCommit,
  classes,
  subjects,
  chapters,
  questionTypes,
  defaultClassId = '',
  defaultSubjectId = '',
  defaultChapterId = '',
  defaultVisibility,
  allowVisibilityToggle = false,
  commitLabel,
}: ImageQuestionExtractorModalProps) {
  const { user, isAdmin } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const [classId, setClassId] = useState(defaultClassId);
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [chapterId, setChapterId] = useState(defaultChapterId);
  const [visibility, setVisibility] = useState<QuestionVisibility>(defaultVisibility);
  const [typeHint, setTypeHint] = useState('auto');
  const [languageHint, setLanguageHint] = useState('auto');

  const [previewUrl, setPreviewUrl] = useState('');
  const [imageBase64, setImageBase64] = useState('');
  const [mimeType, setMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');

  const [extracting, setExtracting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<ExtractedDraft[]>([]);

  const [keySource, setKeySource] = useState<GeminiKeySource>('none');
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKeyValue, setShowKeyValue] = useState(false);
  const [keyNotice, setKeyNotice] = useState('');

  const syncKeyState = async (forceRefresh = false) => {
    const resolved = await resolveGeminiApiKeyAsync({ forceRefresh });
    setKeySource(resolved.source);
    setHasSavedKey(resolved.source === 'shared' || Boolean(getStoredGeminiApiKey()));
    return resolved;
  };

  const resolvedTypes = useMemo(
    () => (questionTypes && questionTypes.length > 0 ? questionTypes : DEFAULT_QUESTION_TYPES),
    [questionTypes]
  );

  const selectedSubjectObj = useMemo(
    () => subjects.find((s) => s.id === subjectId) || null,
    [subjects, subjectId]
  );

  const subjectScopedTypes = useMemo(
    () =>
      filterTypesForSubject(
        resolvedTypes,
        selectedSubjectObj,
        drafts.map((d) => d.type)
      ),
    [resolvedTypes, selectedSubjectObj, drafts]
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setKeyNotice('');
    setDrafts([]);
    setPreviewUrl('');
    setImageBase64('');
    if (isAdmin) {
      void syncKeyState();
    }
    setShowKeyEditor(false);
    setApiKeyDraft('');
    setShowKeyValue(false);
    const cId = defaultClassId || classes[0]?.id || '';
    const sMatch =
      subjects.find((s) => s.id === defaultSubjectId && s.classId === cId) ||
      subjects.find((s) => s.classId === cId);
    const sId = sMatch?.id || '';
    const chMatch =
      chapters.find((c) => c.id === defaultChapterId && c.subjectId === sId) ||
      chapters.find((c) => c.subjectId === sId);
    setClassId(cId);
    setSubjectId(sId);
    setChapterId(chMatch?.id || '');
    setVisibility(defaultVisibility);
  }, [
    open,
    defaultClassId,
    defaultSubjectId,
    defaultChapterId,
    defaultVisibility,
    classes,
    subjects,
    chapters,
  ]);

  if (!open) return null;

  const filteredSubjects = subjects.filter((s) => s.classId === classId);
  const filteredChapters = chapters.filter((c) => c.subjectId === subjectId);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setDrafts([]);
    try {
      const processed = await compressOcrPhoto(file);
      setImageBase64(processed.base64);
      setMimeType(processed.mimeType);
      setPreviewUrl(processed.previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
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
      setError(err instanceof Error ? err.message : 'Could not save shared Gemini API key.');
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
      const resolved = await syncKeyState(true);
      if (resolved.source === 'none') {
        setShowKeyEditor(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleExtract = async () => {
    if (!imageBase64) {
      setError('Please upload a question photo first.');
      return;
    }

    setError('');
    setKeyNotice('');
    setExtracting(true);
    try {
      const selectedClassName = classes.find((c) => c.id === classId)?.name || '';
      const selectedSubjectName = subjects.find((s) => s.id === subjectId)?.name || '';
      const selectedChapterObj = chapters.find((ch) => ch.id === chapterId);
      const selectedChapterLabel = selectedChapterObj
        ? `Ch ${selectedChapterObj.chapterNumber}: ${selectedChapterObj.title}`
        : '';

      const availableTypesPayload = subjectScopedTypes.map((t) => ({
        key: t.key,
        label: t.label,
        defaultMarks: t.defaultMarks,
      }));

      const list = await extractQuestionsFromImage({
        imageBase64,
        mimeType,
        className: selectedClassName,
        subjectName: selectedSubjectName,
        chapterName: selectedChapterLabel,
        typeHint,
        languageHint,
        availableTypes: availableTypesPayload,
      });

      if (list.length === 0) {
        setError('No readable questions were detected. Try a clearer, brighter photo.');
        setDrafts([]);
        return;
      }
      setDrafts(
        list.map((q, idx) => {
          const opts = [...(q.options || ['', '', '', ''])];
          while (opts.length < 4) opts.push('');
          return {
            uid: `${Date.now()}-${idx}`,
            selected: true,
            type: q.type,
            language: q.language,
            questionText: q.questionText || '',
            questionTextUr: q.questionTextUr || '',
            options: opts.slice(0, 4),
            correctOptionIndex: q.correctOptionIndex ?? 0,
            answerText: q.answerText || '',
            marks: q.marks || 1,
            difficulty: q.difficulty || 'medium',
          };
        })
      );
    } catch (err) {
      if (err instanceof MissingBrowserKeyError) {
        if (isAdmin) {
          setShowKeyEditor(true);
          setError(err.message);
        } else {
          setError('Image scanner is temporarily unavailable right now. Please try again later.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Extraction failed. Please try again.');
      }
    } finally {
      setExtracting(false);
    }
  };

  const updateDraft = (uid: string, patch: Partial<ExtractedDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.uid === uid ? { ...d, ...patch } : d)));
  };

  const removeDraft = (uid: string) => {
    setDrafts((prev) => prev.filter((d) => d.uid !== uid));
  };

  const handleSaveSelected = async () => {
    if (!classId || !subjectId || !chapterId) {
      setError('Please select a target Class, Subject, and Chapter first.');
      return;
    }
    const chosen = drafts.filter((d) => d.selected);
    if (chosen.length === 0) {
      setError('Select at least one extracted question to save.');
      return;
    }
    for (const item of chosen) {
      if (item.type === 'mcq' && item.options.some((o) => !o.trim())) {
        setError('One or more selected MCQs have an empty option. Fill all 4 options or uncheck them.');
        return;
      }
    }

    setCommitting(true);
    setError('');
    try {
      const payload: QuestionInput[] = chosen.map((d) => ({
        classId,
        subjectId,
        chapterId,
        type: d.type,
        language: d.language,
        questionText: (d.language === 'ur' && !d.questionText.trim()
          ? d.questionTextUr
          : d.questionText
        ).trim(),
        questionTextUr: d.questionTextUr.trim(),
        options: d.type === 'mcq' ? d.options.map((o) => o.trim()) : [],
        correctOptionIndex: d.type === 'mcq' ? d.correctOptionIndex : undefined,
        answerText: d.answerText.trim(),
        marks: Math.max(0.5, Number(d.marks) || 1),
        difficulty: d.difficulty,
        visibility,
      }));
      await onCommit(payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save extracted questions.');
    } finally {
      setCommitting(false);
    }
  };

  const selectedCount = drafts.filter((d) => d.selected).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/50">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Extract Questions from Image
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a textbook, worksheet, or notes photo in English or Urdu to automatically detect questions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5 flex-1">
          {/* Direct Browser Gemini API Key Controls (Admin only) */}
          {isAdmin && (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-700 min-w-0">
                <KeyRound className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
                <span className="truncate">
                  {keySource === 'shared' && (
                    <>
                      Using <strong>shared Admin key (all users)</strong> ({GEMINI_SCANNER_MODEL})
                    </>
                  )}
                  {keySource === 'localStorage' && (
                    <>
                      Using <strong>saved browser key</strong> ({GEMINI_SCANNER_MODEL})
                    </>
                  )}
                  {keySource === 'env' && (
                    <>
                      Using <strong>VITE_GEMINI_API_KEY</strong> ({GEMINI_SCANNER_MODEL})
                    </>
                  )}
                  {keySource === 'none' && (
                    <span className="text-slate-600">
                      Ready ({GEMINI_SCANNER_MODEL}) — paste a shared key here or in Admin Panel → AI Settings
                    </span>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowKeyEditor((prev) => !prev);
                  setKeyNotice('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <KeyRound className="w-3 h-3" />
                <span>Change / Clear API Key</span>
              </button>
            </div>

            {keyNotice && (
              <p className="text-[11px] text-emerald-800 font-medium">{keyNotice}</p>
            )}

            {showKeyEditor && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <p className="text-[11px] text-slate-600">
                  Saved securely in Firestore (<code className="font-mono">appConfig/aiSettings</code>) so both <strong>SparkAI</strong> and <strong>Image Scanner</strong> work for ALL signed-in users across devices on live hosting.
                </p>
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
                      onClick={() => setShowKeyValue((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                      aria-label={showKeyValue ? 'Hide API key' : 'Show API key'}
                    >
                      {showKeyValue ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveApiKey()}
                    disabled={!apiKeyDraft.trim() || savingKey}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingKey && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Save for All Users</span>
                  </button>
                  {hasSavedKey && (
                    <button
                      type="button"
                      disabled={savingKey}
                      onClick={() => void handleClearApiKey()}
                      className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      {keySource === 'shared' ? 'Clear Shared Key' : 'Clear Saved Key'}
                    </button>
                  )}
                  {keySource !== 'none' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowKeyEditor(false);
                        setApiKeyDraft('');
                      }}
                      className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}

          {/* Target Class / Subject / Chapter */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Class *</label>
              <select
                value={classId}
                onChange={(e) => {
                  const nextC = e.target.value;
                  setClassId(nextC);
                  const nextS = subjects.find((s) => s.classId === nextC)?.id || '';
                  setSubjectId(nextS);
                  setChapterId(chapters.find((c) => c.subjectId === nextS)?.id || '');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Subject *
              </label>
              <select
                value={subjectId}
                onChange={(e) => {
                  const nextS = e.target.value;
                  setSubjectId(nextS);
                  setChapterId(chapters.find((c) => c.subjectId === nextS)?.id || '');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Subject</option>
                {filteredSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Chapter *
              </label>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Chapter</option>
                {filteredChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Ch {ch.chapterNumber}: {ch.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Photo Picker & Hints */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-6 space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                id="ocr-photo-input"
              />
              <label
                htmlFor="ocr-photo-input"
                className="cursor-pointer flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-lg p-5 bg-slate-50 hover:bg-slate-100/80 transition-colors text-center"
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Uploaded question page"
                    className="max-h-48 object-contain rounded border border-slate-200 bg-white"
                  />
                ) : (
                  <div className="space-y-1.5 py-4">
                    <div className="flex items-center justify-center gap-2 text-[#14532D]">
                      <Camera className="w-5 h-5" />
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-medium text-slate-800">
                      Upload or take a photo of questions
                    </p>
                    <p className="text-xs text-slate-500">JPG, PNG, or WebP · English &amp; Urdu supported</p>
                  </div>
                )}
              </label>
              {previewUrl && (
                <label
                  htmlFor="ocr-photo-input"
                  className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-medium text-[#14532D] hover:underline"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose a different photo</span>
                </label>
              )}
            </div>

            <div className="md:col-span-6 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Question Focus
                  </label>
                  <select
                    value={typeHint}
                    onChange={(e) => setTypeHint(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="auto">Auto-detect all</option>
                    {subjectScopedTypes.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
                  <select
                    value={languageHint}
                    onChange={(e) => setLanguageHint(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="en">English</option>
                    <option value="ur">Urdu (RTL)</option>
                    <option value="bilingual">Bilingual (EN + UR)</option>
                  </select>
                </div>
              </div>

              {allowVisibilityToggle && (
                <div className="flex items-center gap-4 text-xs pt-1">
                  <span className="font-medium text-slate-700">Save to:</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="extractVis"
                      checked={visibility === 'shared'}
                      onChange={() => setVisibility('shared')}
                      className="accent-[#14532D]"
                    />
                    <span>Shared Bank</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="extractVis"
                      checked={visibility === 'private'}
                      onChange={() => setVisibility('private')}
                      className="accent-[#14532D]"
                    />
                    <span>Private (Only Me)</span>
                  </label>
                </div>
              )}

              <button
                type="button"
                disabled={!imageBase64 || extracting}
                onClick={() => void handleExtract()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-50"
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Reading questions from image...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Extract Questions</span>
                  </>
                )}
              </button>
              <div className="rounded-md bg-emerald-50/70 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-950 space-y-1">
                <p className="font-semibold">How Scan works (Words/Meanings, Ayats &amp; Grammar):</p>
                <p>
                  • <strong>Words / Meanings (الفاظ معنی):</strong> Select <em>Words / Meanings</em> above (add it once in Admin → Types if needed). Scanner puts only the <strong>Word</strong> in Question and saves the <strong>Meaning</strong> in Answer Key automatically.
                </p>
                <p>
                  • <strong>Ayats / Khulasa / Story / Letter:</strong> Pick the matching type in <em>Question Focus</em>, upload a crisp photo, then review &amp; edit below before saving.
                </p>
              </div>
            </div>
          </div>

          {/* Review Extracted Questions */}
          {drafts.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Detected Questions ({selectedCount} of {drafts.length} selected)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const allChecked = drafts.every((d) => d.selected);
                    setDrafts((prev) => prev.map((d) => ({ ...d, selected: !allChecked })));
                  }}
                  className="text-xs font-medium text-[#14532D] hover:underline"
                >
                  {drafts.every((d) => d.selected) ? 'Deselect all' : 'Select all'}
                </button>
              </div>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                {drafts.map((d) => {
                  const isUrdu = d.language === 'ur' || isUrduType(resolvedTypes, d.type);
                  const isWordPair = isWordsMeaningType(d.type);
                  return (
                    <div key={d.uid} className={`p-4 space-y-3 ${d.selected ? 'bg-white' : 'bg-slate-50/70 opacity-75'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.selected}
                            onChange={(e) => updateDraft(d.uid, { selected: e.target.checked })}
                            className="accent-[#14532D] w-4 h-4"
                          />
                          <span>Include</span>
                        </label>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={d.type}
                            onChange={(e) =>
                              updateDraft(d.uid, { type: e.target.value as QuestionType })
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            {subjectScopedTypes.map((t) => (
                              <option key={t.key} value={t.key}>
                                {t.short}
                              </option>
                            ))}
                          </select>
                          <select
                            value={d.language}
                            onChange={(e) =>
                              updateDraft(d.uid, { language: e.target.value as LanguageMode })
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="en">EN</option>
                            <option value="ur">UR</option>
                            <option value="bilingual">EN+UR</option>
                          </select>
                          <input
                            type="number"
                            min={0.5}
                            max={100}
                            step={0.5}
                            value={d.marks}
                            onChange={(e) => updateDraft(d.uid, { marks: Number(e.target.value) })}
                            className="w-16 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums text-right"
                            aria-label="Marks"
                          />
                          <button
                            type="button"
                            onClick={() => removeDraft(d.uid)}
                            className="p-1 text-slate-400 hover:text-red-700"
                            aria-label="Remove extracted question"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {d.language !== 'ur' && (
                        <textarea
                          rows={2}
                          value={d.questionText}
                          onChange={(e) => updateDraft(d.uid, { questionText: e.target.value })}
                          placeholder="English question text"
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                        />
                      )}

                      {(d.language === 'ur' || d.language === 'bilingual' || Boolean(d.questionTextUr)) && (
                        <textarea
                          rows={2}
                          dir="rtl"
                          value={d.questionTextUr}
                          onChange={(e) => updateDraft(d.uid, { questionTextUr: e.target.value })}
                          placeholder="اردو سوال یہاں درج کریں"
                          className="w-full px-3 py-1.5 text-base font-urdu text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                        />
                      )}

                      {d.type === 'mcq' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {d.options.map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-center gap-1.5">
                              <input
                                type="radio"
                                name={`correct-${d.uid}`}
                                checked={d.correctOptionIndex === optIdx}
                                onChange={() => updateDraft(d.uid, { correctOptionIndex: optIdx })}
                                className="accent-[#14532D] shrink-0"
                                aria-label={`Option ${OPTION_LETTERS[optIdx]} correct`}
                              />
                              <span className="text-xs font-semibold text-slate-500 w-3.5">
                                {OPTION_LETTERS[optIdx]}
                              </span>
                              <input
                                type="text"
                                dir={isUrdu ? 'rtl' : 'ltr'}
                                value={opt}
                                onChange={(e) => {
                                  const next = [...d.options];
                                  next[optIdx] = e.target.value;
                                  updateDraft(d.uid, { options: next });
                                }}
                                placeholder={`Option ${OPTION_LETTERS[optIdx]}`}
                                className={`w-full px-2.5 py-1 text-xs border border-slate-300 rounded ${
                                  isUrdu ? 'font-urdu text-right text-sm' : ''
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            {isWordPair
                              ? 'Meaning / Translation (saved to Answer Key only)'
                              : 'Answer Key / Translation (optional)'}
                          </label>
                          <input
                            type="text"
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            value={d.answerText}
                            onChange={(e) => updateDraft(d.uid, { answerText: e.target.value })}
                            placeholder={
                              isWordPair
                                ? isUrdu
                                  ? 'لفظ کے معنی یہاں درج کریں...'
                                  : 'Meaning of word...'
                                : 'Answer / translation...'
                            }
                            className={`w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D] ${
                              isUrdu ? 'font-urdu text-right text-sm' : ''
                            }`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={committing || selectedCount === 0}
            onClick={() => void handleSaveSelected()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50"
          >
            {committing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {commitLabel} ({selectedCount})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
