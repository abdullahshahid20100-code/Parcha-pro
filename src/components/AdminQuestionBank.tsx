import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteChapterWithQuestions,
  deleteQuestion,
  listAllQuestionsForSubject,
  listSharedNotes,
  shareChapterNotes,
  unshareChapterNotes,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import { getQuestionTypeMeta } from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  CustomQuestionType,
  Question,
  QuestionType,
  Subject,
} from '../types/index.ts';
import { ChapterNotesModal } from './ChapterNotesModal.tsx';
import { BilingualText } from './UrduText.tsx';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const PRIORITY_TYPE_ORDER: Record<string, number> = {
  mcq: 1,
  short: 2,
  long: 3,
};

interface AdminQuestionBankProps {
  uid: string;
  isAdmin: boolean;
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  questionTypes: CustomQuestionType[];
  selectedClassId: string;
  selectedSubjectId: string;
  onSelectClass: (classId: string) => void;
  onSelectSubject: (subjectId: string) => void;
  onAddQuestion: (chapterId?: string) => void;
  onEditQuestion: (question: Question) => void;
  onOpenImageImport: (chapterId?: string) => void;
  onNotice: (notice: { tone: 'success' | 'error'; text: string }) => void;
  onCatalogMutated: () => Promise<void>;
  refreshKey: number;
}

interface ChapterGroup {
  key: string;
  chapter: Chapter | null;
  title: string;
  titleUr?: string;
  chapterNumber?: number;
  questions: Question[];
  totalBeforeSearch: number;
  isOrphan?: boolean;
}

function sortTypeKeys(keys: string[], allTypes: CustomQuestionType[]): string[] {
  return [...keys].sort((a, b) => {
    const prioA = PRIORITY_TYPE_ORDER[a] ?? 100;
    const prioB = PRIORITY_TYPE_ORDER[b] ?? 100;
    if (prioA !== prioB) return prioA - prioB;

    const metaA = getQuestionTypeMeta(allTypes, a);
    const metaB = getQuestionTypeMeta(allTypes, b);
    const orderDiff = (metaA.orderIndex ?? 100) - (metaB.orderIndex ?? 100);
    if (orderDiff !== 0) return orderDiff;
    return metaA.label.localeCompare(metaB.label);
  });
}

