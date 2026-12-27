import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Share2,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { ImageQuestionExtractorModal } from '../components/ImageQuestionExtractorModal.tsx';
import { Layout } from '../components/Layout.tsx';
import {
  PaperPreview,
  type PaperMetaPatch,
  type PaperPreviewHandle,
} from '../components/PaperPreview.tsx';
import { QuestionFormModal } from '../components/QuestionFormModal.tsx';
import { BilingualText } from '../components/UrduText.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { buildWhatsAppShareUrl, formatAnswerKeyWhatsAppText } from '../lib/pdfAndShare.ts';
import {
  bulkImportQuestions,
  createQuestion,
  createSavedPaper,
  getChapterRotationIds,
  getSavedPaper,
  listChapters,
  listClasses,
  listQuestions,
  listSubjects,
  recordChapterRotationIds,
  updateSavedPaper,
  type QuestionInput,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import {
  autoGeneratePaperQuestions,
  computeTotalMarks,
  toSnapshot,
  type AutoGenerateCounts,
} from '../lib/paperGenerator.ts';
import { filterTypesForSubject, getQuestionTypeMeta } from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  LanguageMode,
  PaperQuestionSnapshot,
  Question,
  QuestionType,
  SectionAttemptCounts,
  Subject,
} from '../types/index.ts';

type WorkspaceTab = 'builder' | 'preview';

