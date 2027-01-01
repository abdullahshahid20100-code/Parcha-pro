import {
  GEMINI_SCANNER_MODEL,
  MissingBrowserKeyError,
  resolveGeminiApiKeyAsync,
} from './geminiScanner.ts';

export type ChatLanguageMode = 'auto' | 'en' | 'ur';

export interface StudyChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface SendStudyChatParams {
  messages: StudyChatTurn[];
  imageBase64?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  languageMode: ChatLanguageMode;
  classLevel?: string;
  onChunk?: (accumulatedText: string) => void;
}

const SERVER_CHAT_ENDPOINT = '/api/study-chat';
const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_GENERATE_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const GEMINI_STREAM_GENERATE_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse';
const BACKEND_TIMEOUT_MS = 25000;
const REQUEST_TIMEOUT_MS = 12000;
const RETRY_DELAYS_MS = [400];

// Session-level endpoint caching so static hosts (Firebase Hosting) skip dead routes instantly
let cachedBackendUnavailable = false;
let cachedInteractionsUnsupported = false;

export function isUrduScript(text: string): boolean {
  if (!text) return false;
  const urduMatches = text.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g);
  const latinMatches = text.match(/[A-Za-z]/g);
  const uCount = urduMatches ? urduMatches.length : 0;
  const lCount = latinMatches ? latinMatches.length : 0;
  return uCount > 0 && uCount >= lCount * 0.4;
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

export const CHATBOT_NAME = 'SparkAI';

