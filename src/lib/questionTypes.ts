import type { CustomQuestionType, QuestionType, Subject, TypeLanguageScope } from '../types/index.ts';

export const DEFAULT_QUESTION_TYPES: CustomQuestionType[] = [
  {
    id: 'mcq',
    key: 'mcq',
    label: 'MCQs (Objective)',
    labelUr: 'معروضی سوالات',
    short: 'MCQ',
    paperHeading: 'Choose the correct option.',
    paperHeadingUr: 'درست جواب کا انتخاب کریں۔',
    languageScope: 'all',
    subjectKeywords: '',
    defaultMarks: 1,
    orderIndex: 10,
    isActive: true,
    isBuiltin: true,
  },
  {
    id: 'short',
    key: 'short',
    label: 'Short Questions',
    labelUr: 'مختصر سوالات',
    short: 'Short',
    paperHeading: 'Answer the following short questions.',
    paperHeadingUr: 'درج ذیل مختصر سوالات کے جوابات تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: '',
    defaultMarks: 2,
    orderIndex: 20,
    isActive: true,
    isBuiltin: true,
  },
  {
    id: 'long',
    key: 'long',
    label: 'Long Questions',
    labelUr: 'تفصیلی سوالات',
    short: 'Long',
    paperHeading: 'Answer the following questions in detail.',
    paperHeadingUr: 'مندرجہ ذیل تفصیلی سوالات کے جوابات تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: '',
    defaultMarks: 5,
    orderIndex: 30,
    isActive: true,
    isBuiltin: true,
  },
  {
    id: 'grammar_en',
    key: 'grammar_en',
    label: 'English Grammar',
    labelUr: 'انگریزی گرامر',
    short: 'EN Grammar',
    paperHeading: 'English Grammar & Composition',
    paperHeadingUr: 'انگریزی گرامر',
    languageScope: 'en',
    subjectKeywords: 'english',
    defaultMarks: 2,
    orderIndex: 40,
    isActive: true,
    isBuiltin: true,
  },
  {
    id: 'grammar_ur',
    key: 'grammar_ur',
    label: 'Urdu Grammar',
    labelUr: 'اردو قواعد و انشا',
    short: 'UR Grammar',
    paperHeading: 'Urdu Grammar & Composition',
    paperHeadingUr: 'اردو قواعد و انشا',
    languageScope: 'ur',
    subjectKeywords: 'urdu, اردو',
    defaultMarks: 2,
    orderIndex: 50,
    isActive: true,
    isBuiltin: true,
  },
];

export interface PresetQuestionTypeTemplate {
  key: string;
  label: string;
  labelUr: string;
  short: string;
  paperHeading: string;
  paperHeadingUr: string;
  languageScope: TypeLanguageScope;
  subjectKeywords: string;
  defaultMarks: number;
  orderIndex: number;
}

