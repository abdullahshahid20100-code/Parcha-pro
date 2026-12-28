import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertTriangle,
  Bell,
  Camera,
  Check,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { AdminPasscodeGate } from '../components/AdminPasscodeGate.tsx';
import { ImageQuestionExtractorModal } from '../components/ImageQuestionExtractorModal.tsx';
import { Layout } from '../components/Layout.tsx';
import { QuestionFormModal } from '../components/QuestionFormModal.tsx';
import { BilingualText } from '../components/UrduText.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  bulkImportQuestions,
  clearAllUserDevices,
  clearSharedAiKey,
  createChapter,
  createClass,
  createQuestion,
  createSubject,
  deleteChapter,
  deleteClass,
  deleteModerationAlert,
  deleteQuestion,
  deleteQuestionType,
  deleteSubject,
  getSharedAiSettingsMeta,
  listAllSchoolBranding,
  listAllUserUsage,
  listChapters,
  listClasses,
  listModerationAlerts,
  listProfiles,
  listQuestions,
  listQuestionTypes,
  listSubjects,
  listUserDevices,
  markAllModerationAlertsRead,
  saveQuestionType,
  saveSharedAiKey,
  setModerationAlertRead,
  setUserPlan,
  subscribeModerationAlerts,
  updateChapter,
  updateClass,
  updateQuestion,
  updateSubject,
  type QuestionInput,
} from '../lib/dataService.ts';
import { GEMINI_SCANNER_MODEL } from '../lib/geminiScanner.ts';
import { isUrduScript } from '../lib/studyChatbot.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import { isValidLogoSrc } from '../lib/imageUtils.ts';
import {
  evaluatePaperQuota,
  getPlanStatus,
  getTimestampMillis,
  PLANS,
  resolveUserPlan,
} from '../lib/plans.ts';
import {
  DEFAULT_QUESTION_TYPES,
  getQuestionTypeMeta,
  mergeQuestionTypes,
  PRESET_QUESTION_TYPES,
  resolveImportTypeKey,
  slugifyQuestionTypeKey,
  type PresetQuestionTypeTemplate,
} from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  CustomQuestionType,
  DifficultyLevel,
  LanguageMode,
  ModerationAlert,
  Question,
  QuestionType,
  SchoolBranding,
  Subject,
  TypeLanguageScope,
  UserPlan,
  UserProfile,
  UserUsage,
} from '../types/index.ts';

type AdminTab = 'curriculum' | 'types' | 'questions' | 'import' | 'users' | 'alerts' | 'ai';

