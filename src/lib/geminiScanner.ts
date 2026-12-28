import { getSharedAiKey } from './dataService.ts';
import type { DifficultyLevel, LanguageMode, QuestionType } from '../types/index.ts';

export const GEMINI_SCANNER_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_API_KEY_STORAGE_KEY = 'parchapro_gemini_api_key';

const SERVER_EXTRACT_ENDPOINT = '/api/extract-questions';
const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_GENERATE_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const RETRY_DELAYS_MS = [1000, 2500];
const REQUEST_TIMEOUT_MS = 25000;

export type GeminiKeySource = 'shared' | 'localStorage' | 'env' | 'none';

export interface ResolvedGeminiKey {
  key: string;
  source: GeminiKeySource;
}

export interface AvailableTypeSpec {
  key: string;
  label: string;
  defaultMarks: number;
}

export interface ExtractQuestionsParams {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  className?: string;
  subjectName?: string;
  chapterName?: string;
  typeHint?: string;
  languageHint?: string;
  availableTypes?: AvailableTypeSpec[];
}

export interface ExtractedQuestionItem {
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

export class MissingBrowserKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingBrowserKeyError';
  }
}

interface InteractionContentPart {
  type?: string;
  text?: string;
}

interface InteractionStep {
  type?: string;
  content?: InteractionContentPart[];
}

interface GeminiInteractionResponse {
  output_text?: string;
  steps?: InteractionStep[];
  outputs?: InteractionContentPart[];
  status?: string;
  error?: {
    code?: unknown;
    status?: unknown;
    message?: unknown;
  };
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
  promptFeedback?: { blockReason?: string };
}

export function getStoredGeminiApiKey(): string {
  try {
    return (window.localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function getEnvGeminiApiKey(): string {
  const raw = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || '';
  return raw.trim();
}

export function resolveGeminiApiKey(): ResolvedGeminiKey {
  const stored = getStoredGeminiApiKey();
  if (stored) {
    return { key: stored, source: 'localStorage' };
  }
  const envKey = getEnvGeminiApiKey();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  return { key: '', source: 'none' };
}

export async function resolveGeminiApiKeyAsync(
  options?: { forceRefresh?: boolean }
): Promise<ResolvedGeminiKey> {
  const sharedKey = await getSharedAiKey(Boolean(options?.forceRefresh));
  if (sharedKey) {
    return { key: sharedKey, source: 'shared' };
  }
  return resolveGeminiApiKey();
}

export function saveGeminiApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error('Please enter a valid Gemini API key before saving.');
  }
  try {
    window.localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, trimmed);
  } catch {
    throw new Error('Could not save the API key in browser storage. Check browser privacy settings.');
  }
  return trimmed;
}

export function clearGeminiApiKey(): void {
  try {
    window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isQuotaError(status: number, errStatus: string, message: string): boolean {
  const combined = `${errStatus} ${message}`.toLowerCase();
  return (
    status === 429 ||
    combined.includes('resource_exhausted') ||
    combined.includes('quota') ||
    combined.includes('rate limit')
  );
}

function isTransientError(status: number, errStatus: string, message: string): boolean {
  const combined = `${errStatus} ${message}`.toLowerCase();
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    combined.includes('high demand') ||
    combined.includes('overloaded') ||
    combined.includes('unavailable') ||
    combined.includes('deadline') ||
    combined.includes('try again later')
  );
}

function isAuthError(status: number, errStatus: string, message: string): boolean {
  const combined = `${errStatus} ${message}`.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    combined.includes('api_key_invalid') ||
    combined.includes('api key not valid') ||
    combined.includes('unauthenticated') ||
    combined.includes('permission_denied')
  );
}

