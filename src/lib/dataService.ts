import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { PLAN_DURATION_MS } from './plans.ts';
import { isValidQuestionTypeKey, slugifyQuestionTypeKey } from './questionTypes.ts';
import {
  type AcademicClass,
  type AiSettingsConfig,
  type AppNotification,
  type Chapter,
  type ChatLanguageMode,
  type ChatMessageRecord,
  type ChatSession,
  type CustomQuestionType,
  type DifficultyLevel,
  type LanguageMode,
  type ModerationAlert,
  type ModerationSenderRole,
  type ModerationSeverity,
  type ModerationSource,
  type NotificationTone,
  type PaperQuestionSnapshot,
  type Question,
  type QuestionType,
  type QuestionVisibility,
  type SavedPaper,
  type SchoolBranding,
  type SectionAttemptCounts,
  type SharedNote,
  type Subject,
  type TypeLanguageScope,
  type UserDevice,
  type UserNotificationState,
  type UserProfile,
  type UserRequest,
  type UserRequestCategory,
  type UserRequestStatus,
  type UserUsage,
} from '../types/index.ts';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';

// Helper to sort timestamps descending safely
function tsMillis(t?: { toMillis?: () => number }): number {
  return t && typeof t.toMillis === 'function' ? t.toMillis() : 0;
}