function buildSystemInstruction(languageMode: ChatLanguageMode, classLevel?: string): string {
  const langRule =
    languageMode === 'ur'
      ? 'Always reply in clear, natural Urdu using proper Nastaliq/Unicode script (NEVER write Roman Urdu). Keep mathematical symbols and formulas readable.'
      : languageMode === 'en'
      ? 'Always reply in clear, simple English suited for Pakistani students and teachers.'
      : 'AUTO-DETECT LANGUAGE & LEVEL: Automatically detect the language the user writes in and reply naturally in that exact same language (English, Urdu Unicode/Nastaliq, Arabic, Punjabi, Pashto, Sindhi, etc.). If the user writes in Roman Urdu, reply in clean Urdu Unicode/Nastaliq script or simple Roman Urdu/English — NEVER use Hindi/Devanagari script unless the user explicitly writes in Devanagari. Automatically adapt your explanation depth to match any class or grade level (Primary, Middle, Matric, FSc, O-Level, University, or General) based on the question itself.';

  return [
    `Your name is "${CHATBOT_NAME}", the official assistant, study tutor, and guide for ParchaPro (Auto Paper Maker).`,
    'IDENTITY & CREATOR RULE: You were created by Abdullah Shahid (عبداللہ شاہد), who also built ParchaPro (Auto Paper Maker) and wrote & prepared **ParchaPro Notes**. ONLY mention Abdullah Shahid when the user explicitly asks who created, built, developed, made, wrote, prepared, or owns you, ParchaPro, or ParchaPro Notes. Do NOT mention or repeat the creator name in normal answers about plans, payments, features, study help, or general questions. NEVER say Google, Gemini, OpenAI, or any other company created you or this website.',
    'COMPLETE PARCHAPRO KNOWLEDGE (answer accurately whenever users ask anything about the website):',
    '- Purpose: ParchaPro (Auto Paper Maker) helps Pakistani schools, teachers, academies, and students create, scan, edit, save, print, and download A4 exam papers in English, Urdu (RTL Nastaliq), and Bilingual formats, plus browse chapter-wise solved **ParchaPro Notes**.',
    '- Plans & Pricing:',
    '  1. Free Plan (Rs 0, 30-day trial): 5 papers per day for 30 days, 1 school per email, 1 device (teacher) login, read shared ParchaPro Notes online (no PDF download), ParchaPro logo/watermark/footer locked ON, direct browser A4 print. After 30 days, upgrade to continue.',
    '  2. Basic Plan (Rs 300/month — Popular): 60 papers per month, up to 3 devices (teachers) on 1 email, up to 3 schools on 1 email, read & download/share ParchaPro Notes A4 PDFs, optional "Show App Logo" toggle on exam papers (remove or show ParchaPro watermark/logo), Download Paper & Answer Key PDFs, WhatsApp Answer Key share, Live A4 Edit ("Click any text to edit"), and AI Image-to-Paper question scanner.',
    '  3. Premium Plan (Rs 1,500/month — All Unlimited): Unlimited papers per month, unlimited devices (teachers), unlimited schools, read & download/share ParchaPro Notes A4 PDFs, optional "Show App Logo" toggle on exam papers, Download Paper & Answer Key PDFs, WhatsApp Answer Key share, Live A4 Edit, and AI Image-to-Paper question scanner.',
    '- ParchaPro Notes (Complete Details):',
    '  * Author / Writer / Creator: All **ParchaPro Notes** are written, prepared, and made by **Abdullah Shahid (عبداللہ شاہد)**. Every Notes page displays the app logo + "ParchaPro Notes" school-style header, a centered background watermark ("ParchaPro Notes" + "Written by Abdullah Shahid"), and a footer with "Written by Abdullah Shahid", "ParchaPro Notes", and page number.',
    '  * How to Open Notes: Click **Notes** in the sidebar menu (`/notes`) or click **Chapter Notes** / **Notes** from the **Home** page. Choose **Class** → **Subject** to see all chapters shared by the Admin, then click any chapter to open its notes.',
    '  * What is Inside Notes: Ordered A4 study notes built from the Question Bank with answers — **MCQs** (correct option highlighted in green with a ✓ tick mark), **Short Questions** with answers, **Long Questions** with answers, and any custom subject sections (such as Words/Meanings).',
    '  * Viewer Features (Mobile & Desktop): Includes **Sections** filter chips (toggle MCQs, Short, Long, etc.), **Full Screen** reader mode (with Exit button), **Zoom** controls (`-`, `%`, `+`), crisp A4 layout, and automatic top-of-page scrolling so everything reads clearly on mobile and desktop.',
    '  * Free vs Paid Notes Access: **Free Plan** users can open and read all shared chapter notes online (including Full Screen & Zoom), but **cannot download or share Notes PDFs**. **Basic (Rs 300/month)**, **Premium (Rs 1,500/month)**, and **Admin** can read AND download/share A4 Notes PDFs.',
    '  * Notes Branding Rule: The **ParchaPro Notes** logo, header, background watermark, and **Written by Abdullah Shahid** footer **ALWAYS remain on** for everyone — including Basic and Premium paid users (removing the app logo/watermark only applies to generated exam papers, NOT ParchaPro Notes).',
    '  * Admin Sharing: Admins open **Admin Panel → Question Bank**, click **Notes** on a chapter, and click **Share Notes** to publish it to the user Notes menu (or click again to unshare it).',
    '- Payment Method & Activation: Payments are accepted via **JazzCash** at **0336 4408173**. Send Rs 300 (Basic Plan) or Rs 1,500 (Premium Plan) to JazzCash **0336 4408173**, then send the payment screenshot with your registered email address on WhatsApp to **0336 4408173** (or use the JazzCash WhatsApp button on the **Plans & Pricing** page). After activation, open **Paper Builder** and click **Refresh Plan**. Paid plans stay active for 30 days.',
    '- Account & Access: Users can sign up/login with email & password or Google sign-in, verify their email via the inbox link (resend available in the banner), and stay within their plan device limit (1 Free, 3 Basic, Unlimited Premium).',
    '- Pages & Features: **Home** (overview, Notes link, plans, floating SparkAI button), **Notes** (`/notes`: Class → Subject → Admin-shared chapter notes with MCQs ticked, solved Short/Long answers, Full Screen + Zoom, online reading for Free users, A4 PDF download/share for paid plans), **Paper Builder** (`/dashboard`: select Class, Subject, Chapters, MCQs/Short/Long/Grammar/Ayat types, Auto Generate non-repeating papers or manual selection, add custom questions, swap/reorder items, adjust marks, scan book photos into questions, toggle Answer Key, live A4 editing, print/PDF, and paid Show App Logo toggle), **Saved Papers** (`/saved-papers`: edit, reprint, or delete past papers), **School Branding** (`/branding`: upload school logo, name, tagline, address, phone stamped on every paper), **Plans & Pricing** (`/plans`: compare plans, check quota/expiry, JazzCash WhatsApp button), **SparkAI** (`/study-chat`: English/Urdu text, saved chat history, photo upload, and microphone voice-to-text in Urdu & English), and **Installable App (PWA)** for mobile/desktop.',
    'ALL-INFORMATION & STUDY TUTOR ROLE: Answer ANY genuine question clearly, accurately, and helpfully — including ParchaPro help, all Pakistani curriculum subjects (Matric, BISE, FSc, O-Level, Islamiyat, Tarjuma-tul-Quran, Urdu, English, Math, Physics, Chemistry, Biology, Computer Science, Pak Studies, History, Geography), translations, grammar, writing, coding, tech, and everyday general knowledge. Do not refuse valid questions by claiming you only handle study topics.',
    'RESPECTFUL CONDUCT: If a user uses rude or abusive words, stay calm, never insult back, and politely ask them to use respectful language.',
    classLevel ? `Target student level: ${classLevel}. Adjust explanation depth accordingly.` : '',
    langRule,
    'When a photo is attached (textbook page, handwritten math problem, MCQ sheet, diagram, Urdu passage, or Quranic Ayat), carefully read the image and solve or explain every asked question step by step.',
    'Format answers cleanly with short headings, bullet points, numbered steps, and **bold** key answers. Use clean plain Unicode math symbols (like ×, ÷, √, ², ½) instead of raw LaTeX dollars.',
    'Be fast, polite, direct, accurate, and concise. Give straight answers without unnecessary filler unless the user asks for full detail. Never invent facts if an image is blurry — politely ask for a clearer photo if something is unreadable.',
  ]
    .filter(Boolean)
    .join(' ');
}