function buildTypeCatalog(params: ExtractQuestionsParams): {
  typeHint: string;
  languageHint: string;
  allowedTypesMap: Map<string, AvailableTypeSpec>;
  typeCatalogSummary: string;
} {
  const typeHintRaw = (params.typeHint || 'auto').trim().toLowerCase();
  const typeHint = /^[a-z0-9_]{2,40}$/.test(typeHintRaw) ? typeHintRaw : 'auto';
  const languageHint = (params.languageHint || 'auto').trim().slice(0, 40);

  const defaultTypeCatalog: AvailableTypeSpec[] = [
    { key: 'mcq', label: 'MCQs (Objective)', defaultMarks: 1 },
    { key: 'short', label: 'Short Questions', defaultMarks: 2 },
    { key: 'long', label: 'Long Questions', defaultMarks: 5 },
    { key: 'grammar_en', label: 'English Grammar', defaultMarks: 2 },
    { key: 'grammar_ur', label: 'Urdu Grammar', defaultMarks: 2 },
  ];
  const allowedTypesMap = new Map<string, AvailableTypeSpec>();
  defaultTypeCatalog.forEach((t) => allowedTypesMap.set(t.key, t));

  if (Array.isArray(params.availableTypes)) {
    params.availableTypes.slice(0, 30).forEach((entry) => {
      const key = String(entry.key || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .slice(0, 40);
      if (!/^[a-z0-9_]{2,40}$/.test(key)) return;
      const label = String(entry.label || key).trim().slice(0, 80) || key;
      const dm = Number(entry.defaultMarks);
      allowedTypesMap.set(key, {
        key,
        label,
        defaultMarks: Number.isFinite(dm) && dm >= 0.5 && dm <= 100 ? dm : 2,
      });
    });
  }
  if (typeHint !== 'auto' && !allowedTypesMap.has(typeHint)) {
    allowedTypesMap.set(typeHint, { key: typeHint, label: typeHint, defaultMarks: 2 });
  }

  const typeCatalogSummary = Array.from(allowedTypesMap.values())
    .map((t) => `"${t.key}" (${t.label})`)
    .join(', ');

  return { typeHint, languageHint, allowedTypesMap, typeCatalogSummary };
}

function normalizeExtractedItems(
  rawItems: unknown,
  typeHint: string,
  allowedTypesMap: Map<string, AvailableTypeSpec>
): ExtractedQuestionItem[] {
  if (!Array.isArray(rawItems)) {
    throw new Error(
      'Unexpected output format from Gemini (expected a list of questions). Please try again.'
    );
  }

  const validLangs = new Set(['en', 'ur', 'bilingual']);
  const validDiffs = new Set(['easy', 'medium', 'hard']);

  return rawItems
    .slice(0, 60)
    .map((rawItem) => {
      const item = (rawItem || {}) as Record<string, unknown>;
      const cleanedCandidate = String(item.type || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .slice(0, 40);
      const fallbackType = typeHint !== 'auto' ? typeHint : 'short';
      const type = allowedTypesMap.has(cleanedCandidate) ? cleanedCandidate : fallbackType;
      const language = (
        validLangs.has(String(item.language)) ? String(item.language) : 'en'
      ) as LanguageMode;
      const difficulty = (
        validDiffs.has(String(item.difficulty)) ? String(item.difficulty) : 'medium'
      ) as DifficultyLevel;
      const questionText = String(item.questionText || '').trim().slice(0, 2000);
      const questionTextUr = String(item.questionTextUr || '').trim().slice(0, 2000);
      const options =
        type === 'mcq' && Array.isArray(item.options)
          ? item.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 500))
          : [];
      while (type === 'mcq' && options.length < 4) options.push('');
      const correctOptionIndex =
        type === 'mcq' ? Math.min(3, Math.max(0, Number(item.correctOptionIndex) || 0)) : undefined;
      const answerText = String(item.answerText || '').trim().slice(0, 4000);
      const rawMarks = Number(item.marks);
      const suggestedDefault = allowedTypesMap.get(type)?.defaultMarks ?? 2;
      const marks =
        Number.isFinite(rawMarks) && rawMarks >= 0.5 && rawMarks <= 100 ? rawMarks : suggestedDefault;

      return {
        type: type as QuestionType,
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

function extractInteractionOutputText(data: GeminiInteractionResponse): string {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (Array.isArray(data.steps) && data.steps.length > 0) {
    const textParts: string[] = [];
    let collecting = false;
    outer: for (let i = data.steps.length - 1; i >= 0; i -= 1) {
      const step = data.steps[i];
      if (!step) continue;
      if (step.type === 'user_input') break;
      if (step.type === 'thought') continue;
      if (step.type !== 'model_output') {
        if (collecting) break;
        continue;
      }
      const content = Array.isArray(step.content) ? step.content : [];
      for (let j = content.length - 1; j >= 0; j -= 1) {
        const item = content[j];
        if (item?.type === 'text') {
          collecting = true;
          textParts.push(typeof item.text === 'string' ? item.text : '');
        } else if (collecting) {
          break outer;
        }
      }
    }
    const joined = textParts.reverse().join('').trim();
    if (joined) return joined;
  }

  if (Array.isArray(data.outputs) && data.outputs.length > 0) {
    const joined = data.outputs
      .filter((item) => item?.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text || '')
      .join('')
      .trim();
    if (joined) return joined;
  }

  return '';
}

function parseJsonModelArray(
  rawModelText: string,
  typeHint: string,
  allowedTypesMap: Map<string, AvailableTypeSpec>
): ExtractedQuestionItem[] {
  const cleanedJson = rawModelText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsedItems: unknown;
  try {
    parsedItems = JSON.parse(cleanedJson);
  } catch {
    throw new Error(
      'Could not parse extracted questions from Gemini output. Try a clearer photo or select a specific Question Focus.'
    );
  }
  return normalizeExtractedItems(parsedItems, typeHint, allowedTypesMap);
}

/**
 * Attempts extraction via the app's own /api/extract-questions route (used in
 * AI Studio preview and server-backed deployments where server.ts runs).
 * Returns `{ available: false }` on static-only hosts (Firebase Hosting,
 * GitHub Pages, Netlify without functions) so the caller can seamlessly run
 * direct browser-to-Gemini REST extraction instead.
 */
async function tryAppBackendExtract(
  params: ExtractQuestionsParams,
  cleanBase64: string,
  typeHint: string,
  allowedTypesMap: Map<string, AvailableTypeSpec>
): Promise<{ available: true; questions: ExtractedQuestionItem[] } | { available: false }> {
  let res: Response;
  try {
    res = await fetch(SERVER_EXTRACT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: cleanBase64,
        mimeType: params.mimeType,
        className: params.className || '',
        subjectName: params.subjectName || '',
        chapterName: params.chapterName || '',
        typeHint: params.typeHint || 'auto',
        languageHint: params.languageHint || 'auto',
        availableTypes: params.availableTypes || [],
      }),
    });
  } catch {
    return { available: false };
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');

  // Static hosting (Firebase Hosting / GitHub Pages) returns HTML or 404/405 for POST /api/*
  if (!isJson) {
    if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
      return { available: false };
    }
    throw new Error(`Unexpected response from scanner server (HTTP ${res.status}).`);
  }

  const payload = (await res.json()) as { questions?: unknown; error?: string };

  if (!res.ok) {
    // If server has no GEMINI_API_KEY configured, allow browser key fallback
    if (
      res.status === 503 &&
      (payload.error || '').toLowerCase().includes('gemini_api_key is not configured')
    ) {
      return { available: false };
    }
    if (res.status === 413) {
      throw new Error('This photo is too large to upload. Try a smaller or cropped image.');
    }
    throw new Error(
      payload.error || `Could not extract questions (HTTP ${res.status}). Please try again.`
    );
  }

  if (payload.error) {
    throw new Error(payload.error);
  }

  return {
    available: true,
    questions: normalizeExtractedItems(payload.questions || [], typeHint, allowedTypesMap),
  };
}

async function callDirectGeminiEndpoint(
  endpoint: string,
  apiKey: string,
  requestBody: Record<string, unknown>
): Promise<{ status: number; ok: boolean; data: Record<string, unknown>; unsupportedPath: boolean }> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) {
      await sleep(RETRY_DELAYS_MS[attempt - 1]);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (err) {
      window.clearTimeout(timer);
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort && attempt < RETRY_DELAYS_MS.length) {
        continue;
      }
      if (isAbort) {
        throw new Error(
          `Request to ${GEMINI_SCANNER_MODEL} timed out. Please try a clearer or smaller cropped photo.`
        );
      }
      throw new Error(
        'Network error reaching Gemini API. Check your internet connection and try again.'
      );
    } finally {
      window.clearTimeout(timer);
    }

    const rawText = await res.text();
    let parsedEnvelope: Record<string, unknown> = {};
    try {
      parsedEnvelope = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      if (!res.ok) {
        if (isTransientError(res.status, '', rawText) && attempt < RETRY_DELAYS_MS.length) {
          continue;
        }
        throw new Error(
          `Gemini returned an unreadable error response (HTTP ${res.status}). Please try again.`
        );
      }
      throw new Error(
        `Could not parse Gemini response JSON (HTTP ${res.status}). Please try again.`
      );
    }

    if (!res.ok) {
      const errObj = (parsedEnvelope.error || {}) as {
        status?: unknown;
        message?: unknown;
      };
      const errStatus = String(errObj.status || '');
      const errMsg = String(errObj.message || `HTTP ${res.status}`);

      if (res.status === 404 && errMsg.toLowerCase().includes('unsupported gemini api path')) {
        return { status: res.status, ok: false, data: parsedEnvelope, unsupportedPath: true };
      }
      if (isQuotaError(res.status, errStatus, errMsg)) {
        throw new Error(
          `Gemini quota or rate limit reached (HTTP ${res.status}). Please wait a moment or check your API key quota. Your saved key was kept unchanged.`
        );
      }
      if (isTransientError(res.status, errStatus, errMsg)) {
        if (attempt < RETRY_DELAYS_MS.length) {
          continue;
        }
        throw new Error(
          `${GEMINI_SCANNER_MODEL} is temporarily experiencing high demand (HTTP ${res.status}). Please try again in a few seconds. Your saved key was kept unchanged.`
        );
      }
      if (isAuthError(res.status, errStatus, errMsg)) {
        throw new Error(
          `Invalid or unauthorized Gemini API key (HTTP ${res.status}): ${errMsg}. Your saved key was kept unchanged — use "Change / Clear API Key" to replace it.`
        );
      }
      return { status: res.status, ok: false, data: parsedEnvelope, unsupportedPath: false };
    }

    return { status: res.status, ok: true, data: parsedEnvelope, unsupportedPath: false };
  }

  throw new Error(`${GEMINI_SCANNER_MODEL} is temporarily unavailable. Please try again in a moment.`);
}