function formatFirestoreDate(value?: { toDate?: () => Date }): string {
  if (!value || typeof value.toDate !== 'function') return '—';
  try {
    return value.toDate().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

interface ParsedImportRow {
  rowNum: number;
  valid: boolean;
  error?: string;
  input?: QuestionInput;
  summary: string;
}

const VALID_LANGS = new Set<LanguageMode>(['en', 'ur', 'bilingual']);
const VALID_DIFFS = new Set<DifficultyLevel>(['easy', 'medium', 'hard']);

export function AdminPage() {
  return (
    <AdminPasscodeGate>
      {(lockAdmin) => <AdminPanelInner lockAdmin={lockAdmin} />}
    </AdminPasscodeGate>
  );
}

function AdminPanelInner({ lockAdmin }: { lockAdmin: () => void }) {
  const { user, isAdmin, refreshQuestionTypes } = useAuth();
  const [tab, setTab] = useState<AdminTab>('curriculum');

  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [customTypeDocs, setCustomTypeDocs] = useState<CustomQuestionType[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [brandings, setBrandings] = useState<SchoolBranding[]>([]);
  const [usages, setUsages] = useState<UserUsage[]>([]);
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  const [resettingDevicesUid, setResettingDevicesUid] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshingUsers, setRefreshingUsers] = useState(false);
  const [updatingPlanUid, setUpdatingPlanUid] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<ModerationAlert[]>([]);
  const [alertFilter, setAlertFilter] = useState<'all' | 'unread'>('all');
  const [refreshingAlerts, setRefreshingAlerts] = useState(false);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [aiKeyMeta, setAiKeyMeta] = useState<{
    configured: boolean;
    maskedKey: string;
    model: string;
    updatedAt?: { toDate?: () => Date };
  }>({ configured: false, maskedKey: '', model: '' });
  const [loadingAiMeta, setLoadingAiMeta] = useState(false);
  const [aiKeyDraft, setAiKeyDraft] = useState('');
  const [showAiKey, setShowAiKey] = useState(false);
  const [savingAiKey, setSavingAiKey] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Class form
  const [className, setClassName] = useState('');
  const [classCode, setClassCode] = useState('');
  const [classOrder, setClassOrder] = useState(1);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);

  // Subject form
  const [subjClassId, setSubjClassId] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjLang, setSubjLang] = useState<LanguageMode>('en');
  const [subjOrder, setSubjOrder] = useState(1);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);

  // Chapter form
  const [chapClassId, setChapClassId] = useState('');
  const [chapSubjId, setChapSubjId] = useState('');
  const [chapNumber, setChapNumber] = useState(1);
  const [chapTitle, setChapTitle] = useState('');
  const [chapTitleUr, setChapTitleUr] = useState('');
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);

  // Question Bank filters + modal
  const [qFilterClass, setQFilterClass] = useState('');
  const [qFilterSubj, setQFilterSubj] = useState('');
  const [qFilterType, setQFilterType] = useState<'all' | QuestionType>('all');
  const [qSearch, setQSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);

  // Custom Question Type / Section form
  const [editingTypeKey, setEditingTypeKey] = useState<string | null>(null);
  const [typeKeyInput, setTypeKeyInput] = useState('');
  const [typeLabel, setTypeLabel] = useState('');
  const [typeLabelUr, setTypeLabelUr] = useState('');
  const [typeShort, setTypeShort] = useState('');
  const [typeHeading, setTypeHeading] = useState('');
  const [typeHeadingUr, setTypeHeadingUr] = useState('');
  const [typeLangScope, setTypeLangScope] = useState<TypeLanguageScope>('all');
  const [typeSubjectKeywords, setTypeSubjectKeywords] = useState('');
  const [typeDefaultMarks, setTypeDefaultMarks] = useState<number>(2);
  const [typeOrder, setTypeOrder] = useState<number>(60);
  const [typeActive, setTypeActive] = useState(true);
  const [savingType, setSavingType] = useState(false);

  const mergedQuestionTypes = useMemo(
    () => mergeQuestionTypes(customTypeDocs),
    [customTypeDocs]
  );

  // Bulk import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importClassId, setImportClassId] = useState('');
  const [importSubjectId, setImportSubjectId] = useState('');
  const [importChapterId, setImportChapterId] = useState('');
  const [importRawText, setImportRawText] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [cls, sub, chap, qTypes, qs, profs, brands, usageList] = await Promise.all([
        listClasses(true),
        listSubjects(undefined, true),
        listChapters(undefined, true),
        listQuestionTypes(true).catch(() => []),
        listQuestions(user.uid, isAdmin),
        isAdmin ? listProfiles() : Promise.resolve([]),
        isAdmin ? listAllSchoolBranding() : Promise.resolve([]),
        isAdmin ? listAllUserUsage().catch(() => []) : Promise.resolve([]),
      ]);
      setClasses(cls);
      setSubjects(sub);
      setChapters(chap);
      setCustomTypeDocs(qTypes);
      setQuestions(qs);
      setProfiles(profs);
      setBrandings(brands);
      setUsages(usageList);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin]);

  const loadDeviceCountsForProfiles = useCallback(async (profileList: UserProfile[]) => {
    const uids = profileList.map((p) => p.uid).filter(Boolean).slice(0, 100);
    if (uids.length === 0) return;
    const entries = await Promise.all(
      uids.map(async (uid) => {
        try {
          const list = await listUserDevices(uid);
          return [uid, list.length] as const;
        } catch {
          return [uid, 0] as const;
        }
      })
    );
    setDeviceCounts(Object.fromEntries(entries));
  }, []);

  const handleRefreshUsers = async () => {
    if (!isAdmin) return;
    setRefreshingUsers(true);
    setNotice(null);
    try {
      const [profs, brands, usageList] = await Promise.all([
        listProfiles(),
        listAllSchoolBranding(),
        listAllUserUsage().catch(() => []),
      ]);
      setProfiles(profs);
      setBrandings(brands);
      setUsages(usageList);
      await loadDeviceCountsForProfiles(profs);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setRefreshingUsers(false);
    }
  };

  const handleResetUserDevices = async (targetProfile: UserProfile) => {
    if (!isAdmin) return;
    setResettingDevicesUid(targetProfile.uid);
    setNotice(null);
    try {
      const removed = await clearAllUserDevices(targetProfile.uid);
      setDeviceCounts((prev) => ({ ...prev, [targetProfile.uid]: 0 }));
      setNotice({
        tone: 'success',
        text: `Cleared ${removed} active device(s) for ${targetProfile.displayName || targetProfile.email}.`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setResettingDevicesUid(null);
    }
  };

  const handleChangeUserPlan = async (
    targetProfile: UserProfile,
    nextPlan: UserPlan,
    options?: { baseExpiresAtMs?: number | null; isRenew?: boolean }
  ) => {
    if (!isAdmin || targetProfile.role === 'admin') return;
    setUpdatingPlanUid(targetProfile.uid);
    setNotice(null);
    try {
      const result = await setUserPlan(targetProfile.uid, nextPlan, {
        baseExpiresAtMs: options?.baseExpiresAtMs,
      });
      setProfiles((prev) =>
        prev.map((p) =>
          p.uid === targetProfile.uid
            ? {
                ...p,
                plan: nextPlan,
                isPro: nextPlan !== 'free',
                planExpiresAt: result.planExpiresAt,
              }
            : p
        )
      );
      const label =
        nextPlan === 'premium'
          ? 'Premium (Rs 1,500/mo)'
          : nextPlan === 'basic'
          ? 'Basic (Rs 300/mo)'
          : 'Free';
      setNotice({
        tone: 'success',
        text: options?.isRenew
          ? `Renewed ${label} for +30 days for ${targetProfile.displayName || targetProfile.email}.`
          : nextPlan === 'free'
          ? `${targetProfile.displayName || targetProfile.email} moved to Free.`
          : `${targetProfile.displayName || targetProfile.email} activated on ${label} for 30 days.`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setUpdatingPlanUid(null);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!isAdmin || !user?.uid) {
      setAlerts([]);
      return;
    }
    const unsub = subscribeModerationAlerts(
      (list) => setAlerts(list),
      () => {
        // rules may not be deployed yet
      }
    );
    return unsub;
  }, [isAdmin, user?.uid]);

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.isRead).length,
    [alerts]
  );

  const visibleAlerts = useMemo(
    () => (alertFilter === 'unread' ? alerts.filter((a) => !a.isRead) : alerts),
    [alerts, alertFilter]
  );

  const handleRefreshAlerts = async () => {
    if (!isAdmin) return;
    setRefreshingAlerts(true);
    try {
      const list = await listModerationAlerts();
      setAlerts(list);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setRefreshingAlerts(false);
    }
  };

  const handleToggleAlertRead = async (alert: ModerationAlert) => {
    setBusyAlertId(alert.id);
    try {
      await setModerationAlertRead(alert.id, !alert.isRead);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleMarkAllAlertsRead = async () => {
    const unreadIds = alerts.filter((a) => !a.isRead).map((a) => a.id);
    if (unreadIds.length === 0) return;
    setBusyAlertId('all');
    try {
      await markAllModerationAlertsRead(unreadIds);
      setNotice({ tone: 'success', text: `Marked ${unreadIds.length} alert(s) as read.` });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleDeleteAlert = async (alertId: string) => {
    setBusyAlertId(alertId);
    try {
      await deleteModerationAlert(alertId);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyAlertId(null);
    }
  };

  const loadAiSettingsMeta = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAiMeta(true);
    try {
      const meta = await getSharedAiSettingsMeta();
      setAiKeyMeta(meta);
    } finally {
      setLoadingAiMeta(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin && user?.uid) {
      void loadAiSettingsMeta();
    }
  }, [isAdmin, user?.uid, loadAiSettingsMeta]);

  const handleSaveSharedAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !isAdmin) return;
    setNotice(null);
    setSavingAiKey(true);
    try {
      await saveSharedAiKey(user.uid, aiKeyDraft, GEMINI_SCANNER_MODEL);
      setAiKeyDraft('');
      setShowAiKey(false);
      await loadAiSettingsMeta();
      setNotice({
        tone: 'success',
        text: 'Shared Gemini API key saved! SparkAI and Image Scanner now work for ALL signed-in users across all devices.',
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSavingAiKey(false);
    }
  };

  const handleClearSharedAiKey = async () => {
    if (!isAdmin) return;
    setNotice(null);
    setSavingAiKey(true);
    try {
      await clearSharedAiKey();
      setAiKeyDraft('');
      setAiKeyMeta({ configured: false, maskedKey: '', model: '' });
      setNotice({ tone: 'success', text: 'Shared Gemini API key cleared.' });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSavingAiKey(false);
    }
  };

  useEffect(() => {
    if (tab === 'users' && isAdmin && profiles.length > 0 && Object.keys(deviceCounts).length === 0) {
      void loadDeviceCountsForProfiles(profiles);
    }
  }, [tab, isAdmin, profiles, deviceCounts, loadDeviceCountsForProfiles]);

  // Class CRUD handlers
  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !className.trim()) return;
    setNotice(null);
    try {
      if (editingClassId) {
        await updateClass(editingClassId, {
          name: className,
          code: classCode,
          orderIndex: classOrder,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Class updated.' });
      } else {
        await createClass(user.uid, {
          name: className,
          code: classCode,
          orderIndex: classOrder,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Class added.' });
      }
      setClassName('');
      setClassCode('');
      setClassOrder(classes.length + 2);
      setEditingClassId(null);
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  const handleDeleteClass = async (cls: AcademicClass) => {
    try {
      await deleteClass(cls.id);
      setNotice({ tone: 'success', text: `Deleted class "${cls.name}".` });
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  // Subject CRUD handlers
  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !subjClassId || !subjName.trim()) return;
    setNotice(null);
    try {
      if (editingSubjectId) {
        await updateSubject(editingSubjectId, {
          classId: subjClassId,
          name: subjName,
          language: subjLang,
          orderIndex: subjOrder,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Subject updated.' });
      } else {
        await createSubject(user.uid, {
          classId: subjClassId,
          name: subjName,
          language: subjLang,
          orderIndex: subjOrder,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Subject added.' });
      }
      setSubjName('');
      setEditingSubjectId(null);
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  const handleDeleteSubject = async (subj: Subject) => {
    try {
      await deleteSubject(subj.id);
      setNotice({ tone: 'success', text: `Deleted subject "${subj.name}".` });
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  // Chapter CRUD handlers
  const handleSaveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !chapClassId || !chapSubjId || !chapTitle.trim()) return;
    setNotice(null);
    try {
      if (editingChapterId) {
        await updateChapter(editingChapterId, {
          classId: chapClassId,
          subjectId: chapSubjId,
          chapterNumber: chapNumber,
          title: chapTitle,
          titleUr: chapTitleUr,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Chapter updated.' });
      } else {
        await createChapter(user.uid, {
          classId: chapClassId,
          subjectId: chapSubjId,
          chapterNumber: chapNumber,
          title: chapTitle,
          titleUr: chapTitleUr,
          isActive: true,
        });
        setNotice({ tone: 'success', text: 'Chapter added.' });
      }
      setChapTitle('');
      setChapTitleUr('');
      setChapNumber((n) => n + 1);
      setEditingChapterId(null);
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  const handleDeleteChapter = async (ch: Chapter) => {
    try {
      await deleteChapter(ch.id);
      setNotice({ tone: 'success', text: `Deleted chapter "${ch.title}".` });
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  // Question Bank CRUD
  const handleSaveQuestion = async (input: QuestionInput, existingId?: string) => {
    if (!user) return;
    if (existingId) {
      await updateQuestion(existingId, input);
      setNotice({ tone: 'success', text: 'Question updated.' });
    } else {
      await createQuestion(user.uid, { ...input, visibility: input.visibility || 'shared' });
      setNotice({ tone: 'success', text: 'Question added to bank.' });
    }
    await loadAll();
  };

  const handleDeleteQuestion = async (q: Question) => {
    try {
      await deleteQuestion(q.id);
      setQuestions((prev) => prev.filter((item) => item.id !== q.id));
      setNotice({ tone: 'success', text: 'Question deleted.' });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  // Custom Question Type CRUD handlers
  const resetTypeForm = () => {
    setEditingTypeKey(null);
    setTypeKeyInput('');
    setTypeLabel('');
    setTypeLabelUr('');
    setTypeShort('');
    setTypeHeading('');
    setTypeHeadingUr('');
    setTypeLangScope('all');
    setTypeSubjectKeywords('');
    setTypeDefaultMarks(2);
    setTypeOrder(60);
    setTypeActive(true);
  };

  const applyPresetType = (preset: PresetQuestionTypeTemplate) => {
    setEditingTypeKey(null);
    setTypeKeyInput(preset.key);
    setTypeLabel(preset.label);
    setTypeLabelUr(preset.labelUr);
    setTypeShort(preset.short);
    setTypeHeading(preset.paperHeading);
    setTypeHeadingUr(preset.paperHeadingUr);
    setTypeLangScope(preset.languageScope);
    setTypeSubjectKeywords(preset.subjectKeywords);
    setTypeDefaultMarks(preset.defaultMarks);
    setTypeOrder(preset.orderIndex);
    setTypeActive(true);
  };

  const startEditType = (t: CustomQuestionType) => {
    setEditingTypeKey(t.key);
    setTypeKeyInput(t.key);
    setTypeLabel(t.label);
    setTypeLabelUr(t.labelUr || '');
    setTypeShort(t.short);
    setTypeHeading(t.paperHeading || '');
    setTypeHeadingUr(t.paperHeadingUr || '');
    setTypeLangScope(t.languageScope || 'all');
    setTypeSubjectKeywords(t.subjectKeywords || '');
    setTypeDefaultMarks(t.defaultMarks || 2);
    setTypeOrder(t.orderIndex ?? 60);
    setTypeActive(t.isActive !== false);
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !typeLabel.trim()) return;
    const derivedKey = editingTypeKey || slugifyQuestionTypeKey(typeKeyInput || typeLabel);
    if (!derivedKey || derivedKey.length < 2) {
      setNotice({
        tone: 'error',
        text: 'Please provide an English label or slug key (at least 2 characters).',
      });
      return;
    }
    setSavingType(true);
    setNotice(null);
    try {
      await saveQuestionType(user.uid, {
        key: derivedKey,
        label: typeLabel,
        labelUr: typeLabelUr,
        short: typeShort || typeLabel.slice(0, 20),
        paperHeading: typeHeading || typeLabel,
        paperHeadingUr: typeHeadingUr || typeLabelUr,
        languageScope: typeLangScope,
        subjectKeywords: typeSubjectKeywords,
        defaultMarks: typeDefaultMarks,
        orderIndex: typeOrder,
        isActive: typeActive,
      });
      setNotice({
        tone: 'success',
        text: editingTypeKey
          ? `Updated type "${typeLabel}".`
          : `Added new question type "${typeLabel}".`,
      });
      resetTypeForm();
      await Promise.all([loadAll(), refreshQuestionTypes()]);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSavingType(false);
    }
  };

  const handleDeleteType = async (t: CustomQuestionType) => {
    try {
      await deleteQuestionType(t.key);
      setNotice({
        tone: 'success',
        text: t.isBuiltin
          ? `Restored "${t.label}" to default settings.`
          : `Deleted custom type "${t.label}".`,
      });
      if (editingTypeKey === t.key) resetTypeForm();
      await Promise.all([loadAll(), refreshQuestionTypes()]);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  // Bulk Import parsing (CSV or JSON)
  const validateRawRecords = (records: Record<string, unknown>[]): ParsedImportRow[] => {
    return records.map((raw, i) => {
      const rowNum = i + 1;
      const rawTypeStr = String(raw.type || 'mcq').trim();
      const resolvedType = resolveImportTypeKey(rawTypeStr, mergedQuestionTypes);
      const type = resolvedType || (rawTypeStr.toLowerCase() as QuestionType);
      const typeMeta = getQuestionTypeMeta(mergedQuestionTypes, type);
      const language = String(raw.language || 'en').trim().toLowerCase() as LanguageMode;
      const difficulty = String(raw.difficulty || 'medium').trim().toLowerCase() as DifficultyLevel;
      const questionText = String(raw.questionText ?? raw.question_text ?? '').trim();
      const questionTextUr = String(raw.questionTextUr ?? raw.question_text_ur ?? '').trim();
      const answerText = String(raw.answerText ?? raw.answer_text ?? '').trim();
      const marks = Number(raw.marks ?? typeMeta.defaultMarks ?? 2);
      const classId = String(raw.classId ?? raw.class_id ?? importClassId).trim();
      const subjectId = String(raw.subjectId ?? raw.subject_id ?? importSubjectId).trim();
      const chapterId = String(raw.chapterId ?? raw.chapter_id ?? importChapterId).trim();

      let options: string[] = [];
      if (Array.isArray(raw.options)) {
        options = raw.options.map((o) => String(o ?? '').trim()).slice(0, 4);
      } else {
        options = [
          String(raw.option_a ?? raw.optionA ?? '').trim(),
          String(raw.option_b ?? raw.optionB ?? '').trim(),
          String(raw.option_c ?? raw.optionC ?? '').trim(),
          String(raw.option_d ?? raw.optionD ?? '').trim(),
        ].filter((_, idx) =>
          Boolean(raw.option_a || raw.optionA || raw.option_b || raw.optionB || idx < 4)
        );
      }

      const correctIdxRaw = raw.correctOptionIndex ?? raw.correct_option_index ?? raw.correct;
      let correctOptionIndex = 0;
      if (typeof correctIdxRaw === 'string' && /^[a-dA-D]$/.test(correctIdxRaw.trim())) {
        correctOptionIndex = ['A', 'B', 'C', 'D'].indexOf(correctIdxRaw.trim().toUpperCase());
      } else if (correctIdxRaw !== undefined && correctIdxRaw !== '') {
        correctOptionIndex = Math.min(3, Math.max(0, Number(correctIdxRaw) || 0));
      }

      const summary = (questionText || questionTextUr).slice(0, 80) || '(Empty question)';

      if (!resolvedType) {
        return { rowNum, valid: false, error: `Invalid type "${rawTypeStr}"`, summary };
      }
      if (!VALID_LANGS.has(language)) {
        return { rowNum, valid: false, error: `Invalid language "${language}"`, summary };
      }
      if (!VALID_DIFFS.has(difficulty)) {
        return { rowNum, valid: false, error: `Invalid difficulty "${difficulty}"`, summary };
      }
      if (!classId || !subjectId || !chapterId) {
        return {
          rowNum,
          valid: false,
          error: 'Missing Class, Subject, or Chapter selection',
          summary,
        };
      }
      if (!questionText && !questionTextUr) {
        return { rowNum, valid: false, error: 'Question text is empty', summary };
      }
      if (type === 'mcq' && (options.length < 4 || options.some((o) => !o))) {
        return { rowNum, valid: false, error: 'MCQs require all 4 options', summary };
      }

      return {
        rowNum,
        valid: true,
        summary,
        input: {
          classId,
          subjectId,
          chapterId,
          type,
          language,
          questionText: questionText || questionTextUr,
          questionTextUr,
          options: type === 'mcq' ? options.slice(0, 4) : [],
          correctOptionIndex: type === 'mcq' ? correctOptionIndex : undefined,
          answerText,
          marks: Math.max(0.5, isNaN(marks) ? 1 : marks),
          difficulty,
          visibility: 'shared',
        },
      };
    });
  };

  const handleParseImport = (raw: string, hint?: 'csv' | 'json') => {
    setImportRawText(raw);
    setNotice(null);
    const trimmed = raw.trim();
    if (!trimmed) {
      setParsedRows([]);
      return;
    }
    if (hint === 'json' || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed)) {
          setNotice({ tone: 'error', text: 'JSON must be an array of question objects.' });
          setParsedRows([]);
          return;
        }
        setParsedRows(validateRawRecords(parsed as Record<string, unknown>[]));
      } catch (err) {
        setNotice({
          tone: 'error',
          text: `Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
        });
        setParsedRows([]);
      }
    } else {
      const result = Papa.parse<Record<string, unknown>>(trimmed, {
        header: true,
        skipEmptyLines: true,
      });
      if (result.errors.length > 0 && result.data.length === 0) {
        setNotice({ tone: 'error', text: `CSV error: ${result.errors[0].message}` });
        setParsedRows([]);
        return;
      }
      setParsedRows(validateRawRecords(result.data));
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const hint = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
    handleParseImport(text, hint);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCommitImport = async () => {
    if (!user) return;
    const validItems = parsedRows.filter((r) => r.valid && r.input).map((r) => r.input!);
    if (validItems.length === 0) {
      setNotice({ tone: 'error', text: 'No valid rows to import.' });
      return;
    }
    setImporting(true);
    setNotice(null);
    try {
      const res = await bulkImportQuestions(user.uid, validItems);
      setNotice({
        tone: res.failed > 0 ? 'error' : 'success',
        text: `Imported ${res.imported} question(s)${res.failed > 0 ? `, ${res.failed} failed` : ''}.`,
      });
      if (res.imported > 0) {
        setParsedRows([]);
        setImportRawText('');
        await loadAll();
      }
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setImporting(false);
    }
  };

  const downloadTemplate = (format: 'csv' | 'json') => {
    const sample = [
      {
        type: 'mcq',
        language: 'en',
        questionText: 'What is the SI unit of force?',
        questionTextUr: 'قوت کی بین الاقوامی اکائی کیا ہے؟',
        option_a: 'Joule',
        option_b: 'Newton',
        option_c: 'Watt',
        option_d: 'Pascal',
        correct: 'B',
        answerText: '',
        marks: 1,
        difficulty: 'easy',
      },
      {
        type: 'grammar_ur',
        language: 'ur',
        questionText: '',
        questionTextUr: 'درج ذیل الفاظ کے مترادف لکھیں: خوشی، بہادر۔',
        option_a: '',
        option_b: '',
        option_c: '',
        option_d: '',
        correct: '',
        answerText: 'مسرت، دلیر',
        marks: 2,
        difficulty: 'medium',
      },
    ];
    const content =
      format === 'json'
        ? JSON.stringify(sample, null, 2)
        : Papa.unparse(sample);
    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auto-paper-maker-template.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredQuestions = useMemo(() => {
    const term = qSearch.trim().toLowerCase();
    return questions.filter((q) => {
      if (qFilterClass && q.classId !== qFilterClass) return false;
      if (qFilterSubj && q.subjectId !== qFilterSubj) return false;
      if (qFilterType !== 'all' && q.type !== qFilterType) return false;
      if (!term) return true;
      return (
        q.questionText.toLowerCase().includes(term) ||
        (q.questionTextUr || '').toLowerCase().includes(term)
      );
    });
  }, [questions, qFilterClass, qFilterSubj, qFilterType, qSearch]);

  const validImportCount = parsedRows.filter((r) => r.valid).length;

  const userRows = useMemo(() => {
    const brandingByUid = new Map<string, SchoolBranding>();
    brandings.forEach((b) => brandingByUid.set(b.uid, b));

    const seenUids = new Set<string>();
    const combined: Array<{ profile: UserProfile; branding?: SchoolBranding }> = [];

    profiles.forEach((profile) => {
      seenUids.add(profile.uid);
      combined.push({ profile, branding: brandingByUid.get(profile.uid) });
    });

    // Include any school branding docs whose profile doc is not present
    brandings.forEach((branding) => {
      if (seenUids.has(branding.uid)) return;
      combined.push({
        profile: {
          uid: branding.uid,
          email: branding.contactEmail || '—',
          displayName: branding.schoolName || 'School User',
          role: 'user',
        },
        branding,
      });
    });

    return combined;
  }, [profiles, brandings]);

  const filteredUserRows = useMemo(() => {
    const term = userSearch.trim().toLowerCase();
    if (!term) return userRows;
    return userRows.filter(({ profile, branding }) => {
      return (
        (profile.displayName || '').toLowerCase().includes(term) ||
        (profile.email || '').toLowerCase().includes(term) ||
        (branding?.schoolName || '').toLowerCase().includes(term) ||
        (branding?.phone || '').toLowerCase().includes(term) ||
        (branding?.address || '').toLowerCase().includes(term)
      );
    });
  }, [userRows, userSearch]);

  const schoolsAddedCount = useMemo(
    () => userRows.filter((r) => Boolean(r.branding?.schoolName?.trim())).length,
    [userRows]
  );

  const basicPlanCount = useMemo(
    () =>
      userRows.filter((r) => resolveUserPlan(r.profile, r.profile.role === 'admin') === 'basic')
        .length,
    [userRows]
  );

  const premiumPlanCount = useMemo(
    () =>
      userRows.filter((r) => resolveUserPlan(r.profile, r.profile.role === 'admin') === 'premium')
        .length,
    [userRows]
  );

  const usageByUid = useMemo(() => {
    const map = new Map<string, UserUsage>();
    usages.forEach((u) => map.set(u.uid, u));
    return map;
  }, [usages]);

  return (
    <Layout
      title="Admin Panel"
      subtitle="Manage Classes, Subjects, Chapters, Question Bank, Bulk Imports, and Users"
      actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200 overflow-x-auto max-w-full">
                {(
                  [
                    { k: 'curriculum', label: 'Curriculum' },
                    { k: 'types', label: `Types & Sections (${mergedQuestionTypes.length})` },
                    { k: 'questions', label: 'Question Bank' },
                    { k: 'import', label: 'Bulk Import' },
                    { k: 'users', label: `Users (${userRows.length})` },
                    { k: 'alerts', label: 'Alerts' },
                    { k: 'ai', label: 'AI Settings' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    onClick={() => setTab(t.k)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      tab === t.k
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.k === 'users' && <Users className="w-3.5 h-3.5" />}
                    {t.k === 'alerts' && <Bell className={`w-3.5 h-3.5 ${unreadAlertsCount > 0 ? 'text-red-600' : ''}`} />}
                    {t.k === 'ai' && <KeyRound className={`w-3.5 h-3.5 ${aiKeyMeta.configured ? 'text-[#14532D]' : ''}`} />}
                    <span>{t.label}</span>
                    {t.k === 'alerts' && unreadAlertsCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                        {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                      </span>
                    )}
                    {t.k === 'ai' && aiKeyMeta.configured && (
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" title="Shared key active" />
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={lockAdmin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                title="Lock admin panel"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            </div>
          }
        >
          <div className="max-w-7xl space-y-6">
            {!isAdmin && (
              <div className="px-4 py-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md">
                Note: Your signed-in account ({user?.email}) does not currently have database admin
                permissions for shared curriculum edits. Sign in with the verified admin account to
                add or edit shared classes, subjects, chapters, and bank questions.
              </div>
            )}
        {isAdmin && unreadAlertsCount > 0 && tab !== 'alerts' && (
          <div className="px-4 py-3 text-xs bg-red-50 border border-red-200 text-red-900 rounded-md flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                <strong>{unreadAlertsCount}</strong> unread SparkAI moderation alert
                {unreadAlertsCount === 1 ? '' : 's'} — inappropriate language detected.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('alerts')}
              className="px-3 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700"
            >
              View Alerts
            </button>
          </div>
        )}
        {notice && (
          <div
            className={`px-4 py-3 text-xs rounded-md border flex items-center justify-between gap-4 ${
              notice.tone === 'error'
                ? 'bg-red-50 text-red-800 border-red-200'
                : 'bg-emerald-50 text-emerald-900 border-emerald-200'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading database records...</span>
          </div>
        ) : tab === 'curriculum' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Classes CRUD */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Classes ({classes.length})
              </h2>
              <form onSubmit={handleSaveClass} className="space-y-3">
                <input
                  type="text"
                  required
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="e.g., 9th Class"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={classCode}
                    onChange={(e) => setClassCode(e.target.value)}
                    placeholder="Code (e.g., 9th)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={classOrder}
                    onChange={(e) => setClassOrder(Number(e.target.value))}
                    placeholder="Order"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534]"
                  >
                    {editingClassId ? 'Update Class' : 'Add Class'}
                  </button>
                  {editingClassId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingClassId(null);
                        setClassName('');
                        setClassCode('');
                      }}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="divide-y divide-slate-200 border-t border-slate-200 max-h-80 overflow-y-auto">
                {classes.length === 0 ? (
                  <p className="py-5 text-xs text-slate-500 text-center">No classes yet.</p>
                ) : (
                  classes.map((cls) => (
                    <div key={cls.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div>
                        <span className="font-medium text-slate-900">{cls.name}</span>
                        {cls.code && (
                          <span className="ml-2 text-xs text-slate-500 font-mono">{cls.code}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClassId(cls.id);
                            setClassName(cls.name);
                            setClassCode(cls.code || '');
                            setClassOrder(cls.orderIndex);
                          }}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                          aria-label={`Edit ${cls.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteClass(cls)}
                          className="p-1.5 text-slate-500 hover:text-red-700 rounded"
                          aria-label={`Delete ${cls.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Subjects CRUD */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Subjects ({subjects.length})
              </h2>
              <form onSubmit={handleSaveSubject} className="space-y-3">
                <select
                  required
                  value={subjClassId}
                  onChange={(e) => setSubjClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                >
                  <option value="">Select Class</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={subjName}
                  onChange={(e) => setSubjName(e.target.value)}
                  placeholder="e.g., Physics, English, Urdu"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={subjLang}
                    onChange={(e) => setSubjLang(e.target.value as LanguageMode)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                  >
                    <option value="en">English</option>
                    <option value="ur">Urdu (RTL)</option>
                    <option value="bilingual">Bilingual</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={subjOrder}
                    onChange={(e) => setSubjOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534]"
                  >
                    {editingSubjectId ? 'Update Subject' : 'Add Subject'}
                  </button>
                  {editingSubjectId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjectId(null);
                        setSubjName('');
                      }}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="divide-y divide-slate-200 border-t border-slate-200 max-h-80 overflow-y-auto">
                {subjects.length === 0 ? (
                  <p className="py-5 text-xs text-slate-500 text-center">No subjects yet.</p>
                ) : (
                  subjects.map((subj) => {
                    const cls = classes.find((c) => c.id === subj.classId);
                    return (
                      <div key={subj.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{subj.name}</p>
                          <p className="text-xs text-slate-500">
                            {cls?.name || '—'} · {subj.language.toUpperCase()}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubjectId(subj.id);
                              setSubjClassId(subj.classId);
                              setSubjName(subj.name);
                              setSubjLang(subj.language);
                              setSubjOrder(subj.orderIndex);
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                            aria-label={`Edit ${subj.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSubject(subj)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded"
                            aria-label={`Delete ${subj.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Chapters CRUD */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Chapters ({chapters.length})
              </h2>
              <form onSubmit={handleSaveChapter} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    required
                    value={chapClassId}
                    onChange={(e) => {
                      setChapClassId(e.target.value);
                      setChapSubjId('');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                  >
                    <option value="">Class</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={chapSubjId}
                    onChange={(e) => setChapSubjId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                  >
                    <option value="">Subject</option>
                    {subjects
                      .filter((s) => s.classId === chapClassId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={chapNumber}
                    onChange={(e) => setChapNumber(Number(e.target.value))}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                    placeholder="#"
                  />
                  <input
                    type="text"
                    required
                    value={chapTitle}
                    onChange={(e) => setChapTitle(e.target.value)}
                    placeholder="Chapter title"
                    className="col-span-3 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                </div>
                <input
                  type="text"
                  dir="rtl"
                  value={chapTitleUr}
                  onChange={(e) => setChapTitleUr(e.target.value)}
                  placeholder="باب کا نام اردو میں (اختیاری)"
                  className="w-full px-3 py-2 text-sm font-urdu text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534]"
                  >
                    {editingChapterId ? 'Update Chapter' : 'Add Chapter'}
                  </button>
                  {editingChapterId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChapterId(null);
                        setChapTitle('');
                        setChapTitleUr('');
                      }}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="divide-y divide-slate-200 border-t border-slate-200 max-h-80 overflow-y-auto">
                {chapters.length === 0 ? (
                  <p className="py-5 text-xs text-slate-500 text-center">No chapters yet.</p>
                ) : (
                  chapters.map((ch) => {
                    const subj = subjects.find((s) => s.id === ch.subjectId);
                    return (
                      <div key={ch.id} className="py-2.5 flex items-start justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            Ch {ch.chapterNumber}: {ch.title}
                          </p>
                          {ch.titleUr && (
                            <p dir="rtl" className="text-xs font-urdu text-slate-600">
                              {ch.titleUr}
                            </p>
                          )}
                          <p className="text-xs text-slate-500">{subj?.name || '—'}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingChapterId(ch.id);
                              setChapClassId(ch.classId);
                              setChapSubjId(ch.subjectId);
                              setChapNumber(ch.chapterNumber);
                              setChapTitle(ch.title);
                              setChapTitleUr(ch.titleUr || '');
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                            aria-label={`Edit ${ch.title}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteChapter(ch)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded"
                            aria-label={`Delete ${ch.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        ) : tab === 'types' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add / Edit Question Type & Paper Heading Form */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editingTypeKey ? `Edit Type: ${editingTypeKey}` : 'Add Custom Question Type / Section'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add sections like Khulasa, Words/Meanings, Ayats, Story, Letter, or Essay with custom paper statements and Urdu/English subject rules.
                </p>
              </div>

              {!editingTypeKey && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-600">Quick Pakistani Presets (click to fill):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_QUESTION_TYPES.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => applyPresetType(preset)}
                        className="px-2 py-1 text-[11px] font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors"
                      >
                        + {preset.short}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveType} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Type Name (English) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={typeLabel}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTypeLabel(val);
                        if (!editingTypeKey && !typeShort) {
                          // keep typeShort synced only if untouched
                        }
                      }}
                      placeholder="e.g., Words / Meanings"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Short Tab Label *
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={typeShort}
                      onChange={(e) => setTypeShort(e.target.value)}
                      placeholder="e.g., Words/Meanings"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Urdu Name (اردو نام)
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      maxLength={120}
                      value={typeLabelUr}
                      onChange={(e) => setTypeLabelUr(e.target.value)}
                      placeholder="مثلاً: الفاظ معنی"
                      className="w-full px-3 py-2 text-sm font-urdu text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Slug Key (auto if blank)
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      disabled={Boolean(editingTypeKey)}
                      value={editingTypeKey || typeKeyInput}
                      onChange={(e) => setTypeKeyInput(slugifyQuestionTypeKey(e.target.value))}
                      placeholder={slugifyQuestionTypeKey(typeLabel) || 'e.g., words_meaning'}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md disabled:bg-slate-50 focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Paper Statement (English) — printed above questions
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={typeHeading}
                    onChange={(e) => setTypeHeading(e.target.value)}
                    placeholder="e.g., Write the meanings of the following words:"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Paper Statement (Urdu RTL) — printed on Urdu / Bilingual papers
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    maxLength={300}
                    value={typeHeadingUr}
                    onChange={(e) => setTypeHeadingUr(e.target.value)}
                    placeholder="مثلاً: مندرجہ ذیل الفاظ کے معنی لکھیں۔"
                    className="w-full px-3 py-2 text-sm font-urdu text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Language Scope
                    </label>
                    <select
                      value={typeLangScope}
                      onChange={(e) => setTypeLangScope(e.target.value as TypeLanguageScope)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                    >
                      <option value="all">All Subjects</option>
                      <option value="en">English Only</option>
                      <option value="ur">Urdu Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Marks
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={typeDefaultMarks}
                      onChange={(e) => setTypeDefaultMarks(Number(e.target.value))}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Print Order
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={typeOrder}
                      onChange={(e) => setTypeOrder(Number(e.target.value))}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Show Only For Subjects Containing (optional, comma-separated)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={typeSubjectKeywords}
                    onChange={(e) => setTypeSubjectKeywords(e.target.value)}
                    placeholder="e.g., Grammar (or leave blank for all subjects)"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Example: Type <code className="font-mono">grammar</code> so Story / Letter only show when building an Urdu Grammar or English Grammar paper. Leave blank to show on every subject matching the Language Scope.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={typeActive}
                    onChange={(e) => setTypeActive(e.target.checked)}
                    className="accent-[#14532D]"
                  />
                  <span>Active in Paper Builder &amp; Scanner</span>
                </label>

                <div className="flex gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingType}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50"
                  >
                    {savingType && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{editingTypeKey ? 'Update Type & Statement' : 'Save Custom Type'}</span>
                  </button>
                  {(editingTypeKey || typeLabel) && (
                    <button
                      type="button"
                      onClick={resetTypeForm}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </section>

            {/* Configured Types List */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Configured Paper Sections &amp; Types ({mergedQuestionTypes.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Printed on A4 papers in ascending Print Order. Click Edit to customize any statement or subject rule.
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {mergedQuestionTypes.map((t) => {
                  const hasOverrideDoc = customTypeDocs.some((d) => d.key === t.key || d.id === t.key);
                  return (
                    <div
                      key={t.key}
                      className={`py-3 flex items-start justify-between gap-3 ${
                        t.isActive === false ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{t.label}</span>
                          {t.labelUr && (
                            <span dir="rtl" className="font-urdu text-sm text-slate-700">
                              ({t.labelUr})
                            </span>
                          )}
                          <span className="text-[10px] font-mono px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded">
                            {t.key}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 bg-emerald-50 text-[#14532D] border border-emerald-200 rounded">
                            {t.languageScope === 'ur'
                              ? 'Urdu Only'
                              : t.languageScope === 'en'
                              ? 'English Only'
                              : 'All Languages'}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            Order {t.orderIndex} · {t.defaultMarks}m
                          </span>
                          {t.isActive === false && (
                            <span className="text-[10px] font-semibold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">
                              Hidden
                            </span>
                          )}
                        </div>
                        {(t.paperHeading || t.paperHeadingUr) && (
                          <div className="text-xs text-slate-600 space-y-0.5">
                            {t.paperHeading && <p>EN Statement: {t.paperHeading}</p>}
                            {t.paperHeadingUr && (
                              <p dir="rtl" className="font-urdu text-right text-sm text-slate-700">
                                {t.paperHeadingUr}
                              </p>
                            )}
                          </div>
                        )}
                        {t.subjectKeywords && (
                          <p className="text-[11px] text-amber-800">
                            Subject filter: <span className="font-medium">{t.subjectKeywords}</span>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditType(t)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                          aria-label={`Edit ${t.label}`}
                          title="Edit type & paper statement"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {(!t.isBuiltin || hasOverrideDoc) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteType(t)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded"
                            aria-label={t.isBuiltin ? `Reset ${t.label}` : `Delete ${t.label}`}
                            title={t.isBuiltin ? 'Reset to default' : 'Delete custom type'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : tab === 'questions' ? (
          <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Question Bank ({filteredQuestions.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={chapters.length === 0}
                  onClick={() => setImageModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Import from Image</span>
                </button>
                <button
                  type="button"
                  disabled={chapters.length === 0}
                  onClick={() => {
                    setEditingQuestion(null);
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Question</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                value={qFilterClass}
                onChange={(e) => {
                  setQFilterClass(e.target.value);
                  setQFilterSubj('');
                }}
                className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={qFilterSubj}
                onChange={(e) => setQFilterSubj(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">All Subjects</option>
                {subjects
                  .filter((s) => !qFilterClass || s.classId === qFilterClass)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              <select
                value={qFilterType}
                onChange={(e) => setQFilterType(e.target.value as 'all' | QuestionType)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Types</option>
                {mergedQuestionTypes.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  placeholder="Search text..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            {filteredQuestions.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                {chapters.length === 0
                  ? 'Add at least one Class, Subject, and Chapter in the Curriculum tab first.'
                  : 'No questions found. Click Add Question or use Bulk Import.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {filteredQuestions.map((q) => {
                  const cls = classes.find((c) => c.id === q.classId);
                  const subj = subjects.find((s) => s.id === q.subjectId);
                  const ch = chapters.find((c) => c.id === q.chapterId);
                  const typeMeta = getQuestionTypeMeta(mergedQuestionTypes, q.type);
                  return (
                    <div key={q.id} className="py-4 flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs text-slate-500">
                          {typeMeta.label}
                          <span aria-hidden="true"> · </span>
                          {cls?.name} / {subj?.name} / Ch {ch?.chapterNumber}
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{q.marks}m</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{q.visibility}</span>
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
                            className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5"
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
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingQuestion(q);
                            setModalOpen(true);
                          }}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                          aria-label="Edit question"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteQuestion(q)}
                          className="p-1.5 text-slate-500 hover:text-red-700 rounded"
                          aria-label="Delete question"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : tab === 'import' ? (
          <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Bulk CSV / JSON Import</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Import MCQs, Short, Long, and English/Urdu Grammar items directly into the shared bank.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={chapters.length === 0}
                  onClick={() => setImageModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Scan Image</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTemplate('csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTemplate('json')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>JSON Template</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Target Class
                </label>
                <select
                  value={importClassId}
                  onChange={(e) => {
                    setImportClassId(e.target.value);
                    setImportSubjectId('');
                    setImportChapterId('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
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
                  Default Target Subject
                </label>
                <select
                  value={importSubjectId}
                  onChange={(e) => {
                    setImportSubjectId(e.target.value);
                    setImportChapterId('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Select Subject</option>
                  {subjects
                    .filter((s) => s.classId === importClassId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Target Chapter
                </label>
                <select
                  value={importChapterId}
                  onChange={(e) => setImportChapterId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Select Chapter</option>
                  {chapters
                    .filter((c) => c.subjectId === importSubjectId)
                    .map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Ch {ch.chapterNumber}: {ch.title}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={handleImportFile}
                className="hidden"
                id="bulk-file-input"
              />
              <label
                htmlFor="bulk-file-input"
                className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload CSV or JSON File</span>
              </label>
              <span className="text-xs text-slate-500">or paste data below</span>
            </div>

            <textarea
              rows={6}
              value={importRawText}
              onChange={(e) => setImportRawText(e.target.value)}
              placeholder='Paste CSV rows (with header) or JSON array here...'
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
            />

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleParseImport(importRawText)}
                className="px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Validate Preview
              </button>
              <button
                type="button"
                disabled={importing || validImportCount === 0}
                onClick={() => void handleCommitImport()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50"
              >
                {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Import {validImportCount} Valid Question(s)</span>
              </button>
            </div>

            {parsedRows.length > 0 && (
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Row</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Preview</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {parsedRows.map((row) => (
                        <tr key={row.rowNum}>
                          <td className="py-2 px-3 tabular-nums text-slate-500">{row.rowNum}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {row.valid ? (
                              <span className="font-medium text-emerald-800">Ready</span>
                            ) : (
                              <span className="font-medium text-red-700">{row.error}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-700 truncate max-w-md">
                            {row.summary}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-4">
            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Total Users
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {userRows.length}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Basic (Rs 300)
                </p>
                <p className="mt-1 text-2xl font-bold text-[#14532D] tabular-nums">
                  {basicPlanCount}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Premium (Rs 1,500)
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {premiumPlanCount}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Schools Added
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {schoolsAddedCount}
                </p>
              </div>
            </div>

            {/* Users Table Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Registered Users &amp; Schools ({filteredUserRows.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Assign Free (5 papers / day for 30 days, 1 school, 1 device), Basic (Rs 300/mo: 60/month, 3 schools, 3 devices), or Premium (Rs 1,500/mo: All Unlimited).
                  </p>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, school..."
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={refreshingUsers || !isAdmin}
                    onClick={() => void handleRefreshUsers()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    title="Refresh users list"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingUsers ? 'animate-spin' : ''}`}
                    />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                </div>
              </div>

              {!isAdmin ? (
                <div className="py-10 text-center text-sm text-slate-500 border-t border-slate-200">
                  Admin database access is required to view registered user accounts and school
                  profiles.
                </div>
              ) : filteredUserRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 border-t border-slate-200">
                  {userRows.length === 0
                    ? 'No users found yet.'
                    : 'No users match your search.'}
                </div>
              ) : (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse min-w-[880px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wide text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">User</th>
                          <th className="py-2.5 px-3 font-semibold">School / Academy</th>
                          <th className="py-2.5 px-3 font-semibold">Phone</th>
                          <th className="py-2.5 px-3 font-semibold">Papers Used</th>
                          <th className="py-2.5 px-3 font-semibold">Devices</th>
                          <th className="py-2.5 px-3 font-semibold text-center">Plan</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Joined</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredUserRows.map(({ profile, branding }) => {
                          const hasLogo = branding?.logoDataUrl && isValidLogoSrc(branding.logoDataUrl);
                          const hasProfileDoc = profiles.some((p) => p.uid === profile.uid);
                          const isRowAdmin = profile.role === 'admin';
                          const rowPlanStatus = getPlanStatus(profile, isRowAdmin);
                          const rowPlan = rowPlanStatus.effectivePlan;
                          const isUpdating = updatingPlanUid === profile.uid;
                          const rowUsage = usageByUid.get(profile.uid) || null;
                          const rowQuota = evaluatePaperQuota(
                            rowPlan,
                            getTimestampMillis(profile.createdAt),
                            rowUsage
                          );
                          return (
                            <tr key={profile.uid} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 px-3 align-top">
                                <p className="text-sm font-semibold text-slate-900">
                                  {profile.displayName || 'Unnamed User'}
                                  {isRowAdmin && (
                                    <span className="ml-1.5 text-[10px] font-semibold uppercase text-[#14532D] bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                      Admin
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-slate-500 break-all">
                                  {profile.email || '—'}
                                </p>
                              </td>
                              <td className="py-3 px-3 align-top">
                                {branding?.schoolName ? (
                                  <div className="flex items-start gap-2.5">
                                    {hasLogo && (
                                      <img
                                        src={branding.logoDataUrl}
                                        alt={branding.schoolName}
                                        className="w-8 h-8 object-contain rounded border border-slate-200 bg-white shrink-0 p-0.5"
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-slate-900">
                                        {branding.schoolName}
                                      </p>
                                      {branding.address && (
                                        <p className="text-xs text-slate-500 line-clamp-2">
                                          {branding.address}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic">Not added yet</span>
                                )}
                              </td>
                              <td className="py-3 px-3 align-top text-slate-700 whitespace-nowrap tabular-nums">
                                {branding?.phone || '—'}
                              </td>
                              <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                                <span
                                  className={
                                    rowQuota.allowed
                                      ? 'text-slate-700 font-medium'
                                      : 'text-red-700 font-semibold'
                                  }
                                >
                                  {rowQuota.usedLabel}
                                </span>
                              </td>
                              <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-700 font-medium">
                                    {deviceCounts[profile.uid] ?? 0} /{' '}
                                    {PLANS[rowPlan].maxDevices === Infinity
                                      ? '∞'
                                      : PLANS[rowPlan].maxDevices}
                                  </span>
                                  {(deviceCounts[profile.uid] ?? 0) > 0 && (
                                    <button
                                      type="button"
                                      disabled={resettingDevicesUid === profile.uid}
                                      onClick={() => void handleResetUserDevices(profile)}
                                      className="text-[10px] font-semibold text-red-700 hover:text-red-800 underline disabled:opacity-50"
                                      title="Sign out all active devices for this user"
                                    >
                                      {resettingDevicesUid === profile.uid ? 'Clearing...' : 'Reset'}
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top text-center whitespace-nowrap">
                                {isRowAdmin ? (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-900 text-white"
                                    title="Admins always have unlimited Premium access"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Premium</span>
                                  </span>
                                ) : !hasProfileDoc ? (
                                  <span className="text-[11px] text-slate-400 italic">—</span>
                                ) : (
                                  <div className="inline-flex flex-col items-center gap-1">
                                    <div className="inline-flex items-center p-0.5 rounded-md border border-slate-200 bg-slate-100">
                                      {(
                                        [
                                          { id: 'free', label: 'Free' },
                                          { id: 'basic', label: 'Basic' },
                                          { id: 'premium', label: 'Premium' },
                                        ] as const
                                      ).map((opt) => {
                                        const active = rowPlan === opt.id;
                                        return (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            disabled={isUpdating}
                                            onClick={() => {
                                              if (active) return;
                                              void handleChangeUserPlan(profile, opt.id);
                                            }}
                                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer disabled:opacity-60 ${
                                              active
                                                ? opt.id === 'premium'
                                                  ? 'bg-slate-900 text-white shadow-sm'
                                                  : opt.id === 'basic'
                                                  ? 'bg-[#14532D] text-white shadow-sm'
                                                  : 'bg-white text-slate-900 shadow-sm'
                                                : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                            title={
                                              opt.id === 'premium'
                                                ? 'Premium (Rs 1,500/mo — All Unlimited, 30 days)'
                                                : opt.id === 'basic'
                                                ? 'Basic (Rs 300/mo — 60/month, 3 devices, 3 schools, 30 days)'
                                                : 'Free (5 papers / day for 30 days, 1 school, 1 device)'
                                            }
                                          >
                                            {active && !isUpdating && <Check className="w-3 h-3" />}
                                            {active && isUpdating && (
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                            )}
                                            <span>{opt.label}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {rowPlanStatus.isExpired ? (
                                      <span className="text-[10px] font-semibold text-red-700">
                                        {PLANS[rowPlanStatus.rawPlan].name.replace(' Plan', '')}{' '}
                                        {rowPlanStatus.label}
                                      </span>
                                    ) : rowPlan !== 'free' && rowPlanStatus.expiresAtMs ? (
                                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 tabular-nums">
                                        <span>{rowPlanStatus.label}</span>
                                        <button
                                          type="button"
                                          disabled={isUpdating}
                                          onClick={() =>
                                            void handleChangeUserPlan(profile, rowPlan, {
                                              baseExpiresAtMs: rowPlanStatus.expiresAtMs,
                                              isRenew: true,
                                            })
                                          }
                                          className="font-semibold text-[#14532D] hover:underline disabled:opacity-50"
                                          title="Add 30 more days to this user's active plan"
                                        >
                                          +30d
                                        </button>
                                      </div>
                                    ) : null}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 align-top text-right text-slate-600 whitespace-nowrap tabular-nums">
                                {formatFirestoreDate(profile.createdAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'alerts' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-red-600" />
                    <span>SparkAI Moderation Alerts</span>
                    {unreadAlertsCount > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                        {unreadAlertsCount} unread
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time notifications whenever any user (including admins or home visitors) sends rude or abusive words to SparkAI.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => setAlertFilter('all')}
                      className={`px-2.5 py-1 font-medium ${
                        alertFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      All ({alerts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlertFilter('unread')}
                      className={`px-2.5 py-1 font-medium ${
                        alertFilter === 'unread' ? 'bg-red-600 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Unread ({unreadAlertsCount})
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={unreadAlertsCount === 0 || busyAlertId === 'all'}
                    onClick={() => void handleMarkAllAlertsRead()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Mark All Read</span>
                  </button>
                  <button
                    type="button"
                    disabled={refreshingAlerts}
                    onClick={() => void handleRefreshAlerts()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingAlerts ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {!isAdmin ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Admin privileges are required to view moderation alerts.
                </div>
              ) : visibleAlerts.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-800">
                    {alertFilter === 'unread' ? 'No unread alerts' : 'No alerts yet'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Whenever anyone sends abusive or mild insult words (even &ldquo;kuta&rdquo;) to SparkAI, a notification will appear here instantly.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {visibleAlerts.map((alert) => {
                    const isRtl = isUrduScript(alert.messageText);
                    const createdLabel =
                      alert.createdAt && typeof alert.createdAt.toDate === 'function'
                        ? alert.createdAt.toDate().toLocaleString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Just now';
                    const severityCls =
                      alert.severity === 'severe'
                        ? 'bg-red-100 text-red-900 border-red-300'
                        : alert.severity === 'moderate'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-yellow-50 text-yellow-900 border-yellow-300';
                    const roleCls =
                      alert.senderRole === 'admin'
                        ? 'bg-slate-900 text-white'
                        : alert.senderRole === 'guest'
                        ? 'bg-slate-100 text-slate-700 border border-slate-300'
                        : 'bg-emerald-50 text-emerald-900 border border-emerald-200';
                    return (
                      <div
                        key={alert.id}
                        className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                          !alert.isRead ? 'bg-red-50/40' : 'bg-white'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            {!alert.isRead && (
                              <span className="inline-block w-2 h-2 rounded-full bg-red-600 shrink-0" title="Unread" />
                            )}
                            <span className={`px-2 py-0.5 rounded font-semibold uppercase tracking-wide border ${severityCls}`}>
                              {alert.severity}
                            </span>
                            <span className={`px-2 py-0.5 rounded font-medium capitalize ${roleCls}`}>
                              {alert.senderRole}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                              {alert.source === 'floating_chat' ? 'Home Widget' : 'SparkAI Page'}
                            </span>
                            <span className="text-slate-500 tabular-nums">{createdLabel}</span>
                          </div>
                          <div className="text-xs text-slate-700">
                            <span className="font-semibold text-slate-950">{alert.senderName}</span>
                            {alert.senderEmail && alert.senderEmail !== 'guest@visitor' && (
                              <span className="text-slate-500"> · {alert.senderEmail}</span>
                            )}
                          </div>
                          <p
                            dir={isRtl ? 'rtl' : 'ltr'}
                            className={`px-3 py-2 rounded-md border border-slate-200 bg-white text-slate-900 break-words ${
                              isRtl ? 'font-urdu text-right text-[15px] leading-[1.9]' : 'text-sm'
                            }`}
                          >
                            {alert.messageText}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                            <span className="font-medium">Matched:</span>
                            {alert.matchedTerms.map((term) => (
                              <span
                                key={term}
                                className="px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-red-800 font-mono text-[10px]"
                              >
                                {term}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyAlertId === alert.id}
                            onClick={() => void handleToggleAlertRead(alert)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{alert.isRead ? 'Mark Unread' : 'Mark Read'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyAlertId === alert.id}
                            onClick={() => void handleDeleteAlert(alert.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'ai' && (
          <section className="max-w-3xl space-y-5">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#14532D]" />
                    <span>Shared AI API Key (All Signed-In Users)</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Paste one Gemini API key here. Both <strong>SparkAI Chatbot</strong> and the{' '}
                    <strong>AI Image-to-Paper Scanner</strong> will automatically work for every user
                    who logs in with any email on any device — including live Firebase Hosting.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingAiMeta || !isAdmin}
                  onClick={() => void loadAiSettingsMeta()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingAiMeta ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="p-5 space-y-5">
                {!isAdmin ? (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-4 py-3">
                    Only verified admin accounts can view or update the shared AI API key.
                  </p>
                ) : (
                  <>
                    {/* Current Status */}
                    <div
                      className={`rounded-md border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                        aiKeyMeta.configured
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold flex items-center gap-2">
                          <span
                            className={`inline-block w-2 h-2 rounded-full ${
                              aiKeyMeta.configured ? 'bg-emerald-600' : 'bg-slate-400'
                            }`}
                          />
                          <span>
                            {aiKeyMeta.configured
                              ? 'Shared key is ACTIVE for all signed-in users'
                              : 'No shared key configured yet'}
                          </span>
                        </p>
                        {aiKeyMeta.configured && (
                          <p className="text-[11px] text-emerald-900/90 font-mono">
                            Key: {aiKeyMeta.maskedKey}
                            {aiKeyMeta.model ? ` · Model: ${aiKeyMeta.model}` : ''}
                            {aiKeyMeta.updatedAt
                              ? ` · Updated ${formatFirestoreDate(aiKeyMeta.updatedAt)}`
                              : ''}
                          </p>
                        )}
                      </div>
                      {aiKeyMeta.configured && (
                        <button
                          type="button"
                          disabled={savingAiKey}
                          onClick={() => void handleClearSharedAiKey()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear Shared Key</span>
                        </button>
                      )}
                    </div>

                    {/* Save / Replace Key Form */}
                    <form onSubmit={(e) => void handleSaveSharedAiKey(e)} className="space-y-3">
                      <label className="block text-xs font-semibold text-slate-800">
                        {aiKeyMeta.configured ? 'Replace Shared Gemini API Key' : 'Paste Gemini API Key'}
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showAiKey ? 'text' : 'password'}
                            required
                            value={aiKeyDraft}
                            onChange={(e) => setAiKeyDraft(e.target.value)}
                            placeholder="AIzaSy..."
                            autoComplete="off"
                            className="w-full pl-3 pr-10 py-2.5 text-sm font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAiKey((prev) => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                            aria-label={showAiKey ? 'Hide API key' : 'Show API key'}
                          >
                            {showAiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        <button
                          type="submit"
                          disabled={savingAiKey || aiKeyDraft.trim().length < 10}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                        >
                          {savingAiKey ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Save Key for All Users</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Stored in Firestore at <code className="font-mono">appConfig/aiSettings</code>.
                        Normal users never see this panel or the key editor buttons in the UI.
                      </p>
                    </form>

                    {/* Honest Security Guidance */}
                    <div className="rounded-md border border-amber-200 bg-amber-50/70 p-4 space-y-1.5 text-xs text-amber-950">
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>Important Security Tip (Restrict Your Key)</span>
                      </p>
                      <p className="text-[11px] leading-relaxed text-amber-900">
                        Because Firebase Hosting serves a static frontend without a backend proxy,
                        signed-in users&apos; browsers fetch this key to call Gemini directly (so a
                        technical user could inspect it in browser DevTools). Protect your quota in{' '}
                        <strong>Google Cloud Console → APIs &amp; Services → Credentials</strong> by
                        adding:
                      </p>
                      <ul className="list-disc pl-5 text-[11px] space-y-0.5 text-amber-900">
                        <li>
                          <strong>Application restriction (HTTP referrers):</strong>{' '}
                          <code className="font-mono">https://tactical-fin-11ttq.web.app/*</code>{' '}
                          and{' '}
                          <code className="font-mono">https://tactical-fin-11ttq.firebaseapp.com/*</code>
                        </li>
                        <li>
                          <strong>API restriction:</strong> Allow only{' '}
                          <strong>Generative Language API</strong>.
                        </li>
                      </ul>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      <QuestionFormModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingQuestion(null);
        }}
        onSave={handleSaveQuestion}
        classes={classes}
        subjects={subjects}
        chapters={chapters}
        questionTypes={mergedQuestionTypes}
        initialQuestion={editingQuestion}
        defaultClassId={qFilterClass}
        defaultSubjectId={qFilterSubj}
        allowVisibilityToggle
        defaultVisibility="shared"
      />

      <ImageQuestionExtractorModal
        open={imageModalOpen}
        onClose={() => setImageModalOpen(false)}
        onCommit={async (items) => {
          if (!user) return;
          const res = await bulkImportQuestions(user.uid, items);
          setNotice({
            tone: res.failed > 0 ? 'error' : 'success',
            text: `Imported ${res.imported} question(s) from image${res.failed > 0 ? `, ${res.failed} failed` : ''}.`,
          });
          if (res.imported > 0) await loadAll();
        }}
        classes={classes}
        subjects={subjects}
        chapters={chapters}
        questionTypes={mergedQuestionTypes}
        defaultClassId={qFilterClass || importClassId}
        defaultSubjectId={qFilterSubj || importSubjectId}
        defaultChapterId={importChapterId}
        allowVisibilityToggle
        defaultVisibility="shared"
        commitLabel="Save to Question Bank"
      />
    </Layout>
  );
}