export const PRESET_QUESTION_TYPES: PresetQuestionTypeTemplate[] = [
  {
    key: 'words_meaning',
    label: 'Words / Meanings',
    labelUr: 'الفاظ معنی',
    short: 'Words/Meanings',
    paperHeading: 'Write the meanings of the following words:',
    paperHeadingUr: 'مندرجہ ذیل الفاظ کے معنی لکھیں۔',
    languageScope: 'all',
    subjectKeywords: 'english, urdu, اردو, quran, tarjuma, islamiyat, islamiat, اسلامیات, ترجمۃ, arabic, عربی',
    defaultMarks: 1,
    orderIndex: 25,
  },
  {
    key: 'khulasa',
    label: 'Khulasa / Summary',
    labelUr: 'خلاصہ',
    short: 'Khulasa',
    paperHeading: 'Write the summary / Khulasa of the following lesson:',
    paperHeadingUr: 'مندرجہ ذیل سبق کا خلاصہ اپنے الفاظ میں تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: 'urdu, اردو, english, islamiyat, islamiat, quran, tarjuma, اسلامیات, ترجمۃ',
    defaultMarks: 5,
    orderIndex: 55,
  },
  {
    key: 'ayats',
    label: 'Ayats Translation',
    labelUr: 'آیات کا ترجمہ',
    short: 'Ayats',
    paperHeading: 'Translate the following Quranic Ayats:',
    paperHeadingUr: 'مندرجہ ذیل آیاتِ مبارکہ کا با محاورہ ترجمہ لکھیں۔',
    languageScope: 'ur',
    subjectKeywords: 'quran, tarjuma, islamiyat, islamiat, islamic, اسلامیات, قرآن, ترجمۃ, arabic, عربی',
    defaultMarks: 5,
    orderIndex: 35,
  },
  {
    key: 'tashreeh',
    label: 'Tashreeh (Poetry / Prose)',
    labelUr: 'تشریح',
    short: 'Tashreeh',
    paperHeading: 'Explain the following passage / stanza with reference to the context:',
    paperHeadingUr: 'مندرجہ ذیل اشعار / پیراگراف کی تشریح مع حوالہ متن کریں۔',
    languageScope: 'ur',
    subjectKeywords: 'urdu, اردو, quran, tarjuma, islamiyat, islamiat, اسلامیات, ترجمۃ, arabic, عربی',
    defaultMarks: 5,
    orderIndex: 45,
  },
  {
    key: 'story',
    label: 'Story Writing',
    labelUr: 'کہانی نویسی',
    short: 'Story',
    paperHeading: 'Write a story on the following moral / title:',
    paperHeadingUr: 'مندرجہ ذیل عنوان پر کہانی تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: 'grammar, english, urdu, قواعد',
    defaultMarks: 10,
    orderIndex: 60,
  },
  {
    key: 'letter',
    label: 'Letter Writing',
    labelUr: 'خط نویسی',
    short: 'Letter',
    paperHeading: 'Write a letter on the following topic:',
    paperHeadingUr: 'مندرجہ ذیل موضوع پر خط لکھیں۔',
    languageScope: 'all',
    subjectKeywords: 'grammar, english, urdu, قواعد',
    defaultMarks: 10,
    orderIndex: 65,
  },
  {
    key: 'application',
    label: 'Application Writing',
    labelUr: 'درخواست نویسی',
    short: 'Application',
    paperHeading: 'Write an application on the following topic:',
    paperHeadingUr: 'مندرجہ ذیل عنوان پر درخواست تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: 'grammar, english, urdu, قواعد',
    defaultMarks: 10,
    orderIndex: 70,
  },
  {
    key: 'essay',
    label: 'Essay / Paragraph',
    labelUr: 'مضمون نویسی',
    short: 'Essay',
    paperHeading: 'Write an essay / paragraph on the following topic:',
    paperHeadingUr: 'مندرجہ ذیل عنوان پر مضمون تحریر کریں۔',
    languageScope: 'all',
    subjectKeywords: 'grammar, english, urdu, قواعد',
    defaultMarks: 15,
    orderIndex: 75,
  },
];

export function slugifyQuestionTypeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function isValidQuestionTypeKey(key: string): boolean {
  return /^[a-z0-9_]{2,40}$/.test(key);
}

export function mergeQuestionTypes(customDocs: CustomQuestionType[]): CustomQuestionType[] {
  const byKey = new Map<string, CustomQuestionType>();
  DEFAULT_QUESTION_TYPES.forEach((def) => {
    byKey.set(def.key, { ...def });
  });
  customDocs.forEach((docItem) => {
    const cleanKey = slugifyQuestionTypeKey(docItem.key || docItem.id);
    if (!cleanKey) return;
    const base = byKey.get(cleanKey);
    byKey.set(cleanKey, {
      ...base,
      ...docItem,
      id: docItem.id || cleanKey,
      key: cleanKey,
      isBuiltin: base?.isBuiltin || false,
    });
  });

  return Array.from(byKey.values()).sort(
    (a, b) => (a.orderIndex ?? 100) - (b.orderIndex ?? 100) || a.label.localeCompare(b.label)
  );
}

export function resolveEffectiveSubjectLanguage(subject?: Subject | null): 'en' | 'ur' | 'bilingual' {
  if (!subject) return 'bilingual';
  if (subject.language === 'en' || subject.language === 'ur') return subject.language;
  const lower = (subject.name || '').toLowerCase();
  const mentionsUrdu =
    lower.includes('urdu') ||
    lower.includes('اردو') ||
    lower.includes('quran') ||
    lower.includes('tarjuma') ||
    lower.includes('islamiyat') ||
    lower.includes('islamiat') ||
    lower.includes('اسلامیات') ||
    lower.includes('قرآن') ||
    lower.includes('ترجمۃ') ||
    lower.includes('arabic') ||
    lower.includes('عربی');
  const mentionsEnglish = lower.includes('english');
  if (mentionsUrdu && !mentionsEnglish) return 'ur';
  if (mentionsEnglish && !mentionsUrdu) return 'en';
  return 'bilingual';
}