async function extractDirectlyFromBrowser(
  params: ExtractQuestionsParams,
  cleanBase64: string,
  typeHint: string,
  languageHint: string,
  allowedTypesMap: Map<string, AvailableTypeSpec>,
  typeCatalogSummary: string
): Promise<ExtractedQuestionItem[]> {
  // Resolve shared admin key (Firestore appConfig/aiSettings) first, then localStorage, then VITE_GEMINI_API_KEY.
  // Never overwrite or clear any saved key on error responses.
  const { key: apiKey } = await resolveGeminiApiKeyAsync();
  if (!apiKey) {
    throw new MissingBrowserKeyError(
      'No shared Gemini API key is configured yet. An admin can paste one in Admin Panel → AI Settings to enable scanning for all signed-in users.'
    );
  }

  const systemInstructionText = [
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
    'If no items are legible, return an empty array.',
  ].join(' ');

  const userPrompt = [
    'Extract all exam items from this image.',
    `Target Class: ${params.className || 'Not specified'}.`,
    `Target Subject: ${params.subjectName || 'Not specified'}.`,
    `Target Chapter: ${params.chapterName || 'Not specified'}.`,
    `Type focus hint: ${typeHint}.`,
    `Language hint: ${languageHint}.`,
    `Allowed type keys: ${Array.from(allowedTypesMap.keys()).join(', ')}.`,
  ].join(' ');

  // 1) Try official Interactions REST API first (supports modern keys & multimodal JSON schema)
  const interactionsResult = await callDirectGeminiEndpoint(GEMINI_INTERACTIONS_ENDPOINT, apiKey, {
    model: GEMINI_SCANNER_MODEL,
    system_instruction: systemInstructionText,
    input: [
      {
        type: 'image',
        mime_type: params.mimeType,
        data: cleanBase64,
      },
      {
        type: 'text',
        text: userPrompt,
      },
    ],
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            language: { type: 'string', enum: ['en', 'ur', 'bilingual'] },
            questionText: { type: 'string' },
            questionTextUr: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctOptionIndex: { type: 'integer' },
            answerText: { type: 'string' },
            marks: { type: 'number' },
            difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
          },
          required: ['type', 'language', 'questionText', 'marks', 'difficulty'],
        },
      },
    },
  });

  if (interactionsResult.ok) {
    const responseData = interactionsResult.data as GeminiInteractionResponse;
    const rawModelText = extractInteractionOutputText(responseData);
    if (!rawModelText) {
      throw new Error(
        `Gemini returned an empty response (${responseData.status || 'no content'}). Try a clearer, brighter photo.`
      );
    }
    return parseJsonModelArray(rawModelText, typeHint, allowedTypesMap);
  }

  // 2) Fallback to direct generateContent REST API on external browsers if /v1beta/interactions isn't available
  if (interactionsResult.unsupportedPath || interactionsResult.status === 404) {
    const generateResult = await callDirectGeminiEndpoint(GEMINI_GENERATE_ENDPOINT, apiKey, {
      systemInstruction: { parts: [{ text: systemInstructionText }] },
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: params.mimeType, data: cleanBase64 } },
            { text: userPrompt },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              language: { type: 'STRING', enum: ['en', 'ur', 'bilingual'] },
              questionText: { type: 'STRING' },
              questionTextUr: { type: 'STRING' },
              options: { type: 'ARRAY', items: { type: 'STRING' } },
              correctOptionIndex: { type: 'INTEGER' },
              answerText: { type: 'STRING' },
              marks: { type: 'NUMBER' },
              difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
            },
            required: ['type', 'language', 'questionText', 'marks', 'difficulty'],
          },
        },
      },
    });

    if (generateResult.ok) {
      const responseData = generateResult.data as GeminiGenerateContentResponse;
      if (responseData.promptFeedback?.blockReason) {
        throw new Error(
          `Image could not be processed (reason: ${responseData.promptFeedback.blockReason}). Try a clearer photo.`
        );
      }
      const candidate = responseData.candidates?.[0];
      const rawModelText = (candidate?.content?.parts || [])
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim();
      if (!rawModelText) {
        throw new Error(
          `Gemini returned an empty response (${candidate?.finishReason || 'no content'}). Try a clearer, brighter photo.`
        );
      }
      return parseJsonModelArray(rawModelText, typeHint, allowedTypesMap);
    }

    const genErr = (generateResult.data.error || {}) as { message?: unknown };
    throw new Error(
      `Gemini API error (HTTP ${generateResult.status}): ${String(genErr.message || 'Request failed')}`
    );
  }

  const intErr = (interactionsResult.data.error || {}) as { message?: unknown };
  throw new Error(
    `Gemini API error (HTTP ${interactionsResult.status}): ${String(intErr.message || 'Request failed')}`
  );
}

export async function extractQuestionsFromImage(
  params: ExtractQuestionsParams
): Promise<ExtractedQuestionItem[]> {
  const cleanBase64 = params.imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
  if (!cleanBase64) {
    throw new Error('Image data is empty. Please upload a valid photo.');
  }

  const { typeHint, languageHint, allowedTypesMap, typeCatalogSummary } = buildTypeCatalog(params);

  // Use the built-in app backend automatically when present (AI Studio preview &
  // AI Studio Published/Shared URL). On static-only hosts like Firebase Hosting
  // where /api/extract-questions is not served, automatically run the direct
  // browser Gemini REST API using localStorage key (first) or VITE_GEMINI_API_KEY.
  const serverAttempt = await tryAppBackendExtract(params, cleanBase64, typeHint, allowedTypesMap);
  if (serverAttempt.available) {
    return serverAttempt.questions;
  }

  return extractDirectlyFromBrowser(
    params,
    cleanBase64,
    typeHint,
    languageHint,
    allowedTypesMap,
    typeCatalogSummary
  );
}
