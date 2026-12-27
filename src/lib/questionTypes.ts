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

const ISLAMIC_SUBJECT_TOKENS = [
  'quran',
  'tarjuma',
  'islamiyat',
  'islamiat',
  'islamic',
  'deenyat',
  'diniyat',
  'hadith',
  'hadees',
  'arabic',
  'اسلامیات',
  'قرآن',
  'ترجمۃ',
  'حدیث',
  'عربی',
  'دینیات',
];

const URDU_LIT_SUBJECT_TOKENS = [
  'urdu',
  'اردو',
  'quran',
  'tarjuma',
  'islamiyat',
  'islamiat',
  'اسلامیات',
  'ترجمۃ',
  'arabic',
  'عربی',
  'persian',
  'فارسی',
];

const LANGUAGE_SUBJECT_TOKENS = [
  'english',
  'urdu',
  'اردو',
  'grammar',
  'composition',
  'قواعد',
  'qawaid',
  'quran',
  'tarjuma',
  'islamiyat',
  'islamiat',
  'اسلامیات',
  'ترجمۃ',
  'arabic',
  'عربی',
];

const COMPOSITION_SUBJECT_TOKENS = [
  'english',
  'urdu',
  'اردو',
  'grammar',
  'composition',
  'قواعد',
  'qawaid',
];

function getSmartFallbackTokens(typeConfig: CustomQuestionType): string[] | null {
  const combined = `${typeConfig.key || ''} ${typeConfig.label || ''} ${typeConfig.short || ''}`.toLowerCase();

  if (/\b(ayat|ayats|ayah|surah|hadith|hadees|tarjuma|quran)\b/.test(combined) || /آیات|آیت|حدیث|ترجمہ|قرآن/.test(combined)) {
    return ISLAMIC_SUBJECT_TOKENS;
  }
  if (typeConfig.key === 'grammar_en') {
    return ['english'];
  }
  if (typeConfig.key === 'grammar_ur') {
    return ['urdu', 'اردو'];
  }
  if (/\b(tashreeh|ashaar|ghazal|nazam|sabaq|markazi)\b/.test(combined) || /تشریح|اشعار|غزل|نظم|سبق/.test(combined)) {
    return URDU_LIT_SUBJECT_TOKENS;
  }
  if (/\b(khulasa|summary)\b/.test(combined) || /خلاصہ/.test(combined)) {
    return ['urdu', 'اردو', 'english', 'islamiyat', 'islamiat', 'quran', 'tarjuma', 'اسلامیات', 'ترجمۃ'];
  }
  if (/\b(story|letter|application|essay|paragraph|dialogue|comprehension|idiom|pair_of_words)\b/.test(combined) || /کہانی|خط|درخواست|مضمون/.test(combined)) {
    return COMPOSITION_SUBJECT_TOKENS;
  }
  if (isWordsMeaningType(typeConfig.key) || /word.*meaning|الفاظ\s*معنی/.test(combined)) {
    return LANGUAGE_SUBJECT_TOKENS;
  }
  return null;
}

export function matchesSubjectForType(
  typeConfig: CustomQuestionType,
  subject?: Subject | null
): boolean {
  if (!subject) return true;
  const effLang = resolveEffectiveSubjectLanguage(subject);
  const subjName = (subject.name || '').toLowerCase();
  const isEnglishSubject =
    (subjName.includes('english') || /\beng\b/.test(subjName)) &&
    !subjName.includes('urdu') &&
    !subjName.includes('اردو');
  const isUrduSubject =
    (subjName.includes('urdu') || subjName.includes('اردو')) &&
    !subjName.includes('english');

  // Hard guard: English Grammar ONLY with English; Urdu Grammar ONLY with Urdu
  const combinedType = `${typeConfig.key || ''} ${typeConfig.label || ''} ${typeConfig.short || ''}`.toLowerCase();
  const isEnglishGrammarType =
    typeConfig.key === 'grammar_en' ||
    /english\s*grammar|en\s*grammar|انگریزی\s*گرامر/.test(combinedType);
  const isUrduGrammarType =
    typeConfig.key === 'grammar_ur' ||
    /urdu\s*grammar|ur\s*grammar|اردو\s*(گرامر|قواعد)/.test(combinedType);

  if (isEnglishGrammarType) return isEnglishSubject;
  if (isUrduGrammarType) return isUrduSubject;

  if (effLang === 'ur' && typeConfig.languageScope === 'en') return false;
  if (effLang === 'en' && typeConfig.languageScope === 'ur') return false;

  const isPureEnglishSubject = isEnglishSubject && !subjName.includes('quran') && !subjName.includes('islami');

  // Hard guard: Quranic / Ayat types never belong on English subjects
  const isIslamicType =
    /\b(ayat|ayats|ayah|surah|hadith|hadees|tarjuma|quran)\b/.test(combinedType) ||
    /آیات|آیت|حدیث|ترجمہ|قرآن/.test(combinedType);
  if (isIslamicType && isPureEnglishSubject) return false;

  const keywordsRaw = (typeConfig.subjectKeywords || '').trim();
  if (keywordsRaw) {
    const tokens = keywordsRaw
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length > 0) {
      return tokens.some((tok) => subjName.includes(tok));
    }
  }

  // Smart fallback even if an existing Firestore type document has empty subjectKeywords
  const fallbackTokens = getSmartFallbackTokens(typeConfig);
  if (fallbackTokens) {
    return fallbackTokens.some((tok) => subjName.includes(tok));
  }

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