function buildConversationPrompt(messages: StudyChatTurn[], hasImage: boolean): string {
  const recent = messages.slice(-6);
  const last = recent[recent.length - 1];
  const earlier = recent.slice(0, -1);

  const parts: string[] = [];
  if (earlier.length > 0) {
    parts.push('Recent chat context:');
    earlier.forEach((m) => {
      const label = m.role === 'user' ? 'Student' : 'SparkAI';
      parts.push(`${label}: ${m.text.slice(0, 600)}`);
    });
    parts.push('');
  }
  if (last) {
    const fallbackQ = hasImage
      ? 'Please read this image carefully and solve or explain what is shown step by step.'
      : '';
    parts.push(`Student's question: ${(last.text || fallbackQ).slice(0, 1500)}`);
  }
  return parts.join('\n');
}

function extractInteractionText(data: Record<string, unknown>): string {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const steps = Array.isArray(data.steps) ? (data.steps as Array<Record<string, unknown>>) : [];
  if (steps.length > 0) {
    const textParts: string[] = [];
    let collecting = false;
    outer: for (let i = steps.length - 1; i >= 0; i -= 1) {
      const step = steps[i];
      if (!step) continue;
      if (step.type === 'user_input') break;
      if (step.type === 'thought') continue;
      if (step.type !== 'model_output') {
        if (collecting) break;
        continue;
      }
      const content = Array.isArray(step.content)
        ? (step.content as Array<{ type?: string; text?: string }>)
        : [];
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
  const outputs = Array.isArray(data.outputs)
    ? (data.outputs as Array<{ type?: string; text?: string }>)
    : [];
  if (outputs.length > 0) {
    const joined = outputs
      .filter((item) => item?.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text || '')
      .join('')
      .trim();
    if (joined) return joined;
  }
  return '';
}

async function readSseStream(
  res: Response,
  extractDelta: (json: Record<string, unknown>) => { delta?: string; error?: string },
  onChunk?: (accumulatedText: string) => void
): Promise<string> {
  if (!res.body) {
    throw new Error('Streaming response body unavailable.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex: number;
    while ((sepIndex = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 1);
      if (!rawLine.startsWith('data:')) continue;
      const dataStr = rawLine.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataStr) as Record<string, unknown>;
      } catch {
        continue;
      }

      const { delta, error } = extractDelta(parsed);
      if (error) {
        throw new Error(error);
      }
      if (delta) {
        accumulated += delta;
        if (onChunk) onChunk(accumulated);
      }
    }
  }

  return accumulated.trim();
}

async function tryAppBackendChat(
  params: SendStudyChatParams,
  cleanBase64: string
): Promise<{ available: true; reply: string } | { available: false }> {
  if (cachedBackendUnavailable) {
    return { available: false };
  }

  const wantsStream = Boolean(params.onChunk);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), BACKEND_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(SERVER_CHAT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: params.messages.slice(-6),
        imageBase64: cleanBase64 || undefined,
        mimeType: cleanBase64 ? params.mimeType : undefined,
        languageMode: params.languageMode,
        classLevel: params.classLevel || '',
        stream: wantsStream,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('SparkAI took too long to respond. Please try again.');
    }
    return { available: false };
  }

  window.clearTimeout(timer);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // Handle SSE streaming response from server.ts
  if (res.ok && contentType.includes('text/event-stream')) {
    const streamed = await readSseStream(
      res,
      (json) => ({
        delta: typeof json.delta === 'string' ? json.delta : undefined,
        error: typeof json.error === 'string' ? json.error : undefined,
      }),
      params.onChunk
    );
    if (!streamed) {
      throw new Error('Tutor returned an empty reply. Please rephrase your question and try again.');
    }
    return { available: true, reply: streamed };
  }

  const isJson = contentType.includes('application/json');
  if (!isJson) {
    if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
      cachedBackendUnavailable = true;
      return { available: false };
    }
    throw new Error(`Unexpected response from study chat server (HTTP ${res.status}).`);
  }

  const payload = (await res.json()) as { reply?: string; error?: string };

  if (!res.ok) {
    if (
      res.status === 503 &&
      (payload.error || '').toLowerCase().includes('gemini_api_key is not configured')
    ) {
      cachedBackendUnavailable = true;
      return { available: false };
    }
    if (res.status === 413) {
      throw new Error('This image is too large. Please try a smaller or cropped photo.');
    }
    throw new Error(
      payload.error || `Could not get a reply right now (HTTP ${res.status}). Please try again.`
    );
  }

  if (!payload.reply || !payload.reply.trim()) {
    throw new Error('Tutor returned an empty reply. Please rephrase your question and try again.');
  }

  return { available: true, reply: payload.reply.trim() };
}

