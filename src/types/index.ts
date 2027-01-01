import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'user' | 'admin';

export type UserPlan = 'free' | 'basic' | 'premium';

export type LanguageMode = 'en' | 'ur' | 'bilingual';

export type BuiltinQuestionType = 'mcq' | 'short' | 'long' | 'grammar_en' | 'grammar_ur';

export type QuestionType = BuiltinQuestionType | (string & {});

export type TypeLanguageScope = 'all' | 'en' | 'ur';

export interface CustomQuestionType {
  id: string;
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
  isBuiltin?: boolean;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type QuestionVisibility = 'shared' | 'private';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  plan?: UserPlan;
  isPro?: boolean;
  planUpdatedAt?: Timestamp;
  planExpiresAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserUsage {
  uid: string;
  totalGenerated: number;
  dailyDate: string;
  dailyCount: number;
  monthlyKey?: string;
  monthlyCount?: number;
  updatedAt?: Timestamp;
}

export interface UserDevice {
  uid: string;
  deviceId: string;
  label: string;
  lastActiveAt?: Timestamp;
}

export interface SchoolBranding {
  id?: string;
  uid: string;
  schoolName: string;
  tagline?: string;
  address: string;
  phone: string;
  contactEmail?: string;
  logoDataUrl?: string;
  updatedAt?: Timestamp;
}

export interface AcademicClass {
  id: string;
  name: string;
  code?: string;
  orderIndex: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Subject {
  id: string;
  classId: string;
  name: string;
  language: LanguageMode;
  orderIndex: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Chapter {
  id: string;
  classId: string;
  subjectId: string;
  chapterNumber: number;
  title: string;
  titleUr?: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Question {
  id: string;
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
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PaperQuestionSnapshot {
  id: string;
  type: QuestionType;
  language: LanguageMode;
  questionText: string;
  questionTextUr?: string;
  options?: string[];
  correctOptionIndex?: number;
  answerText?: string;
  marks: number;
  chapterId?: string;
}

export type SectionAttemptCounts = Partial<Record<QuestionType, number>>;

export interface SavedPaper {
  id: string;
  ownerId: string;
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
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const QUESTION_TYPE_LABELS: Record<string, { label: string; labelUr: string; short: string }> = {
  mcq: { label: 'MCQs (Objective)', labelUr: 'معروضی سوالات', short: 'MCQ' },
  short: { label: 'Short Questions', labelUr: 'مختصر سوالات', short: 'Short' },
  long: { label: 'Long Questions', labelUr: 'تفصیلی سوالات', short: 'Long' },
  grammar_en: { label: 'English Grammar', labelUr: 'انگریزی گرامر', short: 'EN Grammar' },
  grammar_ur: { label: 'Urdu Grammar', labelUr: 'اردو قواعد و انشا', short: 'UR Grammar' },
};

export const LANGUAGE_LABELS: Record<LanguageMode, string> = {
  en: 'English',
  ur: 'Urdu (RTL)',
  bilingual: 'Bilingual (EN + UR)',
};

export const BOOTSTRAP_ADMIN_EMAIL = 'abdullahshahid.20100@gmail.com';

export type ChatLanguageMode = 'auto' | 'en' | 'ur';

export interface ChatSession {
  id: string;
  ownerId: string;
  title: string;
  languageMode: ChatLanguageMode;
  classLevel: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  hasImage?: boolean;
  createdAt?: Timestamp;
}

export type ModerationSeverity = 'mild' | 'moderate' | 'severe';

export type ModerationSource = 'study_chat' | 'floating_chat';

export type ModerationSenderRole = 'admin' | 'user' | 'guest';

export interface ModerationAlert {
  id: string;
  senderUid: string;
  senderEmail: string;
  senderName: string;
  senderRole: ModerationSenderRole;
  source: ModerationSource;
  messageText: string;
  matchedTerms: string[];
  severity: ModerationSeverity;
  isRead: boolean;
  readAt?: Timestamp | null;
  createdAt?: Timestamp;
}

export interface AiSettingsConfig {
  geminiApiKey: string;
  model?: string;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface SharedNote {
  id: string;
  chapterId: string;
  classId: string;
  subjectId: string;
  chapterNumber: number;
  title: string;
  titleUr?: string;
  questionCount: number;
  isActive: boolean;
  sharedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type NotificationTone = 'info' | 'update' | 'important';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  tone: NotificationTone;
  targetUid: string; // 'all' or specific user UID
  targetEmail?: string;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface UserNotificationState {
  uid: string;
  readIds: string[];
  lastReadAt?: Timestamp;
}

export type UserRequestCategory = 'issue' | 'feature' | 'other';
export type UserRequestStatus = 'open' | 'in_review' | 'resolved';

export interface UserRequest {
  id: string;
  ownerId: string;
  senderName: string;
  senderEmail: string;
  category: UserRequestCategory;
  subject: string;
  message: string;
  status: UserRequestStatus;
  adminReply?: string;
  repliedAt?: Timestamp | null;
  isReadByAdmin: boolean;
  isReplyReadByUser: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}