export function normalizeSubjectToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic/Urdu diacritics
    .replace(/[-_/.,()[\]]+/g, ' ')
    .replace(/\bislamiyat\b/g, 'islamiat')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSubjectKeywords(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,،;\n]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

export function doesSubjectMatchToken(subjectNameRaw: string, tokenRaw: string): boolean {
  const normSubj = normalizeSubjectToken(subjectNameRaw);
  const normTok = normalizeSubjectToken(tokenRaw);
  if (!normSubj || !normTok) return false;
  if (normSubj === normTok) return true;
  const paddedSubj = ` ${normSubj} `;
  const paddedTok = ` ${normTok} `;
  return paddedSubj.includes(paddedTok);
}

export function matchesSubjectForType(
  typeConfig: CustomQuestionType,
  subject?: Subject | null
): boolean {
  if (!subject) return true;

  // 1. If the admin explicitly specified subject name(s), honor them strictly
  //    (do not let languageScope or hardcoded guesses block or override them).
  const tokens = splitSubjectKeywords(typeConfig.subjectKeywords);
  if (tokens.length > 0) {
    return tokens.some((tok) => doesSubjectMatchToken(subject.name || '', tok));
  }

  // 2. If no subject restriction was written, show the type on all subjects
  //    matching its explicit languageScope (default 'all' shows everywhere).
  const effLang = resolveEffectiveSubjectLanguage(subject);
  if (effLang === 'ur' && typeConfig.languageScope === 'en') return false;
  if (effLang === 'en' && typeConfig.languageScope === 'ur') return false;

  return true;
}

export function getQuestionTypeMeta(
  allTypes: CustomQuestionType[],
  typeKey: QuestionType
): CustomQuestionType {
  const found = allTypes.find((t) => t.key === typeKey || t.id === typeKey);
  if (found) return found;

  const def = DEFAULT_QUESTION_TYPES.find((t) => t.key === typeKey);
  if (def) return def;

  const pretty = String(typeKey || 'question')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    id: String(typeKey),
    key: String(typeKey),
    label: pretty,
    labelUr: pretty,
    short: pretty.slice(0, 20),
    paperHeading: pretty,
    paperHeadingUr: pretty,
    languageScope: 'all',
    subjectKeywords: '',
    defaultMarks: 2,
    orderIndex: 999,
    isActive: true,
  };
}

export function filterTypesForSubject(
  allTypes: CustomQuestionType[],
  subject?: Subject | null,
  extraPresentTypes: QuestionType[] = []
): CustomQuestionType[] {
  const activeTypes = allTypes.filter((t) => t.isActive !== false);
  const matching = subject
    ? activeTypes.filter((t) => matchesSubjectForType(t, subject))
    : activeTypes;

  const seen = new Set(matching.map((t) => t.key));
  const merged = [...matching];

  for (const extraKey of extraPresentTypes) {
    if (!extraKey || seen.has(extraKey)) continue;
    seen.add(extraKey);
    merged.push(getQuestionTypeMeta(allTypes, extraKey));
  }

  return merged.sort(
    (a, b) => (a.orderIndex ?? 100) - (b.orderIndex ?? 100) || a.label.localeCompare(b.label)
  );
}

export function isUrduType(allTypes: CustomQuestionType[], typeKey: QuestionType): boolean {
  if (typeKey === 'grammar_ur') return true;
  const meta = getQuestionTypeMeta(allTypes, typeKey);
  return meta.languageScope === 'ur';
}

export function isWordsMeaningType(typeKey: QuestionType): boolean {
  const k = String(typeKey || '').toLowerCase();
  return (
    k === 'words_meaning' ||
    k === 'word_meaning' ||
    k === 'words_meanings' ||
    k === 'alfaz_maani' ||
    (k.includes('word') && k.includes('meaning'))
  );
}

export function resolveImportTypeKey(
  rawType: string,
  allTypes: CustomQuestionType[]
): QuestionType | null {
  const trimmed = rawType.trim().toLowerCase();
  if (!trimmed) return null;
  const exact = allTypes.find((t) => t.key.toLowerCase() === trimmed);
  if (exact) return exact.key;

  const byLabel = allTypes.find(
    (t) =>
      t.label.trim().toLowerCase() === trimmed ||
      t.short.trim().toLowerCase() === trimmed ||
      (t.labelUr && t.labelUr.trim() === rawType.trim())
  );
  if (byLabel) return byLabel.key;

  const slug = slugifyQuestionTypeKey(trimmed);
  if (isValidQuestionTypeKey(slug)) return slug;
  return null;
}