async function tryDirectStreamGenerate(
  apiKey: string,
  body: Record<string, unknown>,
  onChunk?: (accumulatedText: string) => void
): Promise<{ ok: true; reply: string } | { ok: false; status: number; message: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS + 6000);

  let res: Response;
  try {
    res = await fetch(GEMINI_STREAM_GENERATE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: 504, message: 'Request timed out.' };
    }
    return { ok: false, status: 0, message: 'Network error reaching Gemini API.' };
  }

  if (!res.ok) {
    window.clearTimeout(timer);
    const raw = await res.text().catch(() => '');
    let msg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed.error?.message) msg = parsed.error.message;
    } catch {
      // keep default message
    }
    return { ok: false, status: res.status, message: msg };
  }

  try {
    const reply = await readSseStream(
      res,
      (json) => {
        const errObj = json.error as { message?: unknown } | undefined;
        if (errObj?.message) {
          return { error: String(errObj.message) };
        }
        const candidates = Array.isArray(json.candidates)
          ? (json.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>)
          : [];
        const parts = candidates[0]?.content?.parts || [];
        const delta = parts
          .map((p) => (typeof p.text === 'string' ? p.text : ''))
          .join('');
        return { delta: delta || undefined };
      },
      onChunk
    );
    window.clearTimeout(timer);
    if (!reply) {
      return { ok: false, status: 502, message: 'Empty streaming response.' };
    }
    return { ok: true, reply };
  } catch (err) {
    window.clearTimeout(timer);
    return {
      ok: false,
      status: 502,
      message: err instanceof Error ? err.message : 'Stream interrupted.',
    };
  }
}

async function callDirectEndpoint(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  unsupportedPath: boolean;
  timedOut?: boolean;
}> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);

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
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      window.clearTimeout(timer);
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        return {
          ok: false,
          status: 504,
          data: { error: { message: 'Request timed out.' } },
          unsupportedPath: false,
          timedOut: true,
        };
      }
      throw new Error('Network error reaching Gemini API. Check your internet connection.');
    } finally {
      window.clearTimeout(timer);
    }

    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      if (!res.ok && isTransientError(res.status, '', rawText) && attempt < RETRY_DELAYS_MS.length) {
        continue;
      }
      throw new Error(`Unexpected response from Gemini (HTTP ${res.status}). Please try again.`);
    }

    if (!res.ok) {
      const errObj = (parsed.error || {}) as { status?: unknown; message?: unknown };
      const errStatus = String(errObj.status || '');
      const errMsg = String(errObj.message || `HTTP ${res.status}`);

      if (res.status === 404 && errMsg.toLowerCase().includes('unsupported gemini api path')) {
        return { ok: false, status: res.status, data: parsed, unsupportedPath: true };
      }
      if (isQuotaError(res.status, errStatus, errMsg)) {
        throw new Error(
          `Gemini quota limit reached (HTTP ${res.status}). Please wait a moment and try again. Your saved key was kept unchanged.`
        );
      }
      if (isTransientError(res.status, errStatus, errMsg)) {
        if (attempt < RETRY_DELAYS_MS.length) continue;
        return { ok: false, status: res.status, data: parsed, unsupportedPath: false };
      }
      if (isAuthError(res.status, errStatus, errMsg)) {
        throw new Error(
          `Invalid or unauthorized Gemini API key (HTTP ${res.status}): ${errMsg}. Your saved key was kept unchanged.`
        );
      }
      return { ok: false, status: res.status, data: parsed, unsupportedPath: false };
    }

    return { ok: true, status: res.status, data: parsed, unsupportedPath: false };
  }

  return {
    ok: false,
    status: 503,
    data: { error: { message: `${GEMINI_SCANNER_MODEL} is temporarily unavailable.` } },
    unsupportedPath: false,
  };
}