export function DashboardPage() {
  const {
    user,
    branding,
    schools,
    activeSchoolKey,
    setActiveSchoolKey,
    isAdmin,
    plan,
    planStatus,
    isPro,
    quota,
    questionTypes,
    recordPaperGeneration,
    refreshUser,
  } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Catalog state (live from Firestore)
  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [questionPool, setQuestionPool] = useState<Question[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  // Builder selection state
  const [editingPaperId, setEditingPaperId] = useState<string | null>(null);
  const [paperTitle, setPaperTitle] = useState('First Term Examination');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([]);
  const [examDate, setExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeAllowed, setTimeAllowed] = useState('2 Hours');
  const [targetTotalMarks, setTargetTotalMarks] = useState<number>(50);
  const [instructions, setInstructions] = useState(
    'Attempt all questions neatly. Overwriting on MCQs is not allowed.'
  );
  const [language, setLanguage] = useState<LanguageMode>('bilingual');
  const [includeAnswerKey, setIncludeAnswerKey] = useState(false);

  // Auto-generate counts & optional section target marks (auto-calculates "Any X" choice)
  const [counts, setCounts] = useState<AutoGenerateCounts>({
    mcq: 5,
    short: 6,
    long: 2,
  });
  const [sectionTargetMarks, setSectionTargetMarks] = useState<Partial<Record<string, string>>>({});

  // Selected paper questions + pinned (manual/scanned) IDs + non-repeat history
  const [selectedQuestions, setSelectedQuestions] = useState<PaperQuestionSnapshot[]>([]);
  const [pinnedQuestionIds, setPinnedQuestionIds] = useState<string[]>([]);
  const [keepManualSelections, setKeepManualSelections] = useState(true);
  const [attemptCounts, setAttemptCounts] = useState<SectionAttemptCounts>({});
  const [previousGeneratedIds, setPreviousGeneratedIds] = useState<string[]>([]);

  // UI state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    searchParams.get('preview') === '1' ? 'preview' : 'builder'
  );
  const [bankTypeFilter, setBankTypeFilter] = useState<'all' | QuestionType>('all');
  const [bankSearch, setBankSearch] = useState('');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const previewRef = useRef<PaperPreviewHandle>(null);
  const [pageCounts, setPageCounts] = useState({ paper: 1, answerKey: 1 });
  const [exporting, setExporting] = useState<null | 'paper' | 'answer' | 'whatsapp'>(null);
  const [copiedAnswers, setCopiedAnswers] = useState(false);
  const [previewEditMode, setPreviewEditMode] = useState(true);
  const [showAppLogo, setShowAppLogo] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('parchapro_show_app_logo') === '1';
    } catch {
      return false;
    }
  });
  const [generatingPaper, setGeneratingPaper] = useState(false);
  const [savingPaper, setSavingPaper] = useState(false);
  const [refreshingPlan, setRefreshingPlan] = useState(false);
  const [notice, setNotice] = useState<{
    tone: 'info' | 'success' | 'error';
    text: string;
    whatsappUrl?: string;
    isProGate?: boolean;
  } | null>(null);

  const showProLockedNotice = useCallback(
    (featureName: string) => {
      setNotice({
        tone: 'info',
        text: `"${featureName}" requires Basic (Rs 300/month) or Premium (Rs 1,500/month). Open Plans to pay via JazzCash, then click Refresh Plan after activation.`,
        isProGate: true,
      });
    },
    [user?.email]
  );

  const handleRefreshPlan = async () => {
    setRefreshingPlan(true);
    try {
      await refreshUser();
      setNotice({
        tone: 'success',
        text: 'Plan status refreshed.',
      });
    } catch {
      setNotice({
        tone: 'error',
        text: 'Could not refresh plan status right now.',
      });
    } finally {
      setRefreshingPlan(false);
    }
  };

  // Load classes, subjects, chapters from Firestore
  useEffect(() => {
    let active = true;
    async function loadCatalog() {
      setLoadingCatalog(true);
      try {
        const [cls, sub, chap] = await Promise.all([
          listClasses(false),
          listSubjects(undefined, false),
          listChapters(undefined, false),
        ]);
        if (!active) return;
        setClasses(cls);
        setSubjects(sub);
        setChapters(chap);
      } catch (err) {
        if (!active) return;
        setNotice({ tone: 'error', text: parseUserFacingError(err) });
      } finally {
        if (active) setLoadingCatalog(false);
      }
    }
    void loadCatalog();
    return () => {
      active = false;
    };
  }, []);

  // Load existing saved paper if ?paperId= present
  useEffect(() => {
    const paperId = searchParams.get('paperId');
    if (!paperId || !user) return;
    let active = true;
    async function loadExisting() {
      try {
        const paper = await getSavedPaper(paperId!);
        if (!active || !paper) return;
        setEditingPaperId(paper.id);
        setPaperTitle(paper.title);
        setSelectedClassId(paper.classId);
        setSelectedSubjectId(paper.subjectId);
        setSelectedChapterIds(paper.chapterIds || []);
        setExamDate(paper.examDate || '');
        setTimeAllowed(paper.timeAllowed || '2 Hours');
        setTargetTotalMarks(paper.totalMarks || 0);
        setInstructions(paper.instructions || '');
        setLanguage(paper.language || 'bilingual');
        setIncludeAnswerKey(Boolean(paper.includeAnswerKey));
        setSelectedQuestions(paper.questions || []);
        setAttemptCounts(paper.attemptCounts || {});
        setPreviousGeneratedIds(paper.previousQuestionIds || []);
        if (searchParams.get('preview') === '1') {
          setActiveTab('preview');
        }
      } catch (err) {
        if (!active) return;
        setNotice({ tone: 'error', text: parseUserFacingError(err) });
      }
    }
    void loadExisting();
    return () => {
      active = false;
    };
  }, [searchParams, user]);

  // Fetch matching questions whenever class/subject/chapters change
  const loadMatchingQuestions = useCallback(async () => {
    if (!user || !selectedClassId || !selectedSubjectId) {
      setQuestionPool([]);
      return;
    }
    setLoadingQuestions(true);
    try {
      const qs = await listQuestions(user.uid, isAdmin, {
        classId: selectedClassId,
        subjectId: selectedSubjectId,
        chapterIds: selectedChapterIds.length > 0 ? selectedChapterIds : undefined,
      });
      setQuestionPool(qs);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setLoadingQuestions(false);
    }
  }, [user, isAdmin, selectedClassId, selectedSubjectId, selectedChapterIds]);

  useEffect(() => {
    void loadMatchingQuestions();
  }, [loadMatchingQuestions]);

  const availableSubjects = useMemo(
    () => subjects.filter((s) => s.classId === selectedClassId),
    [subjects, selectedClassId]
  );

  const availableChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === selectedSubjectId),
    [chapters, selectedSubjectId]
  );

  const selectedClassName = classes.find((c) => c.id === selectedClassId)?.name || '';
  const selectedSubjectObj = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );
  const selectedSubjectName = selectedSubjectObj?.name || '';
  const selectedChapterNames = useMemo(
    () =>
      selectedChapterIds
        .map((id) => chapters.find((c) => c.id === id)?.title)
        .filter((t): t is string => Boolean(t)),
    [selectedChapterIds, chapters]
  );

  const extraPresentTypes = useMemo(() => {
    const set = new Set<QuestionType>();
    questionPool.forEach((q) => set.add(q.type));
    selectedQuestions.forEach((q) => set.add(q.type));
    return Array.from(set);
  }, [questionPool, selectedQuestions]);

  const activeSubjectTypes = useMemo(
    () => filterTypesForSubject(questionTypes, selectedSubjectObj, extraPresentTypes),
    [questionTypes, selectedSubjectObj, extraPresentTypes]
  );

  useEffect(() => {
    if (
      bankTypeFilter !== 'all' &&
      !activeSubjectTypes.some((t) => t.key === bankTypeFilter)
    ) {
      setBankTypeFilter('all');
    }
  }, [bankTypeFilter, activeSubjectTypes]);

  const computedMarks = useMemo(
    () => computeTotalMarks(selectedQuestions, attemptCounts),
    [selectedQuestions, attemptCounts]
  );
  const selectedCountsByType = useMemo(() => {
    const map: Record<string, number> = {};
    selectedQuestions.forEach((q) => {
      map[q.type] = (map[q.type] || 0) + 1;
    });
    return map;
  }, [selectedQuestions]);
  const selectedIdsSet = useMemo(
    () => new Set(selectedQuestions.map((q) => q.id)),
    [selectedQuestions]
  );

  const handleClassChange = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    setSelectedSubjectId('');
    setSelectedChapterIds([]);
    setBankTypeFilter('all');
    setNotice(null);
  };

  const handleSubjectChange = (nextSubjectId: string) => {
    setSelectedSubjectId(nextSubjectId);
    setSelectedChapterIds([]);
    setBankTypeFilter('all');
    const subj = subjects.find((s) => s.id === nextSubjectId);
    if (subj) setLanguage(subj.language);
    setNotice(null);
  };

  const toggleChapter = (chapterId: string) => {
    setSelectedChapterIds((prev) =>
      prev.includes(chapterId) ? prev.filter((id) => id !== chapterId) : [...prev, chapterId]
    );
  };

  const handleMatchTargetMarks = () => {
    const goal = Math.max(1, Math.round(Number(targetTotalMarks) || 50));
    const availableTypes = activeSubjectTypes.filter((t) => (poolCountsByType[t.key] || 0) > 0);
    if (availableTypes.length === 0) {
      setNotice({
        tone: 'error',
        text: 'Select a Class and Subject with questions in the bank first.',
      });
      return;
    }

    const nextCounts: AutoGenerateCounts = { ...counts };
    availableTypes.forEach((t) => {
      nextCounts[t.key] = 0;
    });

    const getMark = (typeKey: string) => {
      const sample = questionPool.find((q) => q.type === typeKey);
      const meta = activeSubjectTypes.find((t) => t.key === typeKey);
      return Math.max(0.5, Number(sample?.marks) || meta?.defaultMarks || 1);
    };

    let currentSum = 0;
    // Round-robin add questions across available types until target marks is reached or pool runs out
    let progress = true;
    while (currentSum < goal && progress) {
      progress = false;
      for (const t of availableTypes) {
        if (currentSum >= goal) break;
        const maxAvail = poolCountsByType[t.key] || 0;
        const curQty = nextCounts[t.key] || 0;
        if (curQty >= maxAvail) continue;
        const m = getMark(t.key);
        if (currentSum + m <= goal + 0.5 || currentSum === 0) {
          nextCounts[t.key] = curQty + 1;
          currentSum += m;
          progress = true;
        }
      }
      // If remaining gap is smaller than larger-mark items, try any 1-mark/smallest-mark item
      if (!progress && currentSum < goal) {
        const sortedAsc = [...availableTypes].sort((a, b) => getMark(a.key) - getMark(b.key));
        for (const t of sortedAsc) {
          const maxAvail = poolCountsByType[t.key] || 0;
          const curQty = nextCounts[t.key] || 0;
          if (curQty < maxAvail) {
            nextCounts[t.key] = curQty + 1;
            currentSum += getMark(t.key);
            progress = true;
            break;
          }
        }
      }
    }

    setCounts(nextCounts);
    setSectionTargetMarks({});
    setNotice({
      tone: 'success',
      text: `Updated section quantities for ~${Math.round(currentSum * 100) / 100} marks. Click Auto Generate Paper to build it.`,
    });
  };

  const handleAutoGenerate = async () => {
    if (!quota.allowed) {
      setNotice({
        tone: 'error',
        text:
          quota.message ||
          'Paper generation limit reached for your current plan. Upgrade to Basic (Rs 300/month) or Premium (Rs 1,500/month).',
        isProGate: true,
      });
      return;
    }

    if (questionPool.length === 0 && selectedQuestions.length === 0) {
      setNotice({
        tone: 'error',
        text: 'No matching questions found in the database for this selection. Add questions in the Admin Panel or scan a photo below.',
      });
      return;
    }

    const pinnedSet = new Set(keepManualSelections ? pinnedQuestionIds : []);
    const pinnedItems = selectedQuestions.filter((q) => pinnedSet.has(q.id));

    const effectiveRequestedCounts: AutoGenerateCounts = {};
    const remainingToPickCounts: AutoGenerateCounts = {};
    let totalRequested = 0;

    activeSubjectTypes.forEach((t) => {
      const poolSample = questionPool.find((q) => q.type === t.key);
      const perMark = Math.max(0.5, Number(poolSample?.marks) || t.defaultMarks || 1);
      const rawQty = Math.max(0, Math.floor(counts[t.key] || 0));
      const targetSecMarks = Number(sectionTargetMarks[t.key]);
      let desiredQty = rawQty;

      if (Number.isFinite(targetSecMarks) && targetSecMarks > 0) {
        const minQtyForMarks = Math.max(1, Math.ceil(targetSecMarks / perMark));
        if (desiredQty === 0 || desiredQty * perMark < targetSecMarks) {
          desiredQty = minQtyForMarks;
        }
      }

      effectiveRequestedCounts[t.key] = desiredQty;
      totalRequested += desiredQty;

      const pinnedCountOfType = pinnedItems.filter((q) => q.type === t.key).length;
      const needMore = Math.max(0, desiredQty - pinnedCountOfType);
      if (needMore > 0) {
        remainingToPickCounts[t.key] = needMore;
      }
    });

    if (totalRequested === 0 && pinnedItems.length === 0) {
      setNotice({
        tone: 'error',
        text: 'Enter at least 1 question count (or section Marks) to auto-generate a paper.',
      });
      return;
    }

    // Keep counts state aligned if section Marks bumped a section Qty automatically
    setCounts((prev) => ({ ...prev, ...effectiveRequestedCounts }));

    setGeneratingPaper(true);
    try {
      const targetChapters =
        selectedChapterIds.length > 0
          ? selectedChapterIds
          : Array.from(new Set(questionPool.map((q) => q.chapterId)));

      // Fetch shared rotation history so consecutive papers (and papers generated
      // by other users on the same chapter) avoid repeating recent questions.
      const sharedUsedIds =
        selectedSubjectId && targetChapters.length > 0
          ? await getChapterRotationIds(selectedSubjectId, targetChapters)
          : new Set<string>();

      const autoSelectedOnly = selectedQuestions.filter((q) => !pinnedSet.has(q.id));
      const excludeSet = new Set<string>([
        ...sharedUsedIds,
        ...previousGeneratedIds,
        ...autoSelectedOnly.map((q) => q.id),
      ]);

      const orderedTypeKeys = activeSubjectTypes.map((t) => t.key);
      const poolWithoutPinned = questionPool.filter((q) => !pinnedSet.has(q.id));
      const result = autoGeneratePaperQuestions(
        poolWithoutPinned,
        remainingToPickCounts,
        excludeSet,
        orderedTypeKeys
      );

      // Merge pinned (manually added/scanned/checked) items + newly auto-generated items in section order
      const typeRank = new Map<string, number>();
      orderedTypeKeys.forEach((k, idx) => typeRank.set(k, idx));
      const combinedQuestions = [...pinnedItems, ...result.questions].sort(
        (a, b) => (typeRank.get(a.type) ?? 999) - (typeRank.get(b.type) ?? 999)
      );

      if (combinedQuestions.length === 0) {
        setNotice({
          tone: 'error',
          text: 'No questions in this subject/chapter matched the requested section types.',
        });
        return;
      }

      // Auto-derive "Any X" choice count per section only when section total marks EXCEEDS user's section target marks
      const autoAttempts: SectionAttemptCounts = {};
      Array.from(new Set(combinedQuestions.map((q) => q.type))).forEach((t) => {
        const rawTarget = Number(sectionTargetMarks[t]);
        if (!Number.isFinite(rawTarget) || rawTarget <= 0) return;
        const secItems = combinedQuestions.filter((q) => q.type === t);
        if (secItems.length < 2) return;
        const perMark = Number(secItems[0]?.marks) || 1;
        if (perMark <= 0) return;
        const derived = Math.max(1, Math.min(secItems.length, Math.round(rawTarget / perMark)));
        if (derived < secItems.length) {
          autoAttempts[t] = derived;
        }
      });

      const newlyPickedIds = result.questions.map((q) => q.id);
      const finalMarks = computeTotalMarks(combinedQuestions, autoAttempts);
      setSelectedQuestions(combinedQuestions);
      setAttemptCounts(autoAttempts);
      setPreviousGeneratedIds(newlyPickedIds);
      setTargetTotalMarks(finalMarks);

      // Record newly picked IDs back to shared chapter rotation
      const pickedByChapter = new Map<string, string[]>();
      const chapterPoolSizes = new Map<string, number>();
      questionPool.forEach((q) => {
        chapterPoolSizes.set(q.chapterId, (chapterPoolSizes.get(q.chapterId) || 0) + 1);
      });
      result.questions.forEach((q) => {
        if (!q.chapterId) return;
        const arr = pickedByChapter.get(q.chapterId) || [];
        arr.push(q.id);
        pickedByChapter.set(q.chapterId, arr);
      });
      if (selectedClassId && selectedSubjectId) {
        void recordChapterRotationIds(
          selectedClassId,
          selectedSubjectId,
          pickedByChapter,
          chapterPoolSizes
        );
      }

      // Persist paper generation usage count for Free (5/day for 30d) and Basic (60/month) limits
      void recordPaperGeneration();

      const parts: string[] = [
        `Paper ready: ${combinedQuestions.length} questions (${finalMarks} Marks).`,
      ];
      if (pinnedItems.length > 0) {
        parts.push(`Kept ${pinnedItems.length} manually added/checked item(s).`);
      }
      if (sharedUsedIds.size > 0 && result.excludedReusedCount === 0) {
        parts.push(`Avoided ${sharedUsedIds.size} recently used question(s).`);
      }
      if (result.excludedReusedCount > 0) {
        parts.push(
          `${result.excludedReusedCount} item(s) cycled back because unique questions were used.`
        );
      }
      if (result.shortfalls.length > 0) {
        const detail = result.shortfalls
          .map(
            (s) =>
              `${getQuestionTypeMeta(questionTypes, s.type).short}: ${s.available}/${s.requested}`
          )
          .join(', ');
        parts.push(`Bank shortfall (${detail}).`);
      }
      setNotice({ tone: result.shortfalls.length > 0 ? 'info' : 'success', text: parts.join(' ') });
    } finally {
      setGeneratingPaper(false);
    }
  };

  const toggleQuestionSelection = (q: Question) => {
    const exists = selectedQuestions.some((item) => item.id === q.id);
    if (exists) {
      setSelectedQuestions((prev) => prev.filter((item) => item.id !== q.id));
      setPinnedQuestionIds((prev) => prev.filter((id) => id !== q.id));
    } else {
      setSelectedQuestions((prev) => [...prev, toSnapshot(q)]);
      setPinnedQuestionIds((prev) => (prev.includes(q.id) ? prev : [...prev, q.id]));
    }
  };

  const moveQuestion = (index: number, direction: -1 | 1) => {
    setSelectedQuestions((prev) => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const swapQuestion = (index: number) => {
    const current = selectedQuestions[index];
    if (!current) return;
    const candidates = questionPool.filter(
      (q) => q.type === current.type && q.id !== current.id && !selectedIdsSet.has(q.id)
    );
    if (candidates.length === 0) {
      const typeShort = getQuestionTypeMeta(questionTypes, current.type).short;
      setNotice({
        tone: 'info',
        text: `No other unused ${typeShort} question is available in the current chapter selection.`,
      });
      return;
    }
    const replacement = candidates[Math.floor(Math.random() * candidates.length)];
    setSelectedQuestions((prev) => {
      const next = [...prev];
      next[index] = toSnapshot(replacement);
      return next;
    });
    setNotice({ tone: 'success', text: 'Question swapped with another item from the bank.' });
  };

  const updateQuestionMarks = (index: number, nextMarks: number) => {
    setSelectedQuestions((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], marks: Math.max(0.5, nextMarks || 0.5) };
      return next;
    });
  };

  const removeQuestion = (index: number) => {
    const target = selectedQuestions[index];
    setSelectedQuestions((prev) => prev.filter((_, i) => i !== index));
    if (target) {
      setPinnedQuestionIds((prev) => prev.filter((id) => id !== target.id));
    }
  };

  const handleSaveCustomQuestion = async (input: QuestionInput) => {
    if (!user) return;
    const newId = await createQuestion(user.uid, {
      ...input,
      visibility: isAdmin ? input.visibility : 'private',
    });
    const created: Question = {
      id: newId,
      ...input,
      visibility: isAdmin ? input.visibility : 'private',
      ownerId: user.uid,
    };
    setQuestionPool((prev) => [created, ...prev]);
    setSelectedQuestions((prev) => [...prev, toSnapshot(created)]);
    setPinnedQuestionIds((prev) => [...prev, created.id]);
    setNotice({ tone: 'success', text: 'Custom question saved to database and added to paper.' });
  };

  const handleImageExtractCommit = async (items: QuestionInput[]) => {
    if (!user) return;
    const sanitized = items.map((item) => ({
      ...item,
      visibility: isAdmin ? item.visibility : ('private' as const),
    }));
    const res = await bulkImportQuestions(user.uid, sanitized);
    if (res.created.length === 0) {
      throw new Error('Could not save extracted questions. Check your permissions and try again.');
    }
    setQuestionPool((prev) => [...res.created, ...prev]);
    setSelectedQuestions((prev) => [...prev, ...res.created.map(toSnapshot)]);
    setPinnedQuestionIds((prev) => [...prev, ...res.created.map((q) => q.id)]);
    setNotice({
      tone: res.failed > 0 ? 'info' : 'success',
      text: `Extracted & added ${res.created.length} question(s) directly to your paper and saved to database.`,
    });
  };

  const handleSavePaper = async () => {
    if (!user) return;
    if (!selectedClassId || !selectedSubjectId) {
      setNotice({ tone: 'error', text: 'Please select a Class and Subject before saving.' });
      return;
    }
    if (!paperTitle.trim()) {
      setNotice({ tone: 'error', text: 'Please enter a paper title.' });
      return;
    }
    if (selectedQuestions.length === 0) {
      setNotice({ tone: 'error', text: 'Select or generate at least one question before saving.' });
      return;
    }

    setSavingPaper(true);
    setNotice(null);
    try {
      const payload = {
        title: paperTitle.trim(),
        classId: selectedClassId,
        className: selectedClassName,
        subjectId: selectedSubjectId,
        subjectName: selectedSubjectName,
        chapterIds: selectedChapterIds,
        chapterNames: selectedChapterNames,
        examDate,
        timeAllowed,
        totalMarks: computedMarks || targetTotalMarks,
        instructions,
        language,
        includeAnswerKey,
        questions: selectedQuestions,
        attemptCounts,
        previousQuestionIds: previousGeneratedIds,
      };
      if (editingPaperId) {
        await updateSavedPaper(editingPaperId, payload);
        setNotice({ tone: 'success', text: 'Paper updated in Saved Papers.' });
      } else {
        const id = await createSavedPaper(user.uid, payload);
        setEditingPaperId(id);
        setSearchParams({ paperId: id });
        setNotice({ tone: 'success', text: 'Paper saved to Saved Papers.' });
      }
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSavingPaper(false);
    }
  };

  const handlePrint = () => {
    setActiveTab('preview');
    window.setTimeout(() => window.print(), 180);
  };

  const handlePageCountChange = useCallback((paper: number, answerKey: number) => {
    setPageCounts((prev) =>
      prev.paper === paper && prev.answerKey === answerKey ? prev : { paper, answerKey }
    );
  }, []);

  const handleUpdateMeta = useCallback((patch: PaperMetaPatch) => {
    if (patch.title !== undefined) setPaperTitle(patch.title);
    if (patch.timeAllowed !== undefined) setTimeAllowed(patch.timeAllowed);
    if (patch.examDate !== undefined) setExamDate(patch.examDate);
    if (patch.instructions !== undefined) setInstructions(patch.instructions);
  }, []);

  const handleUpdateQuestion = useCallback(
    (sourceIndex: number, patch: Partial<PaperQuestionSnapshot>) => {
      setSelectedQuestions((prev) => {
        if (sourceIndex < 0 || sourceIndex >= prev.length) return prev;
        const next = [...prev];
        next[sourceIndex] = { ...next[sourceIndex], ...patch };
        return next;
      });
    },
    []
  );

  const answerKeyWhatsAppUrl = useMemo(() => {
    const text = formatAnswerKeyWhatsAppText({
      branding,
      title: paperTitle,
      className: selectedClassName,
      subjectName: selectedSubjectName,
      examDate,
      totalMarks: computedMarks || targetTotalMarks,
      questions: selectedQuestions,
      questionTypes,
    });
    return buildWhatsAppShareUrl(text);
  }, [
    branding,
    paperTitle,
    selectedClassName,
    selectedSubjectName,
    examDate,
    computedMarks,
    targetTotalMarks,
    selectedQuestions,
    questionTypes,
  ]);

  const handleDownloadPaperPdf = async () => {
    if (!isPro) {
      showProLockedNotice('Download Paper PDF');
      return;
    }
    if (selectedQuestions.length === 0) {
      setNotice({ tone: 'error', text: 'Add at least one question before downloading PDF.' });
      return;
    }
    setExporting('paper');
    setNotice(null);
    try {
      await previewRef.current?.downloadPaperPdf();
      setNotice({
        tone: 'success',
        text: `Downloaded ${pageCounts.paper} A4 page(s) as PDF.`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not generate Paper PDF.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadAnswerKeyPdf = async () => {
    if (!isPro) {
      showProLockedNotice('Download Answer Key PDF');
      return;
    }
    if (selectedQuestions.length === 0) {
      setNotice({ tone: 'error', text: 'Add at least one question before downloading the Answer Key.' });
      return;
    }
    setExporting('answer');
    setNotice(null);
    try {
      await previewRef.current?.downloadAnswerKeyPdf();
      setNotice({
        tone: 'success',
        text: 'Answer Key PDF downloaded separately.',
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not generate Answer Key PDF.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleWhatsAppShare = async () => {
    if (!isPro) {
      showProLockedNotice('WhatsApp Answer Key Share');
      return;
    }
    if (selectedQuestions.length === 0) {
      setNotice({ tone: 'error', text: 'Add at least one question before sharing the Answer Key.' });
      return;
    }
    setExporting('whatsapp');
    setNotice(null);
    try {
      const outcome = await previewRef.current?.shareAnswerKeyWhatsApp();
      if (outcome === 'open-link') {
        const a = document.createElement('a');
        a.href = answerKeyWhatsAppUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setNotice({
          tone: 'info',
          text: 'Answer Key prepared for WhatsApp. If WhatsApp did not open automatically, tap the link.',
          whatsappUrl: answerKeyWhatsAppUrl,
        });
      }
    } catch {
      setNotice({
        tone: 'info',
        text: 'Tap below to share the Answer Key directly on WhatsApp.',
        whatsappUrl: answerKeyWhatsAppUrl,
      });
    } finally {
      setExporting(null);
    }
  };

  const handleCopyAnswerKey = async () => {
    if (!isPro) {
      showProLockedNotice('Copy Answer Key');
      return;
    }
    const text = previewRef.current?.getAnswerKeyText() || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAnswers(true);
      window.setTimeout(() => setCopiedAnswers(false), 2000);
    } catch {
      setNotice({
        tone: 'error',
        text: 'Clipboard access was blocked. Use the WhatsApp share button instead.',
      });
    }
  };

  const filteredPool = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return questionPool.filter((item) => {
      if (bankTypeFilter !== 'all' && item.type !== bankTypeFilter) return false;
      if (!q) return true;
      return (
        item.questionText.toLowerCase().includes(q) ||
        (item.questionTextUr || '').toLowerCase().includes(q)
      );
    });
  }, [questionPool, bankTypeFilter, bankSearch]);

  const poolCountsByType = useMemo(() => {
    const map: Record<string, number> = {};
    questionPool.forEach((q) => {
      map[q.type] = (map[q.type] || 0) + 1;
    });
    return map;
  }, [questionPool]);

  return (
    <Layout
      title="Paper Builder"
      subtitle={
        editingPaperId
          ? `Editing saved paper · ${selectedQuestions.length} questions · ${computedMarks} marks`
          : `Build, auto-generate, save, and print A4 examination papers`
      }
      actions={
        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'builder'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Builder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'preview'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              A4 Preview
            </button>
          </div>

          <button
            type="button"
            disabled={savingPaper}
            onClick={() => void handleSavePaper()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {savingPaper ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{editingPaperId ? 'Update' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>A4 PDF / Share</span>
          </button>
        </div>
      }
    >
      {/* Mobile View Switcher */}
      <div className="no-print sm:hidden mb-4 flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('builder')}
          className={`flex-1 py-1.5 text-xs font-medium rounded ${
            activeTab === 'builder' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Builder
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('preview')}
          className={`flex-1 py-1.5 text-xs font-medium rounded ${
            activeTab === 'preview' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          A4 Preview
        </button>
      </div>

      {notice && (
        <div
          className={`no-print mb-5 px-4 py-3 text-xs rounded-md border flex flex-wrap items-center justify-between gap-3 ${
            notice.tone === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : notice.tone === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-slate-100 text-slate-800 border-slate-200'
          }`}
        >
          <span className="flex-1 min-w-[200px]">{notice.text}</span>
          <div className="flex items-center gap-3 shrink-0">
            {notice.isProGate && (
              <>
                <Link
                  to="/plans"
                  className="font-semibold text-slate-900 underline whitespace-nowrap"
                >
                  View Plans
                </Link>
                <button
                  type="button"
                  disabled={refreshingPlan}
                  onClick={() => void handleRefreshPlan()}
                  className="font-semibold text-[#14532D] underline whitespace-nowrap disabled:opacity-60"
                >
                  {refreshingPlan ? 'Checking...' : 'Refresh Plan'}
                </button>
              </>
            )}
            {notice.whatsappUrl && (
              <a
                href={notice.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#15803D] underline whitespace-nowrap"
              >
                Open WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeTab === 'preview' ? (
        <div className="space-y-4">
          <div className="no-print max-w-[794px] mx-auto bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-700 tabular-nums">
                <span className="font-semibold text-slate-900">
                  Paper: {pageCounts.paper} A4 {pageCounts.paper === 1 ? 'Sheet' : 'Sheets'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Answer Key: {pageCounts.answerKey} {pageCounts.answerKey === 1 ? 'Sheet' : 'Sheets'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{selectedQuestions.length} Questions</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-900">{computedMarks} Marks</span>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label
                  className={`inline-flex items-center gap-2 font-medium ${
                    isPro ? 'cursor-pointer text-slate-700' : 'cursor-pointer text-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isPro && previewEditMode}
                    onChange={(e) => {
                      if (!isPro) {
                        showProLockedNotice('Click any text to edit');
                        return;
                      }
                      setPreviewEditMode(e.target.checked);
                    }}
                    className="accent-[#14532D] w-4 h-4 rounded"
                  />
                  <span>Click any text to edit</span>
                  {!isPro && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                      <Lock className="w-2.5 h-2.5" />
                      Pro
                    </span>
                  )}
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={includeAnswerKey}
                    onChange={(e) => setIncludeAnswerKey(e.target.checked)}
                    className="accent-[#14532D] w-4 h-4 rounded"
                  />
                  <span>Show Answer Key below paper</span>
                </label>

                {isPro && (
                  <label
                    className="inline-flex items-center gap-2 font-medium cursor-pointer text-slate-700"
                    title="Optional: show ParchaPro logo on top, watermark, and footer of the paper"
                  >
                    <input
                      type="checkbox"
                      checked={showAppLogo}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setShowAppLogo(next);
                        try {
                          window.localStorage.setItem('parchapro_show_app_logo', next ? '1' : '0');
                        } catch {
                          // ignore storage errors
                        }
                      }}
                      className="accent-[#14532D] w-4 h-4 rounded"
                    />
                    <span>Show App Logo</span>
                  </label>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={exporting !== null || selectedQuestions.length === 0}
                onClick={() => void handleDownloadPaperPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {exporting === 'paper' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPro ? (
                  <Download className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Download Paper PDF</span>
                {!isPro && (
                  <span className="text-[9px] uppercase font-bold px-1 py-0.5 rounded bg-white/20">
                    Pro
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={exporting !== null || selectedQuestions.length === 0}
                onClick={() => void handleDownloadAnswerKeyPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200/80 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {exporting === 'answer' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPro ? (
                  <KeyRound className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                )}
                <span>Download Answer Key PDF</span>
                {!isPro && (
                  <span className="text-[9px] uppercase font-bold px-1 py-0.5 rounded bg-amber-100 text-amber-800">
                    Pro
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={exporting !== null || selectedQuestions.length === 0}
                onClick={() => void handleWhatsAppShare()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#16A34A] rounded-md hover:bg-[#15803D] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {exporting === 'whatsapp' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPro ? (
                  <Share2 className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>WhatsApp Answer Key</span>
                {!isPro && (
                  <span className="text-[9px] uppercase font-bold px-1 py-0.5 rounded bg-white/20">
                    Pro
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={selectedQuestions.length === 0}
                onClick={() => void handleCopyAnswerKey()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {copiedAnswers ? (
                  <Check className="w-3.5 h-3.5 text-[#14532D]" />
                ) : isPro ? (
                  <Copy className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                )}
                <span>{copiedAnswers ? 'Copied' : 'Copy Key'}</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          </div>

          <PaperPreview
            ref={previewRef}
            branding={branding}
            title={paperTitle}
            className={selectedClassName}
            subjectName={selectedSubjectName}
            chapterNames={selectedChapterNames}
            examDate={examDate}
            timeAllowed={timeAllowed}
            totalMarks={computedMarks || targetTotalMarks}
            instructions={instructions}
            language={language}
            includeAnswerKey={includeAnswerKey}
            questions={selectedQuestions}
            attemptCounts={attemptCounts}
            questionTypes={questionTypes}
            hideAppBranding={isPro ? !showAppLogo : false}
            editMode={isPro && previewEditMode}
            onUpdateMeta={handleUpdateMeta}
            onUpdateQuestion={handleUpdateQuestion}
            onPageCountChange={handlePageCountChange}
          />
        </div>
      ) : (
        <div className="max-w-7xl space-y-6">
          {/* Plan Quota & School Switcher Strip */}
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold text-slate-900">
                Plan:{' '}
                <span className={plan === 'free' ? 'text-slate-700' : 'text-[#14532D]'}>
                  {plan === 'premium'
                    ? 'Premium (Rs 1,500/mo)'
                    : plan === 'basic'
                    ? 'Basic (Rs 300/mo)'
                    : 'Free (30-Day Trial)'}
                </span>
              </span>
              {plan !== 'free' && planStatus.daysLeft !== null && (
                <span className="text-slate-500 tabular-nums">
                  ({planStatus.daysLeft}d left)
                </span>
              )}
              {planStatus.isExpired && (
                <span className="text-red-700 font-semibold">
                  Previous plan expired — downgraded to Free
                </span>
              )}
              <span className={quota.allowed ? 'text-slate-600 tabular-nums' : 'text-red-700 font-semibold tabular-nums'}>
                Papers: {quota.usedLabel}
              </span>
              {!isPro && (
                <Link to="/plans" className="text-[#14532D] font-semibold underline">
                  {planStatus.isExpired ? 'Renew Plan' : 'Upgrade Plan'}
                </Link>
              )}
            </div>

            {schools.length > 1 && (
              <label className="inline-flex items-center gap-2 text-slate-600">
                <span className="font-medium whitespace-nowrap">Active School:</span>
                <select
                  value={activeSchoolKey}
                  onChange={(e) => setActiveSchoolKey(e.target.value)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                >
                  {schools.map((s) => {
                    const key = s.id || 'primary';
                    return (
                      <option key={key} value={key}>
                        {s.schoolName}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
          </div>

          {/* Paper Configuration Card */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">1. Paper Setup &amp; Syllabus</h2>
              <div className="text-xs text-slate-600 tabular-nums">
                Selected Marks: <strong className="text-slate-900">{computedMarks}</strong>
                {targetTotalMarks > 0 && ` / Target: ${targetTotalMarks}`}
              </div>
            </div>

            {loadingCatalog ? (
              <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading classes and curriculum...</span>
              </div>
            ) : classes.length === 0 ? (
              <div className="py-8 px-4 text-center border border-dashed border-slate-300 rounded-md">
                <p className="text-sm font-medium text-slate-800">
                  No classes have been added to the database yet.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {isAdmin
                    ? 'Open the Admin Panel to add Classes, Subjects, Chapters, and Question Bank items.'
                    : 'An administrator must configure Classes, Subjects, and Questions before building papers.'}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Paper Title
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={paperTitle}
                      onChange={(e) => setPaperTitle(e.target.value)}
                      placeholder="e.g., First Term Examination 2026"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Class</label>
                    <select
                      value={selectedClassId}
                      onChange={(e) => handleClassChange(e.target.value)}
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
                    <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                    <select
                      value={selectedSubjectId}
                      onChange={(e) => handleSubjectChange(e.target.value)}
                      disabled={!selectedClassId}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D] disabled:bg-slate-50"
                    >
                      <option value="">Select Subject</option>
                      {availableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Chapter Multi-Select */}
                {selectedSubjectId && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-medium text-slate-700">
                        Chapters (select one or multiple — leave empty for all chapters)
                      </label>
                      {availableChapters.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedChapterIds(
                              selectedChapterIds.length === availableChapters.length
                                ? []
                                : availableChapters.map((c) => c.id)
                            )
                          }
                          className="text-xs text-[#14532D] hover:underline"
                        >
                          {selectedChapterIds.length === availableChapters.length
                            ? 'Clear all'
                            : 'Select all'}
                        </button>
                      )}
                    </div>
                    {availableChapters.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">
                        No chapters added for this subject yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {availableChapters.map((ch) => {
                          const checked = selectedChapterIds.includes(ch.id);
                          return (
                            <label
                              key={ch.id}
                              className={`flex items-start gap-2.5 px-3 py-2 text-xs border rounded-md cursor-pointer transition-colors ${
                                checked
                                  ? 'border-[#14532D] bg-emerald-50/50 text-slate-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleChapter(ch.id)}
                                className="mt-0.5 accent-[#14532D] shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="font-semibold">Ch {ch.chapterNumber}:</span>{' '}
                                {ch.title}
                                {ch.titleUr && (
                                  <span dir="rtl" className="block font-urdu text-xs text-slate-600">
                                    {ch.titleUr}
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Paper Metadata */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Exam Date
                    </label>
                    <input
                      type="date"
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Time Allowed
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={timeAllowed}
                      onChange={(e) => setTimeAllowed(e.target.value)}
                      placeholder="2 Hours"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Target Marks
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={targetTotalMarks}
                      onChange={(e) => setTargetTotalMarks(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Paper Language
                    </label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as LanguageMode)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                    >
                      <option value="en">English</option>
                      <option value="ur">Urdu (RTL)</option>
                      <option value="bilingual">Bilingual (EN + UR)</option>
                    </select>
                  </div>
                </div>

                {/* General Instructions */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    General Instructions (printed below header)
                  </label>
                  <input
                    type="text"
                    maxLength={1200}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                </div>

                {/* Auto Generate Bar */}
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  {!selectedClassId || !selectedSubjectId ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3.5">
                      <p className="text-xs text-slate-600">
                        Select a <strong className="text-slate-800">Class</strong> and{' '}
                        <strong className="text-slate-800">Subject</strong> above to show matching
                        question types for that subject.
                      </p>
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Shuffle className="w-4 h-4" />
                        <span>Auto Generate Paper</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-700">
                          Question Types for{' '}
                          <strong className="text-[#14532D]">{selectedSubjectName}</strong> — set{' '}
                          <strong>Qty</strong> or section <strong>Marks</strong>:
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          {pinnedQuestionIds.length > 0 && (
                            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                              <input
                                type="checkbox"
                                checked={keepManualSelections}
                                onChange={(e) => setKeepManualSelections(e.target.checked)}
                                className="accent-[#14532D]"
                              />
                              <span>Keep my {pinnedQuestionIds.length} added/checked item(s)</span>
                            </label>
                          )}
                          <button
                            type="button"
                            onClick={handleMatchTargetMarks}
                            className="text-xs font-semibold text-[#14532D] hover:underline whitespace-nowrap"
                          >
                            Fill Qty for {targetTotalMarks || 50} Marks
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 flex-1">
                          {activeSubjectTypes.map((typeMeta) => {
                            const typeKey = typeMeta.key;
                            const poolForType = questionPool.filter((q) => q.type === typeKey);
                            const perMark = Math.max(
                              0.5,
                              Number(poolForType[0]?.marks) || typeMeta.defaultMarks || 1
                            );
                            return (
                              <div key={typeKey} className="space-y-1">
                                <label
                                  className="block text-[11px] font-medium text-slate-700 truncate"
                                  title={typeMeta.label}
                                >
                                  {typeMeta.short}{' '}
                                  <span className="text-slate-400 tabular-nums">
                                    ({poolCountsByType[typeKey] || 0})
                                  </span>
                                </label>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <div>
                                    <span className="block text-[9.5px] text-slate-400 leading-none mb-0.5">
                                      Qty
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      value={counts[typeKey] ?? 0}
                                      onChange={(e) =>
                                        setCounts((prev) => ({
                                          ...prev,
                                          [typeKey]: Math.max(
                                            0,
                                            Math.floor(Number(e.target.value) || 0)
                                          ),
                                        }))
                                      }
                                      placeholder="Qty"
                                      title="How many questions to pick (no limit)"
                                      aria-label={`${typeMeta.short} question count`}
                                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                                    />
                                  </div>
                                  <div>
                                    <span className="block text-[9.5px] text-slate-400 leading-none mb-0.5">
                                      Marks
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      step={0.5}
                                      value={sectionTargetMarks[typeKey] ?? ''}
                                      onChange={(e) => {
                                        const rawVal = e.target.value;
                                        setSectionTargetMarks((prev) => ({
                                          ...prev,
                                          [typeKey]: rawVal,
                                        }));
                                        const num = Number(rawVal);
                                        if (Number.isFinite(num) && num > 0) {
                                          const neededQty = Math.max(1, Math.ceil(num / perMark));
                                          setCounts((prev) => {
                                            const cur = prev[typeKey] ?? 0;
                                            if (cur === 0 || cur * perMark < num) {
                                              return { ...prev, [typeKey]: neededQty };
                                            }
                                            return prev;
                                          });
                                        }
                                      }}
                                      placeholder="Marks"
                                      title="Enter section marks (auto-adjusts Qty or Any X choice)"
                                      aria-label={`${typeMeta.short} target marks`}
                                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md tabular-nums bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#14532D]"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          disabled={loadingQuestions || generatingPaper}
                          onClick={() => void handleAutoGenerate()}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {generatingPaper ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Shuffle className="w-4 h-4" />
                          )}
                          <span>
                            {generatingPaper
                              ? 'Generating...'
                              : previousGeneratedIds.length > 0
                              ? 'Regenerate Fresh Paper'
                              : 'Auto Generate Paper'}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Selected Paper Questions (Reorder / Swap / Remove) */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  2. Selected Paper Questions ({selectedQuestions.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reorder, swap with another bank item, adjust marks, or remove before saving/printing.
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeAnswerKey}
                    onChange={(e) => setIncludeAnswerKey(e.target.checked)}
                    className="accent-[#14532D]"
                  />
                  <span>Answer Key</span>
                </label>
                {selectedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQuestions([]);
                      setPinnedQuestionIds([]);
                      setPreviousGeneratedIds([]);
                      setAttemptCounts({});
                    }}
                    className="text-red-700 hover:underline whitespace-nowrap"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {selectedQuestions.length > 0 &&
              activeSubjectTypes.some((t) => (selectedCountsByType[t.key] || 0) >= 1) && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-2.5">
                  <p className="text-[11px] font-semibold text-slate-700">
                    Section Marks &amp; Choice Calculator — type section <strong>Marks</strong> (e.g. 10 for Short) and <strong>Any X</strong> sets automatically, or type any number directly (no limit).
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {activeSubjectTypes
                      .filter((t) => (selectedCountsByType[t.key] || 0) >= 1)
                      .map((typeMeta) => {
                        const typeKey = typeMeta.key;
                        const secItems = selectedQuestions.filter((q) => q.type === typeKey);
                        const totalInSec = secItems.length;
                        const perMark = Number(secItems[0]?.marks) || 1;
                        const currentAttempt =
                          attemptCounts[typeKey] && attemptCounts[typeKey]! < totalInSec
                            ? attemptCounts[typeKey]!
                            : undefined;
                        const effectiveAttempt = currentAttempt ?? totalInSec;
                        const sectionMarksNow =
                          Math.round(
                            secItems
                              .slice(0, effectiveAttempt)
                              .reduce((sum, q) => sum + (Number(q.marks) || 0), 0) * 100
                          ) / 100;

                        return (
                          <div
                            key={typeKey}
                            className="bg-white border border-slate-300 rounded-md px-3 py-2 space-y-1.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 truncate">
                                {typeMeta.short} ({totalInSec})
                              </span>
                              <span className="text-[11px] font-semibold text-[#14532D] tabular-nums shrink-0">
                                {currentAttempt ? `Any ${currentAttempt}` : `All ${totalInSec}`} · {sectionMarksNow}m
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                                <span>Target Marks</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.5}
                                  value={sectionTargetMarks[typeKey] ?? ''}
                                  placeholder={String(sectionMarksNow)}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setSectionTargetMarks((prev) => ({
                                      ...prev,
                                      [typeKey]: raw,
                                    }));
                                    const num = Number(raw);
                                    if (!raw.trim() || !Number.isFinite(num) || num <= 0) {
                                      setAttemptCounts((prev) => {
                                        const next = { ...prev };
                                        delete next[typeKey];
                                        return next;
                                      });
                                      return;
                                    }
                                    const derived = Math.max(
                                      1,
                                      Math.min(totalInSec, Math.round(num / perMark))
                                    );
                                    setAttemptCounts((prev) => {
                                      const next = { ...prev };
                                      if (derived >= totalInSec) {
                                        delete next[typeKey];
                                      } else {
                                        next[typeKey] = derived;
                                      }
                                      return next;
                                    });
                                  }}
                                  className="px-2 py-1 text-xs text-slate-900 border border-slate-300 rounded tabular-nums focus:outline-none focus:border-[#14532D]"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                                <span>Attempt (Any)</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={currentAttempt ?? ''}
                                  placeholder={`All (${totalInSec})`}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const val = Math.floor(Number(raw));
                                    setAttemptCounts((prev) => {
                                      const next = { ...prev };
                                      if (!raw.trim() || !Number.isFinite(val) || val < 1 || val >= totalInSec) {
                                        delete next[typeKey];
                                      } else {
                                        next[typeKey] = val;
                                      }
                                      return next;
                                    });
                                  }}
                                  className="px-2 py-1 text-xs font-semibold text-[#14532D] border border-slate-300 rounded tabular-nums focus:outline-none focus:border-[#14532D]"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

            {selectedQuestions.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No questions selected yet. Use Auto Generate above or check questions in the Question Bank below.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {selectedQuestions.map((q, idx) => (
                  <div
                    key={`${q.id}-${idx}`}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums w-6 pt-0.5 shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs text-slate-500">
                          {getQuestionTypeMeta(questionTypes, q.type).label}
                          <span aria-hidden="true"> · </span>
                          {q.language === 'ur' ? 'Urdu' : q.language === 'bilingual' ? 'Bilingual' : 'English'}
                        </div>
                        <BilingualText
                          text={q.questionText}
                          textUr={q.questionTextUr}
                          language={q.language}
                          className="text-sm text-slate-900"
                          urduClassName="text-base text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pl-9 sm:pl-0">
                      <div className="flex items-center gap-1 mr-1">
                        <input
                          type="number"
                          min={0.5}
                          max={100}
                          step={0.5}
                          value={q.marks}
                          onChange={(e) => updateQuestionMarks(idx, Number(e.target.value))}
                          className="w-16 px-2 py-1 text-xs text-right border border-slate-300 rounded tabular-nums"
                          aria-label="Question marks"
                        />
                        <span className="text-[11px] text-slate-500">m</span>
                      </div>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveQuestion(idx, -1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                        title="Move up"
                        aria-label="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === selectedQuestions.length - 1}
                        onClick={() => moveQuestion(idx, 1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                        title="Move down"
                        aria-label="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => swapQuestion(idx)}
                        className="p-1.5 text-slate-600 hover:bg-emerald-50 hover:text-[#14532D] rounded"
                        title="Swap with another matching question"
                        aria-label="Swap question"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQuestion(idx)}
                        className="p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 rounded"
                        title="Remove question"
                        aria-label="Remove question"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Matching Database Question Bank Browser */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  3. Matching Questions from Database ({filteredPool.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manually check or uncheck questions, or add a custom question saved straight to your bank.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={chapters.length === 0}
                  onClick={() => {
                    if (!isPro) {
                      showProLockedNotice('Scan Image to Paper');
                      return;
                    }
                    setImageModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {isPro ? <Camera className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>Scan Image to Paper</span>
                  {!isPro && (
                    <span className="text-[9px] uppercase font-bold px-1 py-0.5 rounded bg-white/20">
                      Pro
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={classes.length === 0}
                  onClick={() => setCustomModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Custom Question</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                {[
                  { k: 'all' as const, label: 'All' },
                  ...(selectedClassId && selectedSubjectId
                    ? activeSubjectTypes.map((t) => ({ k: t.key, label: t.short }))
                    : []),
                ].map((tab) => (
                  <button
                    key={tab.k}
                    type="button"
                    onClick={() => setBankTypeFilter(tab.k)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      bankTypeFilter === tab.k
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Filter questions..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>

            {!selectedClassId || !selectedSubjectId ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Select a Class and Subject above to load matching questions from the database.
              </p>
            ) : loadingQuestions ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Fetching questions...</span>
              </div>
            ) : filteredPool.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No matching questions found for this selection.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 max-h-[520px] overflow-y-auto pr-1">
                {filteredPool.map((q) => {
                  const isSelected = selectedIdsSet.has(q.id);
                  const ch = chapters.find((c) => c.id === q.chapterId);
                  return (
                    <label
                      key={q.id}
                      className={`py-3 px-2 flex items-start gap-3 cursor-pointer transition-colors hover:bg-slate-50 ${
                        isSelected ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleQuestionSelection(q)}
                        className="mt-1 accent-[#14532D] w-4 h-4 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs text-slate-500">
                          {getQuestionTypeMeta(questionTypes, q.type).short}
                          {ch && (
                            <>
                              <span aria-hidden="true"> · </span>
                              Ch {ch.chapterNumber}
                            </>
                          )}
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{q.marks}m</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{q.difficulty}</span>
                          {q.visibility === 'private' && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-[#14532D] font-medium">Custom</span>
                            </>
                          )}
                        </div>
                        <BilingualText
                          text={q.questionText}
                          textUr={q.questionTextUr}
                          language={q.language}
                          className="text-sm text-slate-900"
                          urduClassName="text-base text-slate-900"
                        />
                        {q.type === 'mcq' && q.options && q.options.length > 0 && (
                          <div
                            dir={q.language === 'ur' ? 'rtl' : 'ltr'}
                            className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 pt-0.5"
                          >
                            {q.options.map((opt, idx) => (
                              <span
                                key={idx}
                                className={
                                  idx === q.correctOptionIndex
                                    ? 'font-semibold text-[#14532D]'
                                    : ''
                                }
                              >
                                ({['A', 'B', 'C', 'D'][idx]}) {opt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <QuestionFormModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        onSave={handleSaveCustomQuestion}
        classes={classes}
        subjects={subjects}
        chapters={chapters}
        questionTypes={questionTypes}
        defaultClassId={selectedClassId}
        defaultSubjectId={selectedSubjectId}
        defaultChapterId={selectedChapterIds[0] || ''}
        allowVisibilityToggle={isAdmin}
        defaultVisibility={isAdmin ? 'shared' : 'private'}
        modalTitle="Add Custom Question"
      />

      <ImageQuestionExtractorModal
        open={isPro && imageModalOpen}
        onClose={() => setImageModalOpen(false)}
        onCommit={handleImageExtractCommit}
        classes={classes}
        subjects={subjects}
        chapters={chapters}
        questionTypes={questionTypes}
        defaultClassId={selectedClassId}
        defaultSubjectId={selectedSubjectId}
        defaultChapterId={selectedChapterIds[0] || ''}
        allowVisibilityToggle={isAdmin}
        defaultVisibility={isAdmin ? 'shared' : 'private'}
        commitLabel="Save & Add to Paper"
      />
    </Layout>
  );
}