// -----------------------------------------------------------------------------
// School Branding
// -----------------------------------------------------------------------------
export async function getSchoolBranding(uid: string): Promise<SchoolBranding | null> {
  const path = `schoolBranding/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'schoolBranding', uid));
    if (!snap.exists()) return null;
    return snap.data() as SchoolBranding;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSchoolBranding(
  uid: string,
  input: {
    schoolName: string;
    tagline?: string;
    address: string;
    phone: string;
    contactEmail?: string;
    logoDataUrl?: string;
  }
): Promise<void> {
  const path = `schoolBranding/${uid}`;
  try {
    const ref = doc(db, 'schoolBranding', uid);
    const existing = await getDoc(ref);
    const cleanPayload: Record<string, unknown> = {
      schoolName: input.schoolName.trim().slice(0, 160),
      address: input.address.trim().slice(0, 300),
      phone: input.phone.trim().slice(0, 60),
      tagline: (input.tagline || '').trim().slice(0, 200),
      contactEmail: (input.contactEmail || '').trim().slice(0, 160),
      logoDataUrl: (input.logoDataUrl || '').trim(),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, cleanPayload);
    } else {
      await setDoc(ref, { uid, ...cleanPayload });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listExtraSchools(uid: string): Promise<SchoolBranding[]> {
  const path = `schoolBranding/${uid}/schools`;
  try {
    const snap = await getDocs(query(collection(db, 'schoolBranding', uid, 'schools'), limit(100)));
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SchoolBranding, 'id'>),
      }))
      .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createExtraSchool(
  uid: string,
  input: {
    schoolName: string;
    tagline?: string;
    address: string;
    phone: string;
    contactEmail?: string;
    logoDataUrl?: string;
  }
): Promise<string> {
  const path = `schoolBranding/${uid}/schools`;
  try {
    const ref = await addDoc(collection(db, 'schoolBranding', uid, 'schools'), {
      uid,
      schoolName: input.schoolName.trim().slice(0, 160),
      address: input.address.trim().slice(0, 300),
      phone: input.phone.trim().slice(0, 60),
      tagline: (input.tagline || '').trim().slice(0, 200),
      contactEmail: (input.contactEmail || '').trim().slice(0, 160),
      logoDataUrl: (input.logoDataUrl || '').trim(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExtraSchool(
  uid: string,
  schoolId: string,
  input: {
    schoolName: string;
    tagline?: string;
    address: string;
    phone: string;
    contactEmail?: string;
    logoDataUrl?: string;
  }
): Promise<void> {
  const path = `schoolBranding/${uid}/schools/${schoolId}`;
  try {
    await updateDoc(doc(db, 'schoolBranding', uid, 'schools', schoolId), {
      schoolName: input.schoolName.trim().slice(0, 160),
      address: input.address.trim().slice(0, 300),
      phone: input.phone.trim().slice(0, 60),
      tagline: (input.tagline || '').trim().slice(0, 200),
      contactEmail: (input.contactEmail || '').trim().slice(0, 160),
      logoDataUrl: (input.logoDataUrl || '').trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExtraSchool(uid: string, schoolId: string): Promise<void> {
  const path = `schoolBranding/${uid}/schools/${schoolId}`;
  try {
    await deleteDoc(doc(db, 'schoolBranding', uid, 'schools', schoolId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Profiles & School Brandings (Admin read lists)
// -----------------------------------------------------------------------------
export async function listProfiles(): Promise<UserProfile[]> {
  const path = 'profiles';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data() as UserProfile;
        return { ...data, uid: data.uid || d.id };
      })
      .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllSchoolBranding(): Promise<SchoolBranding[]> {
  const path = 'schoolBranding';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data() as SchoolBranding;
        return { ...data, uid: data.uid || d.id };
      })
      .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setUserProStatus(uid: string, isPro: boolean): Promise<void> {
  await setUserPlan(uid, isPro ? 'basic' : 'free');
}

export async function setUserPlan(
  uid: string,
  plan: 'free' | 'basic' | 'premium',
  options?: { baseExpiresAtMs?: number | null }
): Promise<{ planExpiresAt?: Timestamp }> {
  const path = `profiles/${uid}`;
  try {
    if (plan === 'free') {
      await updateDoc(doc(db, 'profiles', uid), {
        plan: 'free',
        isPro: false,
        planUpdatedAt: serverTimestamp(),
        planExpiresAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
      return {};
    }

    const baseMs =
      options?.baseExpiresAtMs && options.baseExpiresAtMs > Date.now()
        ? options.baseExpiresAtMs
        : Date.now();
    const expiresTs = Timestamp.fromMillis(baseMs + PLAN_DURATION_MS);

    await updateDoc(doc(db, 'profiles', uid), {
      plan,
      isPro: true,
      planUpdatedAt: serverTimestamp(),
      planExpiresAt: expiresTs,
      updatedAt: serverTimestamp(),
    });
    return { planExpiresAt: expiresTs };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Paper Generation Usage Counters
// -----------------------------------------------------------------------------
export async function getUserUsage(uid: string): Promise<UserUsage | null> {
  const path = `userUsage/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userUsage', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      uid: string;
      totalGenerated?: number;
      dailyDate?: string;
      dailyCount?: number;
      monthlyKey?: string;
      monthlyCount?: number;
    };
    return {
      uid: data.uid || uid,
      totalGenerated: Number(data.totalGenerated) || 0,
      dailyDate: String(data.dailyDate || ''),
      dailyCount: Number(data.dailyCount) || 0,
      monthlyKey: data.monthlyKey ? String(data.monthlyKey) : undefined,
      monthlyCount: typeof data.monthlyCount === 'number' ? data.monthlyCount : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAllUserUsage(): Promise<UserUsage[]> {
  const path = 'userUsage';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => {
      const data = d.data() as {
        uid?: string;
        totalGenerated?: number;
        dailyDate?: string;
        dailyCount?: number;
        monthlyKey?: string;
        monthlyCount?: number;
      };
      return {
        uid: data.uid || d.id,
        totalGenerated: Number(data.totalGenerated) || 0,
        dailyDate: String(data.dailyDate || ''),
        dailyCount: Number(data.dailyCount) || 0,
        monthlyKey: data.monthlyKey ? String(data.monthlyKey) : undefined,
        monthlyCount: typeof data.monthlyCount === 'number' ? data.monthlyCount : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function incrementPaperUsage(uid: string): Promise<UserUsage> {
  const path = `userUsage/${uid}`;
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const ref = doc(db, 'userUsage', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        totalGenerated: 1,
        dailyDate: today,
        dailyCount: 1,
        monthlyKey: month,
        monthlyCount: 1,
        updatedAt: serverTimestamp(),
      });
      return {
        uid,
        totalGenerated: 1,
        dailyDate: today,
        dailyCount: 1,
        monthlyKey: month,
        monthlyCount: 1,
      };
    }
    const existing = snap.data() as {
      totalGenerated?: number;
      dailyDate?: string;
      dailyCount?: number;
      monthlyKey?: string;
      monthlyCount?: number;
    };
    const nextTotal = (Number(existing.totalGenerated) || 0) + 1;
    const prevDate = String(existing.dailyDate || '');
    const safeDate = today >= prevDate ? today : prevDate;
    const nextDailyCount =
      safeDate === prevDate ? (Number(existing.dailyCount) || 0) + 1 : 1;

    const prevMonth = typeof existing.monthlyKey === 'string' ? existing.monthlyKey : '';
    const safeMonth = !prevMonth || month >= prevMonth ? month : prevMonth;
    const nextMonthlyCount =
      prevMonth && safeMonth === prevMonth ? (Number(existing.monthlyCount) || 0) + 1 : 1;

    await updateDoc(ref, {
      totalGenerated: nextTotal,
      dailyDate: safeDate,
      dailyCount: nextDailyCount,
      monthlyKey: safeMonth,
      monthlyCount: nextMonthlyCount,
      updatedAt: serverTimestamp(),
    });
    return {
      uid,
      totalGenerated: nextTotal,
      dailyDate: safeDate,
      dailyCount: nextDailyCount,
      monthlyKey: safeMonth,
      monthlyCount: nextMonthlyCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// Active Devices (Multi-Device / Multi-Teacher Limits)
// -----------------------------------------------------------------------------
export async function listUserDevices(uid: string): Promise<UserDevice[]> {
  const path = `userDevices/${uid}/devices`;
  try {
    const snap = await getDocs(query(collection(db, 'userDevices', uid, 'devices'), limit(50)));
    return snap.docs
      .map((d) => ({
        ...(d.data() as UserDevice),
        uid,
        deviceId: (d.data() as UserDevice).deviceId || d.id,
      }))
      .sort((a, b) => tsMillis(b.lastActiveAt) - tsMillis(a.lastActiveAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function registerOrTouchUserDevice(
  uid: string,
  deviceId: string,
  label: string
): Promise<void> {
  const path = `userDevices/${uid}/devices/${deviceId}`;
  const ref = doc(db, 'userDevices', uid, 'devices', deviceId);
  try {
    const snap = await getDoc(ref);
    const cleanLabel = label.trim().slice(0, 120) || 'Web Browser';
    if (snap.exists()) {
      await updateDoc(ref, {
        label: cleanLabel,
        lastActiveAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        deviceId,
        label: cleanLabel,
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserDevice(uid: string, deviceId: string): Promise<void> {
  const path = `userDevices/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'userDevices', uid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllUserDevices(uid: string): Promise<number> {
  const path = `userDevices/${uid}/devices`;
  try {
    const devices = await listUserDevices(uid);
    if (devices.length === 0) return 0;
    const batch = writeBatch(db);
    devices.forEach((d) => {
      batch.delete(doc(db, 'userDevices', uid, 'devices', d.deviceId));
    });
    await batch.commit();
    return devices.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Classes CRUD
// -----------------------------------------------------------------------------
export async function listClasses(includeInactive = false): Promise<AcademicClass[]> {
  const path = 'classes';
  try {
    const constraints: QueryConstraint[] = includeInactive
      ? [limit(100)]
      : [where('isActive', '==', true), limit(100)];
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AcademicClass, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createClass(
  adminUid: string,
  input: { name: string; code?: string; orderIndex: number; isActive: boolean }
): Promise<string> {
  const path = 'classes';
  try {
    const ref = await addDoc(collection(db, path), {
      name: input.name.trim().slice(0, 80),
      code: (input.code || '').trim().slice(0, 32),
      orderIndex: Number(input.orderIndex) || 1,
      isActive: Boolean(input.isActive),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClass(
  classId: string,
  input: { name: string; code?: string; orderIndex: number; isActive: boolean }
): Promise<void> {
  const path = `classes/${classId}`;
  try {
    await updateDoc(doc(db, 'classes', classId), {
      name: input.name.trim().slice(0, 80),
      code: (input.code || '').trim().slice(0, 32),
      orderIndex: Number(input.orderIndex) || 1,
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClass(classId: string): Promise<void> {
  const path = `classes/${classId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Subjects CRUD
// -----------------------------------------------------------------------------
export async function listSubjects(classId?: string, includeInactive = false): Promise<Subject[]> {
  const path = 'subjects';
  try {
    const constraints: QueryConstraint[] = [];
    if (!includeInactive) constraints.push(where('isActive', '==', true));
    if (classId) constraints.push(where('classId', '==', classId));
    constraints.push(limit(200));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSubject(
  adminUid: string,
  input: { classId: string; name: string; language: LanguageMode; orderIndex: number; isActive: boolean }
): Promise<string> {
  const path = 'subjects';
  try {
    const ref = await addDoc(collection(db, path), {
      classId: input.classId,
      name: input.name.trim().slice(0, 100),
      language: input.language,
      orderIndex: Number(input.orderIndex) || 1,
      isActive: Boolean(input.isActive),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSubject(
  subjectId: string,
  input: { classId: string; name: string; language: LanguageMode; orderIndex: number; isActive: boolean }
): Promise<void> {
  const path = `subjects/${subjectId}`;
  try {
    await updateDoc(doc(db, 'subjects', subjectId), {
      classId: input.classId,
      name: input.name.trim().slice(0, 100),
      language: input.language,
      orderIndex: Number(input.orderIndex) || 1,
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSubject(subjectId: string): Promise<void> {
  const path = `subjects/${subjectId}`;
  try {
    await deleteDoc(doc(db, 'subjects', subjectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Chapters CRUD
// -----------------------------------------------------------------------------
export async function listChapters(
  filters?: { classId?: string; subjectId?: string },
  includeInactive = false
): Promise<Chapter[]> {
  const path = 'chapters';
  try {
    const constraints: QueryConstraint[] = [];
    if (!includeInactive) constraints.push(where('isActive', '==', true));
    if (filters?.classId) constraints.push(where('classId', '==', filters.classId));
    if (filters?.subjectId) constraints.push(where('subjectId', '==', filters.subjectId));
    constraints.push(limit(300));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Chapter, 'id'>) }))
      .sort((a, b) => a.chapterNumber - b.chapterNumber || a.title.localeCompare(b.title));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChapter(
  adminUid: string,
  input: {
    classId: string;
    subjectId: string;
    chapterNumber: number;
    title: string;
    titleUr?: string;
    isActive: boolean;
  }
): Promise<string> {
  const path = 'chapters';
  try {
    const ref = await addDoc(collection(db, path), {
      classId: input.classId,
      subjectId: input.subjectId,
      chapterNumber: Number(input.chapterNumber) || 1,
      title: input.title.trim().slice(0, 200),
      titleUr: (input.titleUr || '').trim().slice(0, 240),
      isActive: Boolean(input.isActive),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChapter(
  chapterId: string,
  input: {
    classId: string;
    subjectId: string;
    chapterNumber: number;
    title: string;
    titleUr?: string;
    isActive: boolean;
  }
): Promise<void> {
  const path = `chapters/${chapterId}`;
  try {
    await updateDoc(doc(db, 'chapters', chapterId), {
      classId: input.classId,
      subjectId: input.subjectId,
      chapterNumber: Number(input.chapterNumber) || 1,
      title: input.title.trim().slice(0, 200),
      titleUr: (input.titleUr || '').trim().slice(0, 240),
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChapter(chapterId: string): Promise<void> {
  const path = `chapters/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'chapters', chapterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Questions Bank CRUD
// -----------------------------------------------------------------------------
export interface QuestionInput {
  classId: string;
  subjectId: string;
  chapterId: string;
  type: QuestionType;
  language: LanguageMode;
  questionText: string;
  questionTextUr?: string;
  options?: string[];
  correctOptionIndex?: number;
  answerText?: string;
  marks: number;
  difficulty: DifficultyLevel;
  visibility: QuestionVisibility;
}

function buildCleanQuestionFields(input: QuestionInput): Record<string, unknown> {
  const cleanType = slugifyQuestionTypeKey(String(input.type || 'short')) || 'short';
  const payload: Record<string, unknown> = {
    classId: input.classId,
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    type: cleanType,
    language: input.language,
    questionText: input.questionText.trim().slice(0, 2000),
    questionTextUr: (input.questionTextUr || '').trim().slice(0, 2000),
    answerText: (input.answerText || '').trim().slice(0, 4000),
    marks: Math.min(100, Math.max(0.5, Number(input.marks) || 1)),
    difficulty: input.difficulty,
    visibility: input.visibility,
  };
  if (input.type === 'mcq') {
    const cleanOptions = (input.options || ['', '', '', ''])
      .slice(0, 4)
      .map((o) => String(o ?? '').trim().slice(0, 500));
    while (cleanOptions.length < 4) cleanOptions.push('');
    payload.options = cleanOptions;
    payload.correctOptionIndex = Math.min(3, Math.max(0, Number(input.correctOptionIndex) || 0));
  } else {
    payload.options = [];
  }
  return payload;
}

export async function listQuestions(
  uid: string,
  isAdminUser: boolean,
  filters?: { classId?: string; subjectId?: string; chapterIds?: string[]; type?: QuestionType }
): Promise<Question[]> {
  const path = 'questions';
  try {
    const results = new Map<string, Question>();

    if (isAdminUser) {
      const constraints: QueryConstraint[] = [];
      if (filters?.classId) constraints.push(where('classId', '==', filters.classId));
      if (filters?.subjectId) constraints.push(where('subjectId', '==', filters.subjectId));
      constraints.push(limit(400));
      const snap = await getDocs(query(collection(db, path), ...constraints));
      snap.docs.forEach((d) => {
        results.set(d.id, { id: d.id, ...(d.data() as Omit<Question, 'id'>) });
      });
    } else {
      const sharedConstraints: QueryConstraint[] = [where('visibility', '==', 'shared')];
      const privateConstraints: QueryConstraint[] = [where('ownerId', '==', uid)];
      if (filters?.classId) {
        sharedConstraints.push(where('classId', '==', filters.classId));
        privateConstraints.push(where('classId', '==', filters.classId));
      }
      if (filters?.subjectId) {
        sharedConstraints.push(where('subjectId', '==', filters.subjectId));
        privateConstraints.push(where('subjectId', '==', filters.subjectId));
      }
      sharedConstraints.push(limit(300));
      privateConstraints.push(limit(200));

      const [sharedSnap, privateSnap] = await Promise.all([
        getDocs(query(collection(db, path), ...sharedConstraints)),
        getDocs(query(collection(db, path), ...privateConstraints)),
      ]);
      sharedSnap.docs.forEach((d) => {
        results.set(d.id, { id: d.id, ...(d.data() as Omit<Question, 'id'>) });
      });
      privateSnap.docs.forEach((d) => {
        results.set(d.id, { id: d.id, ...(d.data() as Omit<Question, 'id'>) });
      });
    }

    let list = Array.from(results.values());
    if (filters?.chapterIds && filters.chapterIds.length > 0) {
      const allowed = new Set(filters.chapterIds);
      list = list.filter((q) => allowed.has(q.chapterId));
    }
    if (filters?.type) {
      list = list.filter((q) => q.type === filters.type);
    }
    return list.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createQuestion(ownerId: string, input: QuestionInput): Promise<string> {
  const path = 'questions';
  try {
    const ref = await addDoc(collection(db, path), {
      ...buildCleanQuestionFields(input),
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateQuestion(questionId: string, input: QuestionInput): Promise<void> {
  const path = `questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'questions', questionId), {
      ...buildCleanQuestionFields(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuestion(questionId: string): Promise<void> {
  const path = `questions/${questionId}`;
  try {
    await deleteDoc(doc(db, 'questions', questionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAllQuestionsForSubject(
  uid: string,
  isAdminUser: boolean,
  classId: string,
  subjectId: string
): Promise<Question[]> {
  const path = 'questions';
  try {
    const results = new Map<string, Question>();

    if (isAdminUser) {
      // Single-field equality filter avoids composite index requirements across Firestore editions
      const snap = await getDocs(
        query(collection(db, path), where('subjectId', '==', subjectId), limit(1500))
      );
      snap.docs.forEach((d) => {
        const q = { id: d.id, ...(d.data() as Omit<Question, 'id'>) };
        if (!classId || q.classId === classId) {
          results.set(d.id, q);
        }
      });
    } else {
      const [sharedSnap, privateSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, path),
            where('visibility', '==', 'shared'),
            where('subjectId', '==', subjectId),
            limit(600)
          )
        ),
        getDocs(
          query(
            collection(db, path),
            where('ownerId', '==', uid),
            where('subjectId', '==', subjectId),
            limit(400)
          )
        ),
      ]);
      sharedSnap.docs.forEach((d) => {
        const q = { id: d.id, ...(d.data() as Omit<Question, 'id'>) };
        if (!classId || q.classId === classId) {
          results.set(d.id, q);
        }
      });
      privateSnap.docs.forEach((d) => {
        const q = { id: d.id, ...(d.data() as Omit<Question, 'id'>) };
        if (!classId || q.classId === classId) {
          results.set(d.id, q);
        }
      });
    }

    return Array.from(results.values()).sort(
      (a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteChapterWithQuestions(options: {
  chapterId: string;
  subjectId: string;
  deleteChapterDoc: boolean;
  onProgress?: (deletedSoFar: number) => void;
}): Promise<{ deletedQuestions: number; chapterDeleted: boolean }> {
  const { chapterId, subjectId, deleteChapterDoc, onProgress } = options;
  const questionsPath = 'questions';
  let deletedQuestions = 0;

  try {
    // Delete all questions in this chapter in safe batches (Firestore max 500 ops/batch)
    const MAX_BATCHES = 15;
    for (let i = 0; i < MAX_BATCHES; i += 1) {
      const snap = await getDocs(
        query(collection(db, questionsPath), where('chapterId', '==', chapterId), limit(400))
      );
      if (snap.empty) break;

      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();

      deletedQuestions += snap.docs.length;
      if (onProgress) onProgress(deletedQuestions);

      if (snap.docs.length < 400) break;
    }

    // Best-effort cleanup of chapter rotation history doc if present
    if (subjectId && chapterId) {
      try {
        await deleteDoc(doc(db, 'chapterRotation', `${subjectId}_${chapterId}`));
      } catch {
        // Non-fatal: doc may not exist
      }
    }

    let chapterDeleted = false;
    if (deleteChapterDoc && chapterId) {
      try {
        await deleteDoc(doc(db, 'sharedNotes', chapterId));
      } catch {
        // Non-fatal: doc may not exist
      }
      await deleteDoc(doc(db, 'chapters', chapterId));
      chapterDeleted = true;
    }

    return { deletedQuestions, chapterDeleted };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${questionsPath}?chapterId=${chapterId}`);
  }
}


export async function bulkImportQuestions(
  ownerId: string,
  items: QuestionInput[]
): Promise<{ imported: number; failed: number; created: Question[] }> {
  const path = 'questions';
  let imported = 0;
  let failed = 0;
  const created: Question[] = [];
  const CHUNK_SIZE = 40;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    const staged: Question[] = [];
    for (const item of chunk) {
      const ref = doc(collection(db, path));
      const fields = buildCleanQuestionFields(item);
      batch.set(ref, {
        ...fields,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      staged.push({
        id: ref.id,
        ...item,
        ownerId,
      });
    }
    try {
      await batch.commit();
      imported += chunk.length;
      created.push(...staged);
    } catch (error) {
      console.error('Bulk import batch error:', error);
      failed += chunk.length;
    }
  }
  return { imported, failed, created };
}

// -----------------------------------------------------------------------------
// Saved Papers CRUD
// -----------------------------------------------------------------------------
export interface SavedPaperInput {
  title: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  chapterIds: string[];
  chapterNames: string[];
  examDate: string;
  timeAllowed: string;
  totalMarks: number;
  instructions?: string;
  language: LanguageMode;
  includeAnswerKey: boolean;
  questions: PaperQuestionSnapshot[];
  attemptCounts?: SectionAttemptCounts;
  previousQuestionIds?: string[];
}

function sanitizeAttemptCounts(input?: SectionAttemptCounts): SectionAttemptCounts {
  const clean: SectionAttemptCounts = {};
  if (!input) return clean;
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(input)) {
    if (count >= 30) break;
    const key = slugifyQuestionTypeKey(rawKey);
    if (!isValidQuestionTypeKey(key)) continue;
    const val = Number(rawVal);
    if (Number.isFinite(val) && val >= 1 && val <= 150) {
      clean[key] = Math.floor(val);
      count += 1;
    }
  }
  return clean;
}

export async function listSavedPapers(ownerId: string): Promise<SavedPaper[]> {
  const path = 'savedPapers';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId), limit(100))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SavedPaper, 'id'>) }))
      .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getSavedPaper(paperId: string): Promise<SavedPaper | null> {
  const path = `savedPapers/${paperId}`;
  try {
    const snap = await getDoc(doc(db, 'savedPapers', paperId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<SavedPaper, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createSavedPaper(ownerId: string, input: SavedPaperInput): Promise<string> {
  const path = 'savedPapers';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId,
      title: input.title.trim().slice(0, 200),
      classId: input.classId,
      className: input.className.slice(0, 80),
      subjectId: input.subjectId,
      subjectName: input.subjectName.slice(0, 100),
      chapterIds: input.chapterIds.slice(0, 50),
      chapterNames: input.chapterNames.slice(0, 50),
      examDate: input.examDate.slice(0, 40),
      timeAllowed: input.timeAllowed.slice(0, 60),
      totalMarks: Math.max(0, Number(input.totalMarks) || 0),
      instructions: (input.instructions || '').trim().slice(0, 1200),
      language: input.language,
      includeAnswerKey: Boolean(input.includeAnswerKey),
      questions: input.questions.slice(0, 150),
      attemptCounts: sanitizeAttemptCounts(input.attemptCounts),
      previousQuestionIds: (input.previousQuestionIds || []).slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSavedPaper(paperId: string, input: SavedPaperInput): Promise<void> {
  const path = `savedPapers/${paperId}`;
  try {
    await updateDoc(doc(db, 'savedPapers', paperId), {
      title: input.title.trim().slice(0, 200),
      classId: input.classId,
      className: input.className.slice(0, 80),
      subjectId: input.subjectId,
      subjectName: input.subjectName.slice(0, 100),
      chapterIds: input.chapterIds.slice(0, 50),
      chapterNames: input.chapterNames.slice(0, 50),
      examDate: input.examDate.slice(0, 40),
      timeAllowed: input.timeAllowed.slice(0, 60),
      totalMarks: Math.max(0, Number(input.totalMarks) || 0),
      instructions: (input.instructions || '').trim().slice(0, 1200),
      language: input.language,
      includeAnswerKey: Boolean(input.includeAnswerKey),
      questions: input.questions.slice(0, 150),
      attemptCounts: sanitizeAttemptCounts(input.attemptCounts),
      previousQuestionIds: (input.previousQuestionIds || []).slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSavedPaper(paperId: string): Promise<void> {
  const path = `savedPapers/${paperId}`;
  try {
    await deleteDoc(doc(db, 'savedPapers', paperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Shared Chapter Rotation (Cross-User Anti-Repeat Question Selection)
// -----------------------------------------------------------------------------
export async function getChapterRotationIds(
  subjectId: string,
  chapterIds: string[]
): Promise<Set<string>> {
  const used = new Set<string>();
  const uniqueChapters = Array.from(new Set(chapterIds)).slice(0, 20);
  await Promise.all(
    uniqueChapters.map(async (chapterId) => {
      try {
        const snap = await getDoc(doc(db, 'chapterRotation', `${subjectId}_${chapterId}`));
        if (!snap.exists()) return;
        const data = snap.data() as { usedQuestionIds?: string[] };
        if (Array.isArray(data.usedQuestionIds)) {
          data.usedQuestionIds.forEach((id) => used.add(id));
        }
      } catch {
        // Non-fatal fallback: continue with local history if rotation doc is unreadable
      }
    })
  );
  return used;
}

export async function recordChapterRotationIds(
  classId: string,
  subjectId: string,
  pickedByChapter: Map<string, string[]>,
  chapterPoolSizes: Map<string, number>
): Promise<void> {
  const entries = Array.from(pickedByChapter.entries()).slice(0, 20);
  await Promise.all(
    entries.map(async ([chapterId, newIds]) => {
      if (newIds.length === 0) return;
      const rotationId = `${subjectId}_${chapterId}`;
      const ref = doc(db, 'chapterRotation', rotationId);
      try {
        const snap = await getDoc(ref);
        const existingList = snap.exists()
          ? (((snap.data() as { usedQuestionIds?: string[] }).usedQuestionIds) || [])
          : [];
        const poolSize = chapterPoolSizes.get(chapterId) || 0;

        // Deduplicate while keeping newest IDs at the end
        const merged = Array.from(new Set([...existingList, ...newIds]));

        // If every question in the chapter has now been served, reset the window
        // to only this latest batch so future papers cycle cleanly.
        const nextList =
          poolSize > 0 && merged.length >= poolSize
            ? Array.from(new Set(newIds)).slice(-300)
            : merged.slice(-300);

        if (snap.exists()) {
          await updateDoc(ref, {
            usedQuestionIds: nextList,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            classId,
            subjectId,
            chapterId,
            usedQuestionIds: nextList,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Rotation history update skipped:', err);
      }
    })
  );
}

// -----------------------------------------------------------------------------
// Custom Question Types & Paper Section Headings CRUD
// -----------------------------------------------------------------------------
export interface QuestionTypeConfigInput {
  key: string;
  label: string;
  labelUr?: string;
  short: string;
  paperHeading?: string;
  paperHeadingUr?: string;
  languageScope: TypeLanguageScope;
  subjectKeywords?: string;
  defaultMarks: number;
  orderIndex: number;
  isActive: boolean;
}

export async function listQuestionTypes(includeInactive = false): Promise<CustomQuestionType[]> {
  const path = 'questionTypes';
  try {
    const constraints: QueryConstraint[] = includeInactive
      ? [limit(100)]
      : [where('isActive', '==', true), limit(100)];
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CustomQuestionType, 'id'>) }))
      .sort((a, b) => (a.orderIndex ?? 100) - (b.orderIndex ?? 100) || a.label.localeCompare(b.label));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveQuestionType(
  adminUid: string,
  input: QuestionTypeConfigInput
): Promise<string> {
  const cleanKey = slugifyQuestionTypeKey(input.key || input.label);
  if (!isValidQuestionTypeKey(cleanKey)) {
    throw new Error('Type key must be 2–40 lowercase letters, numbers, or underscores.');
  }
  const path = `questionTypes/${cleanKey}`;
  const ref = doc(db, 'questionTypes', cleanKey);
  try {
    const existing = await getDoc(ref);
    const payload = {
      label: input.label.trim().slice(0, 80) || cleanKey,
      labelUr: (input.labelUr || '').trim().slice(0, 120),
      short: (input.short || input.label).trim().slice(0, 40) || cleanKey,
      paperHeading: (input.paperHeading || '').trim().slice(0, 300),
      paperHeadingUr: (input.paperHeadingUr || '').trim().slice(0, 300),
      languageScope: input.languageScope,
      subjectKeywords: (input.subjectKeywords || '').trim().slice(0, 200),
      defaultMarks: Math.min(100, Math.max(0.5, Number(input.defaultMarks) || 1)),
      orderIndex: Math.min(999, Math.max(0, Number(input.orderIndex) || 10)),
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        key: cleanKey,
        ...payload,
        createdBy: adminUid,
        createdAt: serverTimestamp(),
      });
    }
    return cleanKey;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteQuestionType(typeId: string): Promise<void> {
  const path = `questionTypes/${typeId}`;
  try {
    await deleteDoc(doc(db, 'questionTypes', typeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// SparkAI Saved Chat Sessions & Messages
// -----------------------------------------------------------------------------
export async function listChatSessions(ownerId: string): Promise<ChatSession[]> {
  const path = 'chatSessions';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId), limit(40))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatSession, 'id'>) }))
      .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChatSession(
  ownerId: string,
  input: {
    title: string;
    languageMode: ChatLanguageMode;
    classLevel: string;
    firstPreview: string;
  }
): Promise<string> {
  const path = 'chatSessions';
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId,
      title: input.title.trim().slice(0, 120) || 'New Chat',
      languageMode: input.languageMode,
      classLevel: (input.classLevel || '').trim().slice(0, 80),
      messageCount: 0,
      lastMessagePreview: input.firstPreview.trim().slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listChatMessages(sessionId: string): Promise<ChatMessageRecord[]> {
  const path = `chatSessions/${sessionId}/messages`;
  try {
    const snap = await getDocs(
      query(collection(db, 'chatSessions', sessionId, 'messages'), orderBy('createdAt', 'asc'), limit(200))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ChatMessageRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendChatMessage(
  ownerId: string,
  sessionId: string,
  input: {
    role: 'user' | 'assistant';
    text: string;
    hasImage?: boolean;
    nextMessageCount: number;
    languageMode: ChatLanguageMode;
    classLevel: string;
  }
): Promise<string> {
  const msgPath = `chatSessions/${sessionId}/messages`;
  try {
    const cleanText = input.text.trim().slice(0, 8000) || (input.hasImage ? '[Image attached]' : '...');
    const msgRef = await addDoc(collection(db, 'chatSessions', sessionId, 'messages'), {
      ownerId,
      role: input.role,
      text: cleanText,
      hasImage: Boolean(input.hasImage),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'chatSessions', sessionId), {
      languageMode: input.languageMode,
      classLevel: (input.classLevel || '').trim().slice(0, 80),
      messageCount: Math.min(5000, Math.max(0, Math.floor(input.nextMessageCount))),
      lastMessagePreview: cleanText.replace(/\s+/g, ' ').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    return msgRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  const path = `chatSessions/${sessionId}`;
  try {
    const msgSnap = await getDocs(query(collection(db, 'chatSessions', sessionId, 'messages'), limit(200)));
    const batch = writeBatch(db);
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'chatSessions', sessionId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// SparkAI Moderation Alerts (Admin Notifications)
// -----------------------------------------------------------------------------
export interface CreateModerationAlertInput {
  senderUid: string;
  senderEmail: string;
  senderName: string;
  senderRole: ModerationSenderRole;
  source: ModerationSource;
  messageText: string;
  matchedTerms: string[];
  severity: ModerationSeverity;
}

export async function createModerationAlert(input: CreateModerationAlertInput): Promise<void> {
  const path = 'moderationAlerts';
  try {
    const safeTerms = input.matchedTerms
      .map((t) => String(t || '').trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 10);
    if (safeTerms.length === 0) return;

    await addDoc(collection(db, path), {
      senderUid: input.senderUid.trim().slice(0, 128),
      senderEmail: (input.senderEmail || 'guest@visitor').trim().slice(0, 200),
      senderName: (input.senderName || 'Visitor').trim().slice(0, 120),
      senderRole: input.senderRole,
      source: input.source,
      messageText: input.messageText.trim().slice(0, 1000) || '(flagged)',
      matchedTerms: safeTerms,
      severity: input.severity,
      isRead: false,
      readAt: null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Moderation alert write failed:', error);
  }
}

export function subscribeModerationAlerts(
  onAlerts: (alerts: ModerationAlert[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'moderationAlerts'), orderBy('createdAt', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ModerationAlert, 'id'>),
      }));
      onAlerts(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.warn('Moderation alerts listener error:', err);
    }
  );
}

export async function listModerationAlerts(): Promise<ModerationAlert[]> {
  const path = 'moderationAlerts';
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ModerationAlert, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setModerationAlertRead(alertId: string, isRead: boolean): Promise<void> {
  const path = `moderationAlerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'moderationAlerts', alertId), {
      isRead,
      readAt: isRead ? serverTimestamp() : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllModerationAlertsRead(alertIds: string[]): Promise<void> {
  const ids = alertIds.slice(0, 100);
  if (ids.length === 0) return;
  const path = 'moderationAlerts';
  try {
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.update(doc(db, 'moderationAlerts', id), {
        isRead: true,
        readAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteModerationAlert(alertId: string): Promise<void> {
  const path = `moderationAlerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'moderationAlerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Shared AI Settings (Admin-managed Gemini API key in appConfig/aiSettings)
// -----------------------------------------------------------------------------
const AI_SETTINGS_COLLECTION = 'appConfig';
const AI_SETTINGS_DOC_ID = 'aiSettings';
const SHARED_KEY_CACHE_TTL_MS = 2 * 60 * 1000;
const SHARED_KEY_EMPTY_TTL_MS = 10 * 1000;

let sharedAiKeyCache: { uid: string; key: string; fetchedAt: number } | null = null;

export function clearSharedAiKeyCache(): void {
  sharedAiKeyCache = null;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export async function getSharedAiKey(forceRefresh = false): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) return '';

  const now = Date.now();
  if (
    !forceRefresh &&
    sharedAiKeyCache &&
    sharedAiKeyCache.uid === currentUser.uid
  ) {
    const ttl = sharedAiKeyCache.key ? SHARED_KEY_CACHE_TTL_MS : SHARED_KEY_EMPTY_TTL_MS;
    if (now - sharedAiKeyCache.fetchedAt < ttl) {
      return sharedAiKeyCache.key;
    }
  }

  try {
    const snap = await getDoc(doc(db, AI_SETTINGS_COLLECTION, AI_SETTINGS_DOC_ID));
    if (!snap.exists()) {
      sharedAiKeyCache = { uid: currentUser.uid, key: '', fetchedAt: now };
      return '';
    }
    const data = snap.data() as Partial<AiSettingsConfig>;
    const key = typeof data.geminiApiKey === 'string' ? data.geminiApiKey.trim() : '';
    sharedAiKeyCache = { uid: currentUser.uid, key, fetchedAt: now };
    return key;
  } catch {
    // Gracefully fall back to localStorage / VITE_GEMINI_API_KEY if rules aren't deployed or offline
    return '';
  }
}

export async function getSharedAiSettingsMeta(): Promise<{
  configured: boolean;
  maskedKey: string;
  model: string;
  updatedAt?: Timestamp;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { configured: false, maskedKey: '', model: '' };
  }
  try {
    const snap = await getDoc(doc(db, AI_SETTINGS_COLLECTION, AI_SETTINGS_DOC_ID));
    if (!snap.exists()) {
      sharedAiKeyCache = { uid: currentUser.uid, key: '', fetchedAt: Date.now() };
      return { configured: false, maskedKey: '', model: '' };
    }
    const data = snap.data() as Partial<AiSettingsConfig>;
    const key = typeof data.geminiApiKey === 'string' ? data.geminiApiKey.trim() : '';
    sharedAiKeyCache = { uid: currentUser.uid, key, fetchedAt: Date.now() };
    return {
      configured: Boolean(key),
      maskedKey: maskApiKey(key),
      model: typeof data.model === 'string' ? data.model : '',
      updatedAt: data.updatedAt,
    };
  } catch {
    return { configured: false, maskedKey: '', model: '' };
  }
}

export async function saveSharedAiKey(
  adminUid: string,
  rawKey: string,
  model = 'gemini-3.5-flash-lite'
): Promise<string> {
  const trimmed = rawKey.trim();
  if (trimmed.length < 10 || trimmed.length > 300) {
    throw new Error('Please paste a valid Gemini API key (10–300 characters).');
  }
  const path = `${AI_SETTINGS_COLLECTION}/${AI_SETTINGS_DOC_ID}`;
  try {
    await setDoc(doc(db, AI_SETTINGS_COLLECTION, AI_SETTINGS_DOC_ID), {
      geminiApiKey: trimmed,
      model: model.trim().slice(0, 80),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    sharedAiKeyCache = { uid: adminUid, key: trimmed, fetchedAt: Date.now() };
    return trimmed;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearSharedAiKey(): Promise<void> {
  const path = `${AI_SETTINGS_COLLECTION}/${AI_SETTINGS_DOC_ID}`;
  try {
    await deleteDoc(doc(db, AI_SETTINGS_COLLECTION, AI_SETTINGS_DOC_ID));
    clearSharedAiKeyCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Shared Chapter Notes (Admin publishes; Users read; Paid plans download PDF)
// -----------------------------------------------------------------------------
export async function listSharedNotes(
  options?: { classId?: string; subjectId?: string; includeInactive?: boolean }
): Promise<SharedNote[]> {
  const path = 'sharedNotes';
  try {
    const constraints: QueryConstraint[] = [];
    if (!options?.includeInactive) {
      constraints.push(where('isActive', '==', true));
    }
    if (options?.subjectId) {
      constraints.push(where('subjectId', '==', options.subjectId));
    } else if (options?.classId) {
      constraints.push(where('classId', '==', options.classId));
    }
    constraints.push(limit(500));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    let list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedNote, 'id'>),
    }));
    if (options?.classId && options?.subjectId) {
      list = list.filter((n) => n.classId === options.classId);
    }
    return list.sort(
      (a, b) => a.chapterNumber - b.chapterNumber || a.title.localeCompare(b.title)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function shareChapterNotes(
  adminUid: string,
  input: {
    chapter: Chapter;
    questionCount: number;
  }
): Promise<void> {
  const { chapter, questionCount } = input;
  const path = `sharedNotes/${chapter.id}`;
  const ref = doc(db, 'sharedNotes', chapter.id);
  try {
    const existing = await getDoc(ref);
    const payload = {
      chapterId: chapter.id,
      classId: chapter.classId,
      subjectId: chapter.subjectId,
      chapterNumber: Number(chapter.chapterNumber) || 1,
      title: chapter.title.trim().slice(0, 200),
      titleUr: (chapter.titleUr || '').trim().slice(0, 240),
      questionCount: Math.max(0, Math.min(5000, Math.floor(questionCount))),
      isActive: true,
      sharedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, {
        classId: payload.classId,
        subjectId: payload.subjectId,
        chapterNumber: payload.chapterNumber,
        title: payload.title,
        titleUr: payload.titleUr,
        questionCount: payload.questionCount,
        isActive: true,
        sharedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unshareChapterNotes(chapterId: string): Promise<void> {
  const path = `sharedNotes/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'sharedNotes', chapterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listSharedQuestionsForChapter(
  chapterId: string
): Promise<Question[]> {
  const path = 'questions';
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('visibility', '==', 'shared'),
        where('chapterId', '==', chapterId),
        limit(500)
      )
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Question, 'id'>) }))
      .sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// -----------------------------------------------------------------------------
// Admin -> User Notifications & Per-User Read State
// -----------------------------------------------------------------------------
export async function createAppNotification(
  adminUid: string,
  input: {
    title: string;
    message: string;
    tone: NotificationTone;
    targetUid: string; // 'all' or specific UID
    targetEmail?: string;
  }
): Promise<string> {
  const path = 'notifications';
  try {
    const cleanTarget = input.targetUid.trim() || 'all';
    const ref = await addDoc(collection(db, path), {
      title: input.title.trim().slice(0, 160),
      message: input.message.trim().slice(0, 2000),
      tone: input.tone,
      targetUid: cleanTarget,
      targetEmail: (input.targetEmail || '').trim().slice(0, 200),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAppNotification(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAllNotificationsForAdmin(): Promise<AppNotification[]> {
  const path = 'notifications';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
      .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: AppNotification[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const allMap = new Map<string, AppNotification>();
  const directMap = new Map<string, AppNotification>();

  const emit = () => {
    const merged = new Map<string, AppNotification>();
    allMap.forEach((v, k) => merged.set(k, v));
    directMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort(
      (a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt)
    );
    onData(list);
  };

  const unsubAll = onSnapshot(
    query(collection(db, 'notifications'), where('targetUid', '==', 'all'), limit(60)),
    (snap) => {
      allMap.clear();
      snap.docs.forEach((d) => {
        allMap.set(d.id, { id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) });
      });
      emit();
    },
    (err) => onError?.(err)
  );

  const unsubDirect = onSnapshot(
    query(collection(db, 'notifications'), where('targetUid', '==', uid), limit(60)),
    (snap) => {
      directMap.clear();
      snap.docs.forEach((d) => {
        directMap.set(d.id, { id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) });
      });
      emit();
    },
    (err) => onError?.(err)
  );

  return () => {
    unsubAll();
    unsubDirect();
  };
}

export function subscribeUserNotificationState(
  uid: string,
  onData: (state: UserNotificationState | null) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'userNotificationState', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<UserNotificationState>;
      onData({
        uid: data.uid || uid,
        readIds: Array.isArray(data.readIds) ? data.readIds.filter((x) => typeof x === 'string') : [],
        lastReadAt: data.lastReadAt,
      });
    },
    (err) => onError?.(err)
  );
}

export async function markNotificationsRead(uid: string, newIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(newIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const path = `userNotificationState/${uid}`;
  const ref = doc(db, 'userNotificationState', uid);
  try {
    const snap = await getDoc(ref);
    const existingIds = snap.exists()
      ? (Array.isArray((snap.data() as { readIds?: string[] }).readIds)
          ? (snap.data() as { readIds: string[] }).readIds
          : [])
      : [];
    const merged = Array.from(new Set([...existingIds, ...uniqueIds])).slice(-200);
    if (snap.exists()) {
      await updateDoc(ref, {
        readIds: merged,
        lastReadAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        readIds: merged,
        lastReadAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// User -> Admin Issue Reports & Feature Requests
// -----------------------------------------------------------------------------
export async function createUserRequest(
  uid: string,
  input: {
    senderName: string;
    senderEmail: string;
    category: UserRequestCategory;
    subject: string;
    message: string;
  }
): Promise<string> {
  const path = 'userRequests';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      senderName: (input.senderName || 'User').trim().slice(0, 120),
      senderEmail: (input.senderEmail || '').trim().slice(0, 200),
      category: input.category,
      subject: input.subject.trim().slice(0, 160),
      message: input.message.trim().slice(0, 2000),
      status: 'open',
      adminReply: '',
      isReadByAdmin: false,
      isReplyReadByUser: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeMyUserRequests(
  uid: string,
  onData: (items: UserRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'userRequests'), where('ownerId', '==', uid), limit(80)),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<UserRequest, 'id'>) }))
        .sort((a, b) => tsMillis(b.updatedAt || b.createdAt) - tsMillis(a.updatedAt || a.createdAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeAllUserRequestsForAdmin(
  onData: (items: UserRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'userRequests'), limit(120)),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<UserRequest, 'id'>) }))
        .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export async function updateUserRequestAsAdmin(
  requestId: string,
  input: {
    status: UserRequestStatus;
    adminReply?: string;
    isReadByAdmin?: boolean;
    notifyUser?: boolean;
  }
): Promise<void> {
  const path = `userRequests/${requestId}`;
  try {
    const cleanReply = typeof input.adminReply === 'string' ? input.adminReply.trim().slice(0, 2000) : undefined;
    const payload: Record<string, unknown> = {
      status: input.status,
      isReadByAdmin: input.isReadByAdmin ?? true,
      updatedAt: serverTimestamp(),
    };
    if (cleanReply !== undefined) {
      payload.adminReply = cleanReply;
      if (cleanReply.length > 0) {
        payload.repliedAt = serverTimestamp();
      }
    }
    if (input.notifyUser) {
      payload.isReplyReadByUser = false;
    }
    await updateDoc(doc(db, 'userRequests', requestId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markUserRequestReplyRead(requestId: string): Promise<void> {
  const path = `userRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'userRequests', requestId), {
      isReplyReadByUser: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserRequest(requestId: string): Promise<void> {
  const path = `userRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'userRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}



