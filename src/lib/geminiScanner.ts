import type { DifficultyLevel, LanguageMode, QuestionType } from '../types/index.ts';

export const GEMINI_API_KEY_STORAGE_KEY = 'parchapro_gemini_api_key';
export const GEMINI_SCANNER_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_FALLBACK_MODEL = 'gemini-helium';
const RETRY_DELAYS_MS = [1000, 2500];

function buildGeminiEndpoint(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientHighDemandError(status: number, errorStatus: string, errorMessage: string): boolean {
  const lower = errorMessage.toLowerCase();
  return (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 500 ||
    errorStatus === 'UNAVAILABLE' ||
    errorStatus === 'INTERNAL' ||
    errorStatus === 'DEADLINE_EXCEEDED' ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('service unavailable') ||
    lower.includes('try again later')
  );
}

export interface AvailableTypeOption {
  key: string;
  label: string;
  defaultMarks: number;
}

export interface ExtractedScanQuestion {
  type: QuestionType;
  language: LanguageMode;
  questionText: string;
  questionTextUr: string;
  options: string[];
  correctOptionIndex?: number;
  answerText: string;
  marks: number;
  difficulty: DifficultyLevel;
}

export interface ExtractQuestionsDirectParams {
  apiKey: string;
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  className?: string;
  subjectName?: string;
  chapterName?: string;
  typeHint: string;
  languageHint: string;
  availableTypes: AvailableTypeOption[];
  onStatus?: (message: string) => void;
}

export function getEnvGeminiApiKey(): string {
  try {
    const raw = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_GEMINI_API_KEY;
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function getSavedGeminiApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function getEffectiveGeminiApiKey(): { key: string; source: 'env' | 'local' | 'none' } {
  const localKey = getSavedGeminiApiKey();
  if (localKey) {
    return { key: localKey, source: 'local' };
  }
  const envKey = getEnvGeminiApiKey();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  return { key: '', source: 'none' };
}

export function saveGeminiApiKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = apiKey.trim();
  if (!trimmed) {
    window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, trimmed);
}

export function clearGeminiApiKey(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
}

const DEFAULT_TYPES_FALLBACK: AvailableTypeOption[] = [
  { key: 'mcq', label: 'MCQs (Objective)', defaultMarks: 1 },
  { key: 'short', label: 'Short Questions', defaultMarks: 2 },
  { key: 'long', label: 'Long Questions', defaultMarks: 5 },
  { key: 'grammar_en', label: 'English Grammar', defaultMarks: 2 },
  { key: 'grammar_ur', label: 'Urdu Grammar', defaultMarks: 2 },
];

export class GeminiScannerError extends Error {
  isAuthError: boolean;
  constructor(message: string, isAuthError = false) {
    super(message);
    this.name = 'GeminiScannerError';
    this.isAuthError = isAuthError;
  }
}

export async function extractQuestionsWithGeminiDirect(
  params: ExtractQuestionsDirectParams
): Promise<ExtractedScanQuestion[]> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new GeminiScannerError(
      'Gemini API key is missing. Please enter and save your Gemini API key to scan images.',
      true
    );
  }

  const cleanBase64 = params.imageBase64
    .trim()
    .replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  if (!cleanBase64) {
    throw new GeminiScannerError('Please upload a valid question photo first.');
  }

  const allowedTypesMap = new Map<string, AvailableTypeOption>();
  DEFAULT_TYPES_FALLBACK.forEach((t) => allowedTypesMap.set(t.key, t));
  params.availableTypes.slice(0, 30).forEach((entry) => {
    const key = String(entry.key || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .slice(0, 40);
    if (!/^[a-z0-9_]{2,40}$/.test(key)) return;
    const dm = Number(entry.defaultMarks);
    allowedTypesMap.set(key, {
      key,
      label: String(entry.label || key).trim().slice(0, 80) || key,
      defaultMarks: Number.isFinite(dm) && dm >= 0.5 && dm <= 100 ? dm : 2,
    });
  });

  const normalizedTypeHint =
    /^[a-z0-9_]{2,40}$/.test((params.typeHint || '').trim().toLowerCase())
      ? params.typeHint.trim().toLowerCase()
      : 'auto';

  if (normalizedTypeHint !== 'auto' && !allowedTypesMap.has(normalizedTypeHint)) {
    allowedTypesMap.set(normalizedTypeHint, {
      key: normalizedTypeHint,
      label: normalizedTypeHint,
      defaultMarks: 2,
    });
  }

  const typeCatalogSummary = Array.from(allowedTypesMap.values())
    .map((t) => `"${t.key}" (${t.label})`)
    .join(', ');

  const systemInstruction = [
    'You are an expert OCR and exam-paper extraction assistant for Pakistani schools and academies (Matric/BISE/O-Level/FSc/Tarjuma-tul-Quran).',
    'Extract EVERY visible question, MCQ, short question, long question, grammar item, vocabulary word-meaning pair, Quranic Ayat, Khulasa/summary prompt, story, letter, application, or essay prompt accurately from the provided image.',
    'Preserve Urdu and Arabic script verbatim in Nastaliq/Unicode inside questionTextUr (never romanize Urdu/Arabic).',
    'Preserve English text verbatim inside questionText.',
    'If an item is bilingual (both English and Urdu printed), include both fields and set language to "bilingual".',
    'If an item is only Urdu or Arabic, set language to "ur" and put the Urdu/Arabic text in questionTextUr (leave questionText empty or matching).',
    'If an item is only English, set language to "en" and put the English text in questionText.',
    'CRITICAL FOR WORDS / MEANINGS (الفاظ معنی / Vocabulary / Glossary): When extracting word-meaning pairs, extract each word as its own item; put ONLY the Word inside questionText (and/or questionTextUr for Urdu/Arabic words) and NEVER include the meaning in questionText/questionTextUr; put the Meaning/Translation inside answerText so students only see the words on the paper while the meanings stay in the Answer Key.',
    'CRITICAL FOR QURANIC AYATS / TASHREEH / KHULASA / STORY / LETTER / ESSAY: Put the exact Ayat or stanza/topic prompt in questionTextUr/questionText and put any translation, reference, or summary key points in answerText.',
    'For MCQs: extract exactly 4 options into options[] (clean without "(A)/(B)" prefixes), and set correctOptionIndex (0-3) if an answer is highlighted, ticked, or listed; otherwise use 0.',
    `Set "type" to one of these exact keys: ${typeCatalogSummary}.`,
    'If a specific Type focus hint (other than "auto") is given and matches the image content, use that exact key for extracted items.',
    'Respect the target Class, Subject, Chapter, and Language context provided by the user.',
    'Suggest realistic Pakistani board marks (e.g. 1 for MCQ or Words/Meanings, 2 for short/grammar, 5 for long/khulasa/ayats unless explicit marks are printed).',
    'Suggest difficulty: "easy", "medium", or "hard".',
    'If no items are legible, return an empty array [].',
  ].join(' ');

  const contextLines = [
    `Target Class: ${params.className?.trim() || 'Not specified'}`,
    `Target Subject: ${params.subjectName?.trim() || 'Not specified'}`,
    `Target Chapter: ${params.chapterName?.trim() || 'Not specified'}`,
    `Question Focus (type hint): ${normalizedTypeHint}`,
    `Language hint: ${params.languageHint || 'auto'}`,
    `Allowed type keys: ${Array.from(allowedTypesMap.keys()).join(', ')}`,
  ];

  const userPrompt = `Extract all exam items from this image as a JSON array.\n${contextLines.join('\n')}`;

  const responseSchema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        type: { type: 'STRING' },
        language: {
          type: 'STRING',
          enum: ['en', 'ur', 'bilingual'],
        },
        questionText: { type: 'STRING' },
        questionTextUr: { type: 'STRING' },
        options: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        correctOptionIndex: { type: 'INTEGER' },
        answerText: { type: 'STRING' },
        marks: { type: 'NUMBER' },
        difficulty: {
          type: 'STRING',
          enum: ['easy', 'medium', 'hard'],
        },
      },
      required: ['type', 'language', 'questionText', 'marks', 'difficulty'],
    },
  };

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: cleanBase64,
            },
          },
          {
            text: userPrompt,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema,
    },
  });

  type GeminiResponsePayload = {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string };
    error?: { message?: string; status?: string; code?: number };
  };

  const modelPlan: Array<{ model: string; retryDelaysMs: number[] }> = [
    { model: GEMINI_SCANNER_MODEL, retryDelaysMs: RETRY_DELAYS_MS },
    { model: GEMINI_FALLBACK_MODEL, retryDelaysMs: [1000] },
  ];

  let data: GeminiResponsePayload | null = null;
  let lastError: GeminiScannerError | null = null;

  for (let planIdx = 0; planIdx < modelPlan.length; planIdx += 1) {
    const { model, retryDelaysMs } = modelPlan[planIdx];
    const maxAttempts = retryDelaysMs.length + 1;
    let shouldFallbackToNextModel = false;

    if (planIdx > 0) {
      params.onStatus?.(`Primary model busy — trying backup (${model})...`);
    }

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        const delayMs = retryDelaysMs[attempt - 1];
        params.onStatus?.(
          `High demand on ${model} — retrying (${attempt + 1}/${maxAttempts}) in ${(delayMs / 1000).toFixed(delayMs % 1000 === 0 ? 0 : 1)}s...`
        );
        await sleep(delayMs);
      } else if (planIdx === 0) {
        params.onStatus?.(`Reading questions from image (${model})...`);
      }

      let res: Response;
      try {
        res = await fetch(buildGeminiEndpoint(model), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: requestBody,
        });
      } catch {
        lastError = new GeminiScannerError(
          'Network error while reaching Gemini API. Check your internet connection and try again.'
        );
        if (attempt < retryDelaysMs.length) {
          continue;
        }
        shouldFallbackToNextModel = false;
        break;
      }

      let payload: GeminiResponsePayload = {};
      try {
        payload = (await res.json()) as GeminiResponsePayload;
      } catch {
        // non-JSON response handled below
      }

      if (res.ok) {
        data = payload;
        lastError = null;
        break;
      }

      const apiMessage = payload.error?.message || '';
      const errorStatus = payload.error?.status || '';
      const lower = apiMessage.toLowerCase();

      // Check quota (429) and temporary high-demand (503/5xx) FIRST so they never surface as invalid-key errors
      const isQuota =
        res.status === 429 ||
        errorStatus === 'RESOURCE_EXHAUSTED' ||
        lower.includes('quota') ||
        lower.includes('rate limit');
      if (isQuota) {
        lastError = new GeminiScannerError(
          'Gemini API quota limit reached. Wait a moment and try again, or change your API key.'
        );
        shouldFallbackToNextModel = planIdx < modelPlan.length - 1;
        break;
      }

      const isTransient = isTransientHighDemandError(res.status, errorStatus, apiMessage);
      if (isTransient) {
        lastError = new GeminiScannerError(
          apiMessage
            ? `Gemini API temporarily experiencing high demand: ${apiMessage}`
            : `Gemini API temporarily unavailable due to high demand (HTTP ${res.status}). Please try again in a moment.`
        );
        if (attempt < retryDelaysMs.length) {
          continue;
        }
        shouldFallbackToNextModel = planIdx < modelPlan.length - 1;
        break;
      }

      // Only show "Invalid or unauthorized Gemini API key" on actual 401/403 auth responses
      if (res.status === 401 || res.status === 403) {
        throw new GeminiScannerError(
          'Invalid or unauthorized Gemini API key. Please check your key and save it again.',
          true
        );
      }

      const isNotFound = res.status === 404 || errorStatus === 'NOT_FOUND';
      if (isNotFound) {
        lastError = new GeminiScannerError(
          apiMessage
            ? `Gemini API error: ${apiMessage}`
            : `Model ${model} is unavailable (HTTP 404).`
        );
        shouldFallbackToNextModel = planIdx < modelPlan.length - 1;
        break;
      }

      // Non-transient client error (e.g., invalid image/request format) — surface immediately
      throw new GeminiScannerError(
        apiMessage
          ? `Gemini API error: ${apiMessage}`
          : `Could not extract questions (HTTP ${res.status}).`
      );
    }

    if (data) break;
    if (!shouldFallbackToNextModel) break;
  }

  if (!data) {
    throw (
      lastError ||
      new GeminiScannerError('Could not extract questions right now. Please try again shortly.')
    );
  }

  if (data.promptFeedback?.blockReason) {
    throw new GeminiScannerError(
      `Image could not be processed (${data.promptFeedback.blockReason}). Try a clearer photo.`
    );
  }

  const rawText = (
    data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('') || ''
  )
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!rawText) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new GeminiScannerError(
      'Gemini returned an unreadable response. Try cropping the image to fewer questions.'
    );
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const validLangs = new Set<LanguageMode>(['en', 'ur', 'bilingual']);
  const validDiffs = new Set<DifficultyLevel>(['easy', 'medium', 'hard']);

  return parsed
    .slice(0, 60)
    .map((entry: Record<string, unknown>): ExtractedScanQuestion => {
      const cleanedCandidate = String(entry.type || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .slice(0, 40);
      const fallbackType = normalizedTypeHint !== 'auto' ? normalizedTypeHint : 'short';
      const type: QuestionType = allowedTypesMap.has(cleanedCandidate)
        ? cleanedCandidate
        : fallbackType;

      const langRaw = String(entry.language || '');
      const language: LanguageMode = validLangs.has(langRaw as LanguageMode)
        ? (langRaw as LanguageMode)
        : params.languageHint === 'ur' || params.languageHint === 'bilingual'
        ? (params.languageHint as LanguageMode)
        : 'en';

      const diffRaw = String(entry.difficulty || '');
      const difficulty: DifficultyLevel = validDiffs.has(diffRaw as DifficultyLevel)
        ? (diffRaw as DifficultyLevel)
        : 'medium';

      const questionText = String(entry.questionText || '').trim().slice(0, 2000);
      const questionTextUr = String(entry.questionTextUr || '').trim().slice(0, 2000);
      const options =
        type === 'mcq' && Array.isArray(entry.options)
          ? entry.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 500))
          : [];
      while (type === 'mcq' && options.length < 4) options.push('');

      const correctOptionIndex =
        type === 'mcq'
          ? Math.min(3, Math.max(0, Number(entry.correctOptionIndex) || 0))
          : undefined;

      const answerText = String(entry.answerText || '').trim().slice(0, 4000);
      const rawMarks = Number(entry.marks);
      const suggestedDefault = allowedTypesMap.get(type)?.defaultMarks ?? 2;
      const marks =
        Number.isFinite(rawMarks) && rawMarks >= 0.5 && rawMarks <= 100
          ? rawMarks
          : suggestedDefault;

      return {
        type,
        language,
        questionText: questionText || questionTextUr,
        questionTextUr,
        options,
        correctOptionIndex,
        answerText,
        marks,
        difficulty,
      };
    })
    .filter((q) => Boolean(q.questionText || q.questionTextUr));
}