function hasUrduChars(text?: string): boolean {
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

export function AdminQuestionBank({
  uid,
  isAdmin,
  classes,
  subjects,
  chapters,
  questionTypes,
  selectedClassId,
  selectedSubjectId,
  onSelectClass,
  onSelectSubject,
  onAddQuestion,
  onEditQuestion,
  onOpenImageImport,
  onNotice,
  onCatalogMutated,
  refreshKey,
}: AdminQuestionBankProps) {
  const [subjectQuestions, setSubjectQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedChapterKey, setExpandedChapterKey] = useState<string | null>(null);
  const [activeTypeFilterByChapter, setActiveTypeFilterByChapter] = useState<
    Record<string, 'all' | QuestionType>
  >({});
  const [confirmDeleteQuestionId, setConfirmDeleteQuestionId] = useState<string | null>(null);
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);

  // Whole-chapter delete confirmation modal state
  const [chapterToDelete, setChapterToDelete] = useState<ChapterGroup | null>(null);
  const [deleteChapterDocToo, setDeleteChapterDocToo] = useState(true);
  const [deletingChapter, setDeletingChapter] = useState(false);
  const [deletedProgress, setDeletedProgress] = useState(0);

  // Admin-only A4 Chapter Notes PDF modal state
  const [notesChapter, setNotesChapter] = useState<Chapter | null>(null);
  const [sharedChapterIds, setSharedChapterIds] = useState<Set<string>>(new Set());
  const [togglingShare, setTogglingShare] = useState(false);

  const classSubjects = useMemo(
    () => subjects.filter((s) => s.classId === selectedClassId),
    [subjects, selectedClassId]
  );

  // Auto-select first class when opening the tab with no selection
  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      onSelectClass(classes[0].id);
    }
  }, [selectedClassId, classes, onSelectClass]);

  // Auto-select first subject belonging to the selected class
  useEffect(() => {
    if (!selectedClassId) {
      if (selectedSubjectId) onSelectSubject('');
      return;
    }
    const stillValid = classSubjects.some((s) => s.id === selectedSubjectId);
    if (!stillValid) {
      onSelectSubject(classSubjects[0]?.id || '');
      setExpandedChapterKey(null);
    }
  }, [selectedClassId, selectedSubjectId, classSubjects, onSelectSubject]);

  const fetchSubjectQuestions = useCallback(async () => {
    if (!uid || !selectedSubjectId) {
      setSubjectQuestions([]);
      return;
    }
    setLoading(true);
    try {
      const [list, sharedList] = await Promise.all([
        listAllQuestionsForSubject(uid, isAdmin, selectedClassId, selectedSubjectId),
        isAdmin
          ? listSharedNotes({
              classId: selectedClassId,
              subjectId: selectedSubjectId,
              includeInactive: true,
            }).catch(() => [])
          : Promise.resolve([]),
      ]);
      setSubjectQuestions(list);
      setSharedChapterIds(new Set(sharedList.filter((n) => n.isActive).map((n) => n.chapterId)));
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
      setSubjectQuestions([]);
      setSharedChapterIds(new Set());
    } finally {
      setLoading(false);
    }
  }, [uid, isAdmin, selectedClassId, selectedSubjectId, onNotice]);

  useEffect(() => {
    void fetchSubjectQuestions();
  }, [fetchSubjectQuestions, refreshKey]);

  const subjectChapters = useMemo(
    () =>
      chapters
        .filter((ch) => ch.subjectId === selectedSubjectId)
        .sort((a, b) => a.chapterNumber - b.chapterNumber || a.title.localeCompare(b.title)),
    [chapters, selectedSubjectId]
  );

  const selectedClassObj = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );
  const selectedSubjectObj = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );

  const normalizedSearch = searchTerm.trim().toLowerCase();

  const chapterGroups = useMemo<ChapterGroup[]>(() => {
    const byChapterId = new Map<string, Question[]>();
    subjectQuestions.forEach((q) => {
      const list = byChapterId.get(q.chapterId) || [];
      list.push(q);
      byChapterId.set(q.chapterId, list);
    });

    const matchesSearch = (q: Question, chapterTitle: string, chapterTitleUr?: string) => {
      if (!normalizedSearch) return true;
      if (chapterTitle.toLowerCase().includes(normalizedSearch)) return true;
      if ((chapterTitleUr || '').toLowerCase().includes(normalizedSearch)) return true;
      if ((q.questionText || '').toLowerCase().includes(normalizedSearch)) return true;
      if ((q.questionTextUr || '').toLowerCase().includes(normalizedSearch)) return true;
      if ((q.answerText || '').toLowerCase().includes(normalizedSearch)) return true;
      if (q.options?.some((opt) => (opt || '').toLowerCase().includes(normalizedSearch))) {
        return true;
      }
      return false;
    };

    const groups: ChapterGroup[] = [];
    const knownChapterIds = new Set<string>();

    subjectChapters.forEach((ch) => {
      knownChapterIds.add(ch.id);
      const rawQs = byChapterId.get(ch.id) || [];
      const filteredQs = normalizedSearch
        ? rawQs.filter((q) => matchesSearch(q, ch.title, ch.titleUr))
        : rawQs;

      if (normalizedSearch && filteredQs.length === 0 && !ch.title.toLowerCase().includes(normalizedSearch) && !(ch.titleUr || '').toLowerCase().includes(normalizedSearch)) {
        return;
      }

      groups.push({
        key: ch.id,
        chapter: ch,
        title: ch.title,
        titleUr: ch.titleUr,
        chapterNumber: ch.chapterNumber,
        questions: filteredQs,
        totalBeforeSearch: rawQs.length,
      });
    });

    // Catch any orphaned questions whose chapter doc was previously deleted
    const orphanMap = new Map<string, Question[]>();
    subjectQuestions.forEach((q) => {
      if (knownChapterIds.has(q.chapterId)) return;
      const list = orphanMap.get(q.chapterId) || [];
      list.push(q);
      orphanMap.set(q.chapterId, list);
    });

    orphanMap.forEach((rawQs, orphanId) => {
      const filteredQs = normalizedSearch
        ? rawQs.filter((q) => matchesSearch(q, 'Unlinked chapter', ''))
        : rawQs;
      if (normalizedSearch && filteredQs.length === 0) return;

      groups.push({
        key: orphanId,
        chapter: null,
        title: `Deleted / Unlinked Chapter (${orphanId.slice(0, 6)})`,
        questions: filteredQs,
        totalBeforeSearch: rawQs.length,
        isOrphan: true,
      });
    });

    return groups;
  }, [subjectChapters, subjectQuestions, normalizedSearch]);

  const subjectSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    subjectQuestions.forEach((q) => {
      counts[q.type] = (counts[q.type] || 0) + 1;
    });
    const mcq = counts.mcq || 0;
    const short = counts.short || 0;
    const long = counts.long || 0;
    const other = Math.max(0, subjectQuestions.length - mcq - short - long);
    return {
      chapters: subjectChapters.length,
      total: subjectQuestions.length,
      mcq,
      short,
      long,
      other,
    };
  }, [subjectChapters.length, subjectQuestions]);

  const handleToggleChapter = (key: string) => {
    setExpandedChapterKey((prev) => (prev === key ? null : key));
    setConfirmDeleteQuestionId(null);
  };

  const handleConfirmDeleteQuestion = async (q: Question) => {
    setDeletingQuestionId(q.id);
    try {
      await deleteQuestion(q.id);
      setSubjectQuestions((prev) => prev.filter((item) => item.id !== q.id));
      setConfirmDeleteQuestionId(null);
      onNotice({ tone: 'success', text: 'Question deleted.' });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setDeletingQuestionId(null);
    }
  };

  const openChapterDeleteModal = (group: ChapterGroup) => {
    setChapterToDelete(group);
    setDeleteChapterDocToo(!group.isOrphan);
    setDeletedProgress(0);
  };

  const handleExecuteChapterDelete = async () => {
    if (!chapterToDelete) return;
    setDeletingChapter(true);
    setDeletedProgress(0);
    try {
      const shouldDeleteDoc = Boolean(!chapterToDelete.isOrphan && deleteChapterDocToo);
      const res = await deleteChapterWithQuestions({
        chapterId: chapterToDelete.key,
        subjectId: selectedSubjectId,
        deleteChapterDoc: shouldDeleteDoc,
        onProgress: (count) => setDeletedProgress(count),
      });

      setSubjectQuestions((prev) => prev.filter((q) => q.chapterId !== chapterToDelete.key));
      if (shouldDeleteDoc) {
        setSharedChapterIds((prev) => {
          const next = new Set(prev);
          next.delete(chapterToDelete.key);
          return next;
        });
      }
      if (expandedChapterKey === chapterToDelete.key && shouldDeleteDoc) {
        setExpandedChapterKey(null);
      }

      const chapLabel = chapterToDelete.chapter
        ? `Ch ${chapterToDelete.chapter.chapterNumber}: ${chapterToDelete.chapter.title}`
        : chapterToDelete.title;

      onNotice({
        tone: 'success',
        text: res.chapterDeleted
          ? `Deleted "${chapLabel}" and ${res.deletedQuestions} question(s).`
          : `Cleared ${res.deletedQuestions} question(s) from "${chapLabel}".`,
      });

      setChapterToDelete(null);
      await onCatalogMutated();
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setDeletingChapter(false);
    }
  };

  const handleToggleShareNotes = async () => {
    if (!notesChapter || !isAdmin) return;
    const currentlyShared = sharedChapterIds.has(notesChapter.id);
    const chapterQuestions = subjectQuestions.filter(
      (q) => q.chapterId === notesChapter.id && q.visibility === 'shared'
    );
    const totalChapterQuestions = subjectQuestions.filter(
      (q) => q.chapterId === notesChapter.id
    ).length;

    setTogglingShare(true);
    try {
      if (currentlyShared) {
        await unshareChapterNotes(notesChapter.id);
        setSharedChapterIds((prev) => {
          const next = new Set(prev);
          next.delete(notesChapter.id);
          return next;
        });
        onNotice({
          tone: 'success',
          text: `Removed "Ch ${notesChapter.chapterNumber}: ${notesChapter.title}" from user Notes menu.`,
        });
      } else {
        await shareChapterNotes(uid, {
          chapter: notesChapter,
          questionCount: chapterQuestions.length || totalChapterQuestions,
        });
        setSharedChapterIds((prev) => {
          const next = new Set(prev);
          next.add(notesChapter.id);
          return next;
        });
        onNotice({
          tone: 'success',
          text: `Shared "Ch ${notesChapter.chapterNumber}: ${notesChapter.title}" to the user Notes menu!`,
        });
      }
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setTogglingShare(false);
    }
  };

  const activeChapterIdForButtons =
    expandedChapterKey && subjectChapters.some((ch) => ch.id === expandedChapterKey)
      ? expandedChapterKey
      : subjectChapters[0]?.id;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Question Bank — Chapter Explorer
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a Class and Subject, then click any Chapter bar to view MCQs, Short, Long, and other sections in order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!selectedSubjectId || loading}
            onClick={() => void fetchSubjectQuestions()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            title="Refresh questions for this subject"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            disabled={chapters.length === 0}
            onClick={() => onOpenImageImport(activeChapterIdForButtons)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Import from Image</span>
          </button>
          <button
            type="button"
            disabled={chapters.length === 0}
            onClick={() => onAddQuestion(activeChapterIdForButtons)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Question</span>
          </button>
        </div>
      </div>

      {/* Top Filter Controls: Class -> Subject -> Search */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
        <div className="sm:col-span-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
            1. Select Class
          </label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              onSelectClass(e.target.value);
              setExpandedChapterKey(null);
            }}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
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
              onSelectSubject(e.target.value);
              setExpandedChapterKey(null);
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
            Search Chapters / Questions
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              disabled={!selectedSubjectId}
              placeholder="Search Urdu or English text..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-100 focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>
      </div>

      {/* Subject Summary Bar */}
      {selectedSubjectId && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white border border-slate-200 rounded-md text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-900">
              {selectedClassObj?.name} / {selectedSubjectObj?.name}
            </span>
            <span className="tabular-nums">
              <strong className="text-slate-900">{subjectSummary.chapters}</strong> Chapters
            </span>
            <span className="tabular-nums">
              <strong className="text-slate-900">{subjectSummary.total}</strong> Total Questions
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
            <span>
              MCQs: <strong className="text-[#14532D]">{subjectSummary.mcq}</strong>
            </span>
            <span>
              Short: <strong className="text-slate-900">{subjectSummary.short}</strong>
            </span>
            <span>
              Long: <strong className="text-slate-900">{subjectSummary.long}</strong>
            </span>
            {subjectSummary.other > 0 && (
              <span>
                Other: <strong className="text-slate-900">{subjectSummary.other}</strong>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {classes.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
          Add at least one Class, Subject, and Chapter in the <strong>Curriculum</strong> tab first.
        </div>
      ) : !selectedClassId || !selectedSubjectId ? (
        <div className="py-14 flex flex-col items-center justify-center gap-2 text-center text-slate-500 border border-dashed border-slate-200 rounded-lg">
          <FolderOpen className="w-8 h-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-700">
            {!selectedClassId
              ? 'Select a Class from above to begin'
              : classSubjects.length === 0
              ? 'No subjects added for this Class yet'
              : 'Select a Subject to see its Chapters'}
          </p>
        </div>
      ) : loading ? (
        <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
          <span>Loading chapters and questions...</span>
        </div>
      ) : chapterGroups.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
          {normalizedSearch
            ? `No chapters or questions match "${searchTerm.trim()}".`
            : 'No chapters found for this subject yet. Add chapters in the Curriculum tab.'}
        </div>
      ) : (
        <div className="space-y-3">
          {chapterGroups.map((group) => {
            const isExpanded = expandedChapterKey === group.key;
            const countsByType: Record<string, number> = {};
            group.questions.forEach((q) => {
              countsByType[q.type] = (countsByType[q.type] || 0) + 1;
            });
            const orderedTypeKeys = sortTypeKeys(Object.keys(countsByType), questionTypes);
            const activeTypeFilter = activeTypeFilterByChapter[group.key] || 'all';
            const visibleTypeKeys =
              activeTypeFilter === 'all'
                ? orderedTypeKeys
                : orderedTypeKeys.filter((k) => k === activeTypeFilter);

            const mcqCount = countsByType.mcq || 0;
            const shortCount = countsByType.short || 0;
            const longCount = countsByType.long || 0;
            const otherCount = Math.max(0, group.questions.length - mcqCount - shortCount - longCount);

            return (
              <div
                key={group.key}
                className={`border rounded-lg overflow-hidden transition-colors ${
                  isExpanded
                    ? 'border-[#14532D]/40 bg-white shadow-sm'
                    : group.isOrphan
                    ? 'border-amber-300 bg-amber-50/40'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Chapter Bar / Clickable Box */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleToggleChapter(group.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleChapter(group.key);
                    }
                  }}
                  aria-expanded={isExpanded}
                  className={`w-full px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none transition-colors ${
                    isExpanded ? 'bg-emerald-50/60 border-b border-emerald-200/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <span className="mt-0.5 sm:mt-0 text-slate-500 shrink-0">
                      {isExpanded ? (
                        <ChevronDown className="w-5 h-5 text-[#14532D]" />
                      ) : (
                        <ChevronRight className="w-5 h-5" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        {group.chapterNumber !== undefined && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#14532D] bg-emerald-100/80 rounded shrink-0 tabular-nums">
                            Ch {group.chapterNumber}
                          </span>
                        )}
                        {isAdmin && group.chapter && sharedChapterIds.has(group.chapter.id) && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-900 bg-emerald-100 border border-emerald-300 rounded shrink-0"
                            title="Visible to users in the Notes menu"
                          >
                            <Globe className="w-3 h-3" />
                            <span>Shared</span>
                          </span>
                        )}
                        <span
                          dir={hasUrduChars(group.title) ? 'rtl' : 'ltr'}
                          className={`text-sm font-semibold text-slate-900 ${
                            hasUrduChars(group.title) ? 'font-urdu text-base' : ''
                          }`}
                        >
                          {group.title}
                        </span>
                        {group.titleUr && group.titleUr !== group.title && (
                          <span
                            dir="rtl"
                            className="font-urdu text-base text-slate-700 leading-relaxed"
                          >
                            {group.titleUr}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                        <span className="font-medium text-slate-700">
                          {group.questions.length}
                          {normalizedSearch && group.questions.length !== group.totalBeforeSearch
                            ? ` / ${group.totalBeforeSearch}`
                            : ''}{' '}
                          Questions
                        </span>
                        {group.questions.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>MCQs: {mcqCount}</span>
                            <span>Short: {shortCount}</span>
                            <span>Long: {longCount}</span>
                            {otherCount > 0 && <span>Other: {otherCount}</span>}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bar Actions */}
                  <div
                    className="flex flex-wrap items-center gap-1.5 pl-8 sm:pl-0 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isAdmin && !group.isOrphan && group.chapter && group.totalBeforeSearch > 0 && (
                      <button
                        type="button"
                        onClick={() => setNotesChapter(group.chapter)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#14532D] border border-[#14532D] rounded-md hover:bg-[#166534] whitespace-nowrap"
                        title={`Convert ${group.title} to A4 PDF Notes`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Notes</span>
                      </button>
                    )}
                    {!group.isOrphan && (
                      <button
                        type="button"
                        onClick={() => onAddQuestion(group.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] bg-white border border-emerald-200 rounded-md hover:bg-emerald-50 whitespace-nowrap"
                        title={`Add question to ${group.title}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Q</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isAdmin && !group.isOrphan}
                      onClick={() => openChapterDeleteModal(group)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-40 whitespace-nowrap"
                      title={
                        group.isOrphan
                          ? 'Delete all unlinked questions in this group'
                          : 'Delete entire chapter & all its questions'
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{group.isOrphan ? 'Delete All' : 'Delete Chapter'}</span>
                    </button>
                  </div>
                </div>

                {/* Expanded Chapter Content */}
                {isExpanded && (
                  <div className="p-4 sm:p-5 space-y-5 bg-white">
                    {group.questions.length === 0 ? (
                      <div className="py-8 text-center space-y-3">
                        <BookOpen className="w-6 h-6 text-slate-300 mx-auto" />
                        <p className="text-sm text-slate-500">
                          No questions added in this chapter yet.
                        </p>
                        {!group.isOrphan && (
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => onAddQuestion(group.key)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add First Question</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenImageImport(group.key)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#14532D] border border-emerald-200 bg-emerald-50 rounded-md hover:bg-emerald-100"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>Scan Photo</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        {/* Expanded Chapter Toolbar: Section Filter Tabs + Admin Convert to Notes */}
                        {(orderedTypeKeys.length > 1 ||
                          (isAdmin && !group.isOrphan && group.chapter)) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {orderedTypeKeys.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveTypeFilterByChapter((prev) => ({
                                        ...prev,
                                        [group.key]: 'all',
                                      }))
                                    }
                                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                      activeTypeFilter === 'all'
                                        ? 'bg-[#14532D] text-white'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                  >
                                    All ({group.questions.length})
                                  </button>
                                  {orderedTypeKeys.map((typeKey) => {
                                    const meta = getQuestionTypeMeta(questionTypes, typeKey);
                                    const active = activeTypeFilter === typeKey;
                                    return (
                                      <button
                                        key={typeKey}
                                        type="button"
                                        onClick={() =>
                                          setActiveTypeFilterByChapter((prev) => ({
                                            ...prev,
                                            [group.key]: typeKey,
                                          }))
                                        }
                                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                          active
                                            ? 'bg-[#14532D] text-white'
                                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                        }`}
                                      >
                                        {meta.short || meta.label} ({countsByType[typeKey]})
                                      </button>
                                    );
                                  })}
                                </>
                              )}
                            </div>

                            {isAdmin && !group.isOrphan && group.chapter && (
                              <button
                                type="button"
                                onClick={() => setNotesChapter(group.chapter)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Convert to Notes (A4 PDF)</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Grouped Sections: 1. MCQs -> 2. Short -> 3. Long -> 4. Everything else */}
                        <div className="space-y-6">
                          {visibleTypeKeys.map((typeKey) => {
                            const typeMeta = getQuestionTypeMeta(questionTypes, typeKey);
                            const sectionQs = group.questions.filter((q) => q.type === typeKey);
                            return (
                              <div key={typeKey} className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b-2 border-slate-900/10">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-sm font-bold text-slate-900">
                                      {typeMeta.label}
                                    </h3>
                                    {typeMeta.labelUr && typeMeta.labelUr !== typeMeta.label && (
                                      <span
                                        dir="rtl"
                                        className="font-urdu text-base text-slate-700 leading-none"
                                      >
                                        ({typeMeta.labelUr})
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-xs font-semibold text-[#14532D] tabular-nums">
                                    {sectionQs.length}{' '}
                                    {sectionQs.length === 1 ? 'Question' : 'Questions'}
                                  </span>
                                </div>

                                <div className="divide-y divide-slate-200">
                                  {sectionQs.map((q, idx) => {
                                    const isConfirmingDel = confirmDeleteQuestionId === q.id;
                                    const isBusyDel = deletingQuestionId === q.id;
                                    const isUrduQ = q.language === 'ur';

                                    return (
                                      <div
                                        key={q.id}
                                        className="py-3.5 flex items-start justify-between gap-3 hover:bg-slate-50/70 px-2 -mx-2 rounded transition-colors"
                                      >
                                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                          <span className="text-xs font-semibold text-slate-400 tabular-nums pt-0.5 w-6 shrink-0">
                                            {idx + 1}.
                                          </span>

                                          <div className="min-w-0 flex-1 space-y-1.5">
                                            <BilingualText
                                              text={q.questionText}
                                              textUr={q.questionTextUr}
                                              language={q.language}
                                              className="text-sm text-slate-900 leading-relaxed"
                                              urduClassName="text-base text-slate-900"
                                            />

                                            {/* MCQ Options */}
                                            {q.type === 'mcq' && q.options && q.options.length > 0 && (
                                              <div
                                                dir={isUrduQ ? 'rtl' : 'ltr'}
                                                className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs pt-0.5"
                                              >
                                                {q.options.map((opt, optIdx) => {
                                                  const isCorrect = optIdx === q.correctOptionIndex;
                                                  return (
                                                    <div
                                                      key={optIdx}
                                                      className={`flex items-start gap-1.5 ${
                                                        isCorrect
                                                          ? 'font-semibold text-[#14532D]'
                                                          : 'text-slate-600'
                                                      }`}
                                                    >
                                                      <span className="shrink-0 tabular-nums">
                                                        ({OPTION_LETTERS[optIdx]})
                                                      </span>
                                                      <span
                                                        className={
                                                          isUrduQ || hasUrduChars(opt)
                                                            ? 'font-urdu text-sm leading-relaxed'
                                                            : ''
                                                        }
                                                      >
                                                        {opt}
                                                      </span>
                                                      {isCorrect && (
                                                        <Check className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#14532D]" />
                                                      )}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            )}

                                            {/* Answer Key / Meaning Preview */}
                                            {q.type !== 'mcq' && q.answerText && q.answerText.trim() && (
                                              <div
                                                dir={isUrduQ || hasUrduChars(q.answerText) ? 'rtl' : 'ltr'}
                                                className={`text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded px-2.5 py-1.5 ${
                                                  isUrduQ || hasUrduChars(q.answerText)
                                                    ? 'font-urdu text-right text-sm leading-[2.1]'
                                                    : ''
                                                }`}
                                              >
                                                <span className="font-semibold text-slate-700 font-sans">
                                                  Ans:{' '}
                                                </span>
                                                {q.answerText}
                                              </div>
                                            )}

                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                                              <span className="tabular-nums">{q.marks}m</span>
                                              <span aria-hidden="true">·</span>
                                              <span className="capitalize">{q.difficulty}</span>
                                              <span aria-hidden="true">·</span>
                                              <span className="capitalize">{q.visibility}</span>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Per-question Edit & Delete */}
                                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                                          {isConfirmingDel ? (
                                            <div className="flex items-center gap-1">
                                              <button
                                                type="button"
                                                disabled={isBusyDel}
                                                onClick={() => void handleConfirmDeleteQuestion(q)}
                                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-60"
                                              >
                                                {isBusyDel && (
                                                  <Loader2 className="w-3 h-3 animate-spin" />
                                                )}
                                                <span>Delete</span>
                                              </button>
                                              <button
                                                type="button"
                                                disabled={isBusyDel}
                                                onClick={() => setConfirmDeleteQuestionId(null)}
                                                className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          ) : (
                                            <>
                                              <button
                                                type="button"
                                                onClick={() => onEditQuestion(q)}
                                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:text-[#14532D] hover:bg-emerald-50 rounded transition-colors"
                                                aria-label="Edit question"
                                                title="Edit question"
                                              >
                                                <Pencil className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Edit</span>
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setConfirmDeleteQuestionId(q.id)}
                                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                                                aria-label="Delete question"
                                                title="Delete question"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Entire Chapter Confirmation Modal */}
      {chapterToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900">
                  {chapterToDelete.isOrphan ? 'Delete All Unlinked Questions' : 'Delete Chapter'}
                </h3>
              </div>
              <button
                type="button"
                disabled={deletingChapter}
                onClick={() => setChapterToDelete(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded disabled:opacity-40"
                aria-label="Close confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="text-sm text-slate-700 space-y-1.5">
                <p>
                  You are about to delete{' '}
                  <strong className="text-slate-900">
                    {chapterToDelete.chapter
                      ? `Ch ${chapterToDelete.chapter.chapterNumber}: ${chapterToDelete.chapter.title}`
                      : chapterToDelete.title}
                  </strong>
                  .
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  This chapter currently contains{' '}
                  <strong className="text-red-700">
                    {chapterToDelete.totalBeforeSearch} question
                    {chapterToDelete.totalBeforeSearch === 1 ? '' : 's'}
                  </strong>
                  . This action cannot be undone.
                </p>
              </div>

              {!chapterToDelete.isOrphan && (
                <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="chapterDeleteMode"
                      checked={deleteChapterDocToo}
                      onChange={() => setDeleteChapterDocToo(true)}
                      disabled={deletingChapter}
                      className="mt-0.5 accent-red-600"
                    />
                    <span>
                      <strong className="text-slate-900 block">
                        Delete chapter AND all its questions
                      </strong>
                      <span className="text-slate-500">
                        Removes the chapter name and every question inside it permanently.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer pt-1">
                    <input
                      type="radio"
                      name="chapterDeleteMode"
                      checked={!deleteChapterDocToo}
                      onChange={() => setDeleteChapterDocToo(false)}
                      disabled={deletingChapter}
                      className="mt-0.5 accent-red-600"
                    />
                    <span>
                      <strong className="text-slate-900 block">
                        Delete all questions only (keep chapter)
                      </strong>
                      <span className="text-slate-500">
                        Empties the chapter so you can scan or import fresh questions into it.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {deletingChapter && (
                <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    Deleting questions...{' '}
                    {deletedProgress > 0 ? `(${deletedProgress} removed)` : ''}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingChapter}
                  onClick={() => setChapterToDelete(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingChapter}
                  onClick={() => void handleExecuteChapterDelete()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-60"
                >
                  {deletingChapter ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {chapterToDelete.isOrphan
                      ? `Delete All (${chapterToDelete.totalBeforeSearch})`
                      : deleteChapterDocToo
                      ? 'Delete Chapter & Questions'
                      : `Clear ${chapterToDelete.totalBeforeSearch} Questions`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin-only A4 Chapter Notes PDF Modal */}
      {isAdmin && (
        <ChapterNotesModal
          open={Boolean(notesChapter)}
          onClose={() => setNotesChapter(null)}
          selectedClass={selectedClassObj}
          selectedSubject={selectedSubjectObj}
          chapter={notesChapter}
          questions={
            notesChapter ? subjectQuestions.filter((q) => q.chapterId === notesChapter.id) : []
          }
          questionTypes={questionTypes}
          onNotice={onNotice}
          canDownload
          isAdmin
          isSharedWithUsers={Boolean(notesChapter && sharedChapterIds.has(notesChapter.id))}
          togglingShare={togglingShare}
          onToggleShareNotes={handleToggleShareNotes}
        />
      )}
    </section>
  );
}