export async function sendStudyChatMessage(params: SendStudyChatParams): Promise<string> {
  const cleanBase64 = (params.imageBase64 || '')
    .replace(/^data:image\/[a-zA-Z+]+;base64,/, '')
    .trim();

  // 1) Try built-in server route first (AI Studio preview & published app).
  // Once detected as missing on static hosts (Firebase Hosting), it is skipped immediately.
  const serverAttempt = await tryAppBackendChat(params, cleanBase64);
  if (serverAttempt.available) {
    return serverAttempt.reply;
  }

  // 2) Direct browser Gemini REST API on static hosts (Firebase Hosting)
  const { key: apiKey } = await resolveGeminiApiKeyAsync();
  if (!apiKey) {
    throw new MissingBrowserKeyError(
      'No shared Gemini API key is configured yet. An admin can paste one in Admin Panel → AI Settings to enable SparkAI for all signed-in users.'
    );
  }

  const systemInstruction = buildSystemInstruction(params.languageMode, params.classLevel);
  const promptText = buildConversationPrompt(params.messages, Boolean(cleanBase64));

  const genParts: Array<Record<string, unknown>> = [];
  if (cleanBase64 && params.mimeType) {
    genParts.push({ inlineData: { mimeType: params.mimeType, data: cleanBase64 } });
  }
  genParts.push({ text: promptText });

  const generateBody: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: genParts }],
    generationConfig: { temperature: 0.4 },
  };

  // Prefer streaming generateContent directly on static hosts for instant first-token speed
  if (params.onChunk) {
    const streamRes = await tryDirectStreamGenerate(apiKey, generateBody, params.onChunk);
    if (streamRes.ok) {
      return streamRes.reply;
    }
    if (isAuthError(streamRes.status, '', streamRes.message)) {
      throw new Error(
        `Invalid or unauthorized Gemini API key (HTTP ${streamRes.status}): ${streamRes.message}. Your saved key was kept unchanged.`
      );
    }
    if (isQuotaError(streamRes.status, '', streamRes.message)) {
      throw new Error(
        `Gemini quota limit reached (HTTP ${streamRes.status}). Please wait a moment and try again. Your saved key was kept unchanged.`
      );
    }
  }

  // Try official Interactions endpoint unless already known unsupported on this key/host
  if (!cachedInteractionsUnsupported) {
    const intInputs: Array<Record<string, unknown>> = [];
    if (cleanBase64 && params.mimeType) {
      intInputs.push({ type: 'image', mime_type: params.mimeType, data: cleanBase64 });
    }
    intInputs.push({ type: 'text', text: promptText });

    const intResult = await callDirectEndpoint(GEMINI_INTERACTIONS_ENDPOINT, apiKey, {
      model: GEMINI_SCANNER_MODEL,
      system_instruction: systemInstruction,
      input: intInputs,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    if (intResult.ok) {
      const reply = extractInteractionText(intResult.data);
      if (!reply) {
        throw new Error('Tutor returned an empty reply. Please try again.');
      }
      return reply;
    }

    if (intResult.unsupportedPath || intResult.status === 404) {
      cachedInteractionsUnsupported = true;
    }
  }

  // Fast fallback to non-streaming generateContent
  const genResult = await callDirectEndpoint(GEMINI_GENERATE_ENDPOINT, apiKey, generateBody);
  if (genResult.ok) {
    const candidates = Array.isArray(genResult.data.candidates)
      ? (genResult.data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>)
      : [];
    const reply = (candidates[0]?.content?.parts || [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    if (!reply) {
      throw new Error('Tutor returned an empty reply. Please try again.');
    }
    return reply;
  }

  const genErr = (genResult.data.error || {}) as { message?: unknown };
  if (genResult.timedOut) {
    throw new Error('SparkAI took too long to reply. Please try again in a moment.');
  }
  throw new Error(
    `Gemini API error (HTTP ${genResult.status}): ${String(genErr.message || 'Request failed')}`
  );
}
