import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Crown,
  Download,
  FileText,
  FolderOpen,
  Loader2,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-react';
import { ChapterNotesModal } from '../components/ChapterNotesModal.tsx';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  listClasses,
  listQuestionTypes,
  listSharedNotes,
  listSharedQuestionsForChapter,
  listSubjects,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import { PLANS } from '../lib/plans.ts';
import { mergeQuestionTypes } from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  CustomQuestionType,
  Question,
  SharedNote,
  Subject,
} from '../types/index.ts';

function hasUrduChars(text?: string): boolean {
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

export function NotesPage() {
  const { isAdmin, plan, user } = useAuth();
  const canDownloadNotes = isAdmin || PLANS[plan].canDownloadNotes;

  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [questionTypes, setQuestionTypes] = useState<CustomQuestionType[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [sharedNotes, setSharedNotes] = useState<SharedNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);

  const [openingChapterId, setOpeningChapterId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<SharedNote | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    let alive = true;
    const loadCatalog = async () => {
      setLoadingCatalog(true);
      try {
        const [clsList, subjList, typeList] = await Promise.all([
          listClasses(false),
          listSubjects(undefined, false),
          listQuestionTypes(false),
        ]);
        if (!alive) return;
        setClasses(clsList);
        setSubjects(subjList);
        setQuestionTypes(mergeQuestionTypes(typeList));
        if (clsList.length > 0) {
          setSelectedClassId((prev) => prev || clsList[0].id);
        }
      } catch (err) {
        if (alive) {
          setNotice({ tone: 'error', text: parseUserFacingError(err) });
        }
      } finally {
        if (alive) setLoadingCatalog(false);
      }
    };
    void loadCatalog();
    return () => {
      alive = false;
    };
  }, []);

  const classSubjects = useMemo(
    () => subjects.filter((s) => s.classId === selectedClassId),
    [subjects, selectedClassId]
  );

  useEffect(() => {
    if (!selectedClassId) {
      setSelectedSubjectId('');
      return;
    }
    const valid = classSubjects.some((s) => s.id === selectedSubjectId);
    if (!valid) {
      setSelectedSubjectId(classSubjects[0]?.id || '');
    }
  }, [selectedClassId, classSubjects, selectedSubjectId]);

  const fetchSharedNotes = useCallback(async () => {
    if (!selectedClassId || !selectedSubjectId) {
      setSharedNotes([]);
      return;
    }
    setLoadingNotes(true);
    try {
      const list = await listSharedNotes({
        classId: selectedClassId,
        subjectId: selectedSubjectId,
        includeInactive: false,
      });
      setSharedNotes(list);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
      setSharedNotes([]);
    } finally {
      setLoadingNotes(false);
    }
  }, [selectedClassId, selectedSubjectId]);

  useEffect(() => {
    void fetchSharedNotes();
  }, [fetchSharedNotes]);

  const selectedClassObj = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const selectedSubjectObj = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sharedNotes;
    return sharedNotes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.titleUr || '').toLowerCase().includes(q) ||
        `chapter ${n.chapterNumber}`.includes(q) ||
        `ch ${n.chapterNumber}`.includes(q)
    );
  }, [sharedNotes, searchTerm]);

  const handleOpenNote = async (note: SharedNote) => {
    setOpeningChapterId(note.chapterId);
    setNotice(null);
    try {
      const qs = await listSharedQuestionsForChapter(note.chapterId);
      if (qs.length === 0) {
        setNotice({
          tone: 'error',
          text: 'No shared questions found in this chapter right now.',
        });
        return;
      }
      setActiveQuestions(qs);
      setActiveNote(note);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setOpeningChapterId(null);
    }
  };

  const activeChapterObj: Chapter | null = activeNote
    ? {
        id: activeNote.chapterId,
        classId: activeNote.classId,
        subjectId: activeNote.subjectId,
        chapterNumber: activeNote.chapterNumber,
        title: activeNote.title,
        titleUr: activeNote.titleUr,
        isActive: true,
        createdBy: activeNote.sharedBy || user?.uid || 'admin',
      }
    : null;

  return (
    <Layout
      title="ParchaPro Notes"
      subtitle="Select your Class and Subject to browse chapter-wise solved MCQs, Short, and Long notes"
      actions={
        <button
          type="button"
          disabled={!selectedSubjectId || loadingNotes}
          onClick={() => void fetchSharedNotes()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingNotes ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      }
    >
      <div className="max-w-5xl space-y-5">
        {notice && (
          <div
            className={`px-4 py-3 text-xs font-medium rounded-md border ${
              notice.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-[#14532D]'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Access Banner */}
        <div
          className={`rounded-lg border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
            canDownloadNotes
              ? 'bg-emerald-50/70 border-emerald-200 text-[#14532D]'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs">
            {canDownloadNotes ? (
              <Download className="w-4 h-4 shrink-0 mt-0.5 text-[#14532D]" />
            ) : (
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            )}
            <div>
              <p className="font-semibold">
                {canDownloadNotes
                  ? 'Full Notes Access Enabled'
                  : 'Free Plan: Read Notes Online Only'}
              </p>
              <p className="opacity-90 mt-0.5">
                {canDownloadNotes
                  ? 'Open any chapter below to read online or download clean A4 ParchaPro Notes PDFs.'
                  : 'You can open and read all shared chapter notes here for free. Upgrade to Basic (Rs 300/mo) or Premium (Rs 1,500/mo) to download A4 PDF notes.'}
              </p>
            </div>
          </div>
          {!canDownloadNotes && (
            <Link
              to="/plans"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Upgrade to Download</span>
            </Link>
          )}
        </div>

        {/* Selector Panel */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                1. Select Class
              </label>
              <select
                value={selectedClassId}
                disabled={loadingCatalog}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSearchTerm('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-100 focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Choose a Class...</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                2. Select Subject
              </label>
              <select
                value={selectedSubjectId}
                disabled={!selectedClassId || classSubjects.length === 0}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value);
                  setSearchTerm('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-[#14532D]"
              >
                {!selectedClassId ? (
                  <option value="">Select a Class first</option>
                ) : classSubjects.length === 0 ? (
                  <option value="">No subjects in this class</option>
                ) : (
                  <>
                    <option value="">Choose a Subject...</option>
                    {classSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                Search Chapters
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  disabled={!selectedSubjectId}
                  placeholder="Chapter name or number..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-100 focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>
          </div>

          {/* Chapters List */}
          {loadingCatalog ? (
            <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
              <span>Loading classes and subjects...</span>
            </div>
          ) : !selectedClassId || !selectedSubjectId ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-center text-slate-500 border border-dashed border-slate-200 rounded-lg">
              <FolderOpen className="w-8 h-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">
                {!selectedClassId
                  ? 'Select a Class from above to view Notes'
                  : classSubjects.length === 0
                  ? 'No subjects available for this class yet'
                  : 'Select a Subject to see shared chapters'}
              </p>
            </div>
          ) : loadingNotes ? (
            <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
              <span>Loading shared chapter notes...</span>
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-center text-slate-500 border border-dashed border-slate-200 rounded-lg px-4">
              <BookOpen className="w-8 h-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">
                {searchTerm.trim()
                  ? `No shared chapters match "${searchTerm.trim()}".`
                  : `No notes have been shared yet for ${selectedClassObj?.name || ''} ${selectedSubjectObj?.name || ''}.`}
              </p>
              <p className="text-xs text-slate-500 max-w-md">
                Once the administrator shares chapter notes from the Admin Panel, they will appear right here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                <span>
                  <strong className="text-slate-900">{filteredNotes.length}</strong> shared chapter
                  {filteredNotes.length === 1 ? '' : 's'} in{' '}
                  <strong className="text-slate-900">
                    {selectedClassObj?.name} / {selectedSubjectObj?.name}
                  </strong>
                </span>
                <span className="hidden sm:inline">ParchaPro Notes · Written by Abdullah Shahid</span>
              </div>

              {filteredNotes.map((note) => {
                const isBusy = openingChapterId === note.chapterId;
                return (
                  <button
                    key={note.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleOpenNote(note)}
                    className="w-full text-left px-4 py-3.5 bg-white border border-slate-200 rounded-lg hover:border-[#14532D]/50 hover:bg-emerald-50/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 disabled:opacity-70"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-md bg-emerald-50 border border-emerald-200 text-[#14532D] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#14532D] bg-emerald-100/80 rounded shrink-0 tabular-nums">
                            Ch {note.chapterNumber}
                          </span>
                          <span
                            dir={hasUrduChars(note.title) ? 'rtl' : 'ltr'}
                            className={`text-sm font-semibold text-slate-900 ${
                              hasUrduChars(note.title) ? 'font-urdu text-base' : ''
                            }`}
                          >
                            {note.title}
                          </span>
                          {note.titleUr && note.titleUr !== note.title && (
                            <span
                              dir="rtl"
                              className="font-urdu text-base text-slate-700 leading-relaxed"
                            >
                              {note.titleUr}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {note.questionCount} Q&amp;A items · MCQs with tick marks &amp; solved answers
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pl-12 sm:pl-0 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                          canDownloadNotes
                            ? 'bg-[#14532D] text-white'
                            : 'bg-white text-[#14532D] border border-emerald-300'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : canDownloadNotes ? (
                          <Download className="w-3.5 h-3.5" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isBusy
                            ? 'Opening...'
                            : canDownloadNotes
                            ? 'Open / PDF'
                            : 'Read Notes'}
                        </span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* User-mode A4 Notes Modal: always uses ParchaPro Notes branding & footer */}
      <ChapterNotesModal
        open={Boolean(activeNote)}
        onClose={() => {
          setActiveNote(null);
          setActiveQuestions([]);
        }}
        selectedClass={selectedClassObj}
        selectedSubject={selectedSubjectObj}
        chapter={activeChapterObj}
        questions={activeQuestions}
        questionTypes={questionTypes}
        canDownload={canDownloadNotes}
        onNotice={setNotice}
      />
    </Layout>
  );
}
