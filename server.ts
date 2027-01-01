import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const geminiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

// Ephemeral HMAC key fallback (never hardcoded, never written to disk)
const signingKey =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// In-memory first-run fallback scrypt hash when ADMIN_PANEL_PASSCODE is unset.
// Once process.env.ADMIN_PANEL_PASSCODE is configured, it always overrides this.
let claimedSalt: string | null = null;
let claimedHash: string | null = null;

// Simple in-memory rate limit per IP for passcode attempts
const attemptBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = attemptBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count += 1;
  return true;
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PANEL_PASSCODE || '').trim();
}

function isPasscodeConfigured(): boolean {
  return getEnvPasscode().length > 0 || Boolean(claimedSalt && claimedHash);
}

function hashPasscode(passcode: string, saltHex: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(passcode, Buffer.from(saltHex, 'hex'), 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString('hex'));
    });
  });
}

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signAdminToken(): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'admin-gate', exp, nonce })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin-gate' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const smallJsonParser = express.json({ limit: '16kb' });
  app.use((req: Request, res: Response, next) => {
    const normalizedPath = req.path.replace(/\/+$/, '').toLowerCase();
    if (normalizedPath === '/api/extract-questions' || normalizedPath === '/api/study-chat') {
      next();
      return;
    }
    smallJsonParser(req, res, next);
  });

  app.get('/api/admin-status', (req: Request, res: Response) => {
    const token = extractBearer(req);
    res.json({
      configured: isPasscodeConfigured(),
      source: getEnvPasscode().length > 0 ? 'env' : claimedHash ? 'claimed' : 'none',
      unlocked: verifyAdminToken(token),
    });
  });

  app.post('/api/admin-setup', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
      return;
    }

    if (isPasscodeConfigured()) {
      res.status(409).json({ error: 'Admin panel password is already configured.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 128) {
      res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = await hashPasscode(passcode, salt);
    claimedSalt = salt;
    claimedHash = derived;

    res.status(201).json({ token: signAdminToken() });
  });

  app.post('/api/admin-unlock', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ error: 'Please enter the admin password.' });
      return;
    }

    const envPasscode = getEnvPasscode();
    let valid = false;

    if (envPasscode.length > 0) {
      valid = safeEqualString(passcode, envPasscode);
    } else if (claimedSalt && claimedHash) {
      const candidate = await hashPasscode(passcode, claimedSalt);
      const bufA = Buffer.from(candidate, 'hex');
      const bufB = Buffer.from(claimedHash, 'hex');
      valid = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
    } else {
      res.status(409).json({ error: 'Admin password has not been set up yet.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }

    res.json({ token: signAdminToken() });
  });

  // ---------------------------------------------------------------------------
  // AI Image-to-Questions Extractor (Server-Side Gemini API)
  // ---------------------------------------------------------------------------
  const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const MAX_BASE64_LENGTH = 6_500_000; // ~4.8 MB raw image max

  app.post(
    '/api/extract-questions',
    express.json({ limit: '10mb' }),
    async (req: Request, res: Response) => {
      const ip = req.ip || 'unknown';
      if (!checkRateLimit(ip)) {
        res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Please check Settings > Secrets.',
        });
        return;
      }

      const rawBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const className = typeof req.body?.className === 'string' ? req.body.className.trim().slice(0, 120) : '';
      const subjectName = typeof req.body?.subjectName === 'string' ? req.body.subjectName.trim().slice(0, 120) : '';
      const chapterName = typeof req.body?.chapterName === 'string' ? req.body.chapterName.trim().slice(0, 160) : '';
      const typeHintRaw = typeof req.body?.typeHint === 'string' ? req.body.typeHint.trim().toLowerCase() : 'auto';
      const typeHint = /^[a-z0-9_]{2,40}$/.test(typeHintRaw) ? typeHintRaw : 'auto';
      const languageHint =
        typeof req.body?.languageHint === 'string' ? req.body.languageHint.trim().slice(0, 40) : 'auto';

      const defaultTypeCatalog: Array<{ key: string; label: string; defaultMarks: number }> = [
        { key: 'mcq', label: 'MCQs (Objective)', defaultMarks: 1 },
        { key: 'short', label: 'Short Questions', defaultMarks: 2 },
        { key: 'long', label: 'Long Questions', defaultMarks: 5 },
        { key: 'grammar_en', label: 'English Grammar', defaultMarks: 2 },
        { key: 'grammar_ur', label: 'Urdu Grammar', defaultMarks: 2 },
      ];
      const allowedTypesMap = new Map<string, { key: string; label: string; defaultMarks: number }>();
      defaultTypeCatalog.forEach((t) => allowedTypesMap.set(t.key, t));

      if (Array.isArray(req.body?.availableTypes)) {
        req.body.availableTypes.slice(0, 30).forEach((entry: unknown) => {
          if (!entry || typeof entry !== 'object') return;
          const rec = entry as { key?: unknown; label?: unknown; defaultMarks?: unknown };
          const key = String(rec.key || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_')
            .slice(0, 40);
          if (!/^[a-z0-9_]{2,40}$/.test(key)) return;
          const label = String(rec.label || key).trim().slice(0, 80) || key;
          const dm = Number(rec.defaultMarks);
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

      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported image format. Upload JPG, PNG, or WebP.' });
        return;
      }
      if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
        res.status(400).json({ error: 'Image is empty or too large. Please choose a smaller photo.' });
        return;
      }

      const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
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
        'If no items are legible, return an empty array.',
      ].join(' ');

      const userPrompt = [
        'Extract all exam items from this image.',
        `Target Class: ${className || 'Not specified'}.`,
        `Target Subject: ${subjectName || 'Not specified'}.`,
        `Target Chapter: ${chapterName || 'Not specified'}.`,
        `Type focus hint: ${typeHint}.`,
        `Language hint: ${languageHint}.`,
        `Allowed type keys: ${Array.from(allowedTypesMap.keys()).join(', ')}.`,
      ].join(' ');

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const extractStatusCode = (err: unknown): number | undefined => {
        if (!err || typeof err !== 'object') return undefined;
        const rec = err as { status?: unknown; statusCode?: unknown; code?: unknown };
        const candidate = Number(rec.status ?? rec.statusCode ?? rec.code);
        return Number.isFinite(candidate) ? candidate : undefined;
      };
      const isTransientErr = (statusCode: number | undefined, msg: string): boolean => {
        const lower = msg.toLowerCase();
        return (
          statusCode === 500 ||
          statusCode === 502 ||
          statusCode === 503 ||
          statusCode === 504 ||
          lower.includes('high demand') ||
          lower.includes('overloaded') ||
          lower.includes('unavailable') ||
          lower.includes('deadline') ||
          lower.includes('try again later')
        );
      };
      const isQuotaErr = (statusCode: number | undefined, msg: string): boolean => {
        const lower = msg.toLowerCase();
        return (
          statusCode === 429 ||
          lower.includes('resource_exhausted') ||
          lower.includes('quota') ||
          lower.includes('rate limit')
        );
      };

      try {
        const schema = {
          type: 'array' as const,
          items: {
            type: 'object' as const,
            properties: {
              type: { type: 'string' as const },
              language: {
                type: 'string' as const,
                enum: ['en', 'ur', 'bilingual'],
              },
              questionText: { type: 'string' as const },
              questionTextUr: { type: 'string' as const },
              options: {
                type: 'array' as const,
                items: { type: 'string' as const },
              },
              correctOptionIndex: { type: 'integer' as const },
              answerText: { type: 'string' as const },
              marks: { type: 'number' as const },
              difficulty: {
                type: 'string' as const,
                enum: ['easy', 'medium', 'hard'],
              },
            },
            required: ['type', 'language', 'questionText', 'marks', 'difficulty'],
          },
        };

        const modelPlan: Array<{
          model: string;
          thinkingLevel: 'minimal' | 'low';
          timeoutMs: number;
          retryDelaysMs: number[];
        }> = [
          {
            model: 'gemini-3.5-flash-lite',
            thinkingLevel: 'minimal',
            timeoutMs: 18000,
            retryDelaysMs: [1000, 2500],
          },
          {
            model: 'gemini-helium',
            thinkingLevel: 'minimal',
            timeoutMs: 18000,
            retryDelaysMs: [1000],
          },
          {
            model: 'gemini-4-hydrogen',
            thinkingLevel: 'low',
            timeoutMs: 25000,
            retryDelaysMs: [],
          },
        ];

        let interaction: { output_text?: string } | null = null;
        let lastErr: unknown = null;

        for (let planIdx = 0; planIdx < modelPlan.length; planIdx += 1) {
          const plan = modelPlan[planIdx];
          let shouldFallback = false;

          for (let attempt = 0; attempt <= plan.retryDelaysMs.length; attempt += 1) {
            if (attempt > 0) {
              await sleep(plan.retryDelaysMs[attempt - 1]);
            }
            try {
              interaction = await geminiClient.interactions.create(
                {
                  model: plan.model,
                  system_instruction: systemInstruction,
                  input: [
                    {
                      type: 'image',
                      mime_type: mimeType,
                      data: cleanBase64,
                    },
                    {
                      type: 'text',
                      text: userPrompt,
                    },
                  ],
                  generation_config: { thinking_level: plan.thinkingLevel },
                  store: false,
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema,
                  },
                },
                { timeout: plan.timeoutMs, maxRetries: 0 }
              );
              break;
            } catch (err) {
              lastErr = err;
              const statusCode = extractStatusCode(err);
              const msg = err instanceof Error ? err.message : String(err || '');

              if (isQuotaErr(statusCode, msg)) {
                shouldFallback = planIdx < modelPlan.length - 1;
                break;
              }
              if (isTransientErr(statusCode, msg)) {
                if (attempt < plan.retryDelaysMs.length) {
                  continue;
                }
                shouldFallback = planIdx < modelPlan.length - 1;
                break;
              }
              if (statusCode === 401 || statusCode === 403) {
                throw err;
              }
              shouldFallback = planIdx < modelPlan.length - 1;
              break;
            }
          }

          if (interaction) break;
          if (!shouldFallback) break;
        }

        if (!interaction) {
          throw lastErr instanceof Error ? lastErr : new Error('All AI extraction models were unavailable.');
        }

        const rawJson = (interaction.output_text || '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim() || '[]';
        const parsed = JSON.parse(rawJson);
        if (!Array.isArray(parsed)) {
          res.json({ questions: [] });
          return;
        }

        const validLangs = new Set(['en', 'ur', 'bilingual']);
        const validDiffs = new Set(['easy', 'medium', 'hard']);

        const normalized = parsed
          .slice(0, 60)
          .map((item: Record<string, unknown>) => {
            const cleanedCandidate = String(item.type || '')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, '_')
              .slice(0, 40);
            const fallbackType = typeHint !== 'auto' ? typeHint : 'short';
            const type = allowedTypesMap.has(cleanedCandidate) ? cleanedCandidate : fallbackType;
            const language = validLangs.has(String(item.language)) ? String(item.language) : 'en';
            const difficulty = validDiffs.has(String(item.difficulty))
              ? String(item.difficulty)
              : 'medium';
            const questionText = String(item.questionText || '').trim().slice(0, 2000);
            const questionTextUr = String(item.questionTextUr || '').trim().slice(0, 2000);
            const options =
              type === 'mcq' && Array.isArray(item.options)
                ? item.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 500))
                : [];
            while (type === 'mcq' && options.length < 4) options.push('');
            const correctOptionIndex =
              type === 'mcq'
                ? Math.min(3, Math.max(0, Number(item.correctOptionIndex) || 0))
                : undefined;
            const answerText = String(item.answerText || '').trim().slice(0, 4000);
            const rawMarks = Number(item.marks);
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

        res.json({ questions: normalized });
      } catch (err) {
        const statusCode = extractStatusCode(err);
        const message = err instanceof Error ? err.message : 'Failed to extract questions from image.';
        console.error('Gemini extraction error:', message);
        if (isQuotaErr(statusCode, message)) {
          res.status(429).json({
            error: 'AI quota limit reached. Please wait a moment and try again.',
          });
          return;
        }
        if (isTransientErr(statusCode, message)) {
          res.status(503).json({
            error: 'AI service is temporarily experiencing high demand. Please try again in a moment.',
          });
          return;
        }
        if (statusCode === 401 || statusCode === 403) {
          res.status(statusCode).json({
            error: 'Invalid or unauthorized GEMINI_API_KEY. Please check Settings > Secrets.',
          });
          return;
        }
        res.status(502).json({
          error: `Could not read questions from this image (${message.slice(0, 120)}).`,
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Bilingual English/Urdu Multimodal Study Chatbot (Server-Side Gemini API)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/study-chat',
    express.json({ limit: '10mb' }),
    async (req: Request, res: Response) => {
      const ip = req.ip || 'unknown';
      if (!checkRateLimit(ip)) {
        res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Please check Settings > Secrets.',
        });
        return;
      }

      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-6) : [];
      const cleanedMessages = rawMessages
        .filter((m: unknown): m is { role?: unknown; text?: unknown } => Boolean(m && typeof m === 'object'))
        .map((m: { role?: unknown; text?: unknown }) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: String(m.text || '').trim().slice(0, 1500),
        }))
        .filter((m: { role: string; text: string }) => Boolean(m.text));

      const rawBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const hasImage = Boolean(rawBase64);
      const wantsStream = req.body?.stream === true;

      if (hasImage && !ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported image format. Upload JPG, PNG, or WebP.' });
        return;
      }
      if (hasImage && rawBase64.length > MAX_BASE64_LENGTH) {
        res.status(400).json({ error: 'Image is too large. Please upload a smaller photo.' });
        return;
      }
      if (cleanedMessages.length === 0 && !hasImage) {
        res.status(400).json({ error: 'Please type a question or attach an image.' });
        return;
      }

      const languageMode =
        req.body?.languageMode === 'ur' || req.body?.languageMode === 'en'
          ? req.body.languageMode
          : 'auto';
      const classLevel =
        typeof req.body?.classLevel === 'string' ? req.body.classLevel.trim().slice(0, 80) : '';

      const langRule =
        languageMode === 'ur'
          ? 'Always reply in clear, natural Urdu using proper Nastaliq/Unicode script (NEVER write Roman Urdu). Keep mathematical symbols and formulas readable.'
          : languageMode === 'en'
          ? 'Always reply in clear, simple English suited for Pakistani students and teachers.'
          : 'AUTO-DETECT LANGUAGE & LEVEL: Automatically detect the language the user writes in and reply naturally in that exact same language (English, Urdu Unicode/Nastaliq, Arabic, Punjabi, Pashto, Sindhi, etc.). If the user writes in Roman Urdu, reply in clean Urdu Unicode/Nastaliq script or simple Roman Urdu/English — NEVER use Hindi/Devanagari script unless the user explicitly writes in Devanagari. Automatically adapt your explanation depth to match any class or grade level (Primary, Middle, Matric, FSc, O-Level, University, or General) based on the question itself.';

      const systemInstruction = [
        'Your name is "SparkAI", the official assistant, study tutor, and guide for ParchaPro (Auto Paper Maker).',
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

      const lastMsg = cleanedMessages[cleanedMessages.length - 1];
      const earlierMsgs = cleanedMessages.slice(0, -1);
      const promptParts: string[] = [];
      if (earlierMsgs.length > 0) {
        promptParts.push('Recent chat context:');
        earlierMsgs.forEach((m: { role: string; text: string }) => {
          promptParts.push(`${m.role === 'user' ? 'Student' : 'SparkAI'}: ${m.text.slice(0, 600)}`);
        });
        promptParts.push('');
      }
      promptParts.push(
        `Student's question: ${
          lastMsg?.text || 'Please read this image carefully and solve or explain it step by step.'
        }`
      );

      const inputParts: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];
      if (hasImage) {
        inputParts.push({
          type: 'image',
          mime_type: mimeType,
          data: rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, ''),
        });
      }
      inputParts.push({ type: 'text', text: promptParts.join('\n') });

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const extractStatusCode = (err: unknown): number | undefined => {
        if (!err || typeof err !== 'object') return undefined;
        const rec = err as { status?: unknown; statusCode?: unknown; code?: unknown };
        const candidate = Number(rec.status ?? rec.statusCode ?? rec.code);
        return Number.isFinite(candidate) ? candidate : undefined;
      };
      const isTransientErr = (statusCode: number | undefined, msg: string): boolean => {
        const lower = msg.toLowerCase();
        return (
          statusCode === 500 ||
          statusCode === 502 ||
          statusCode === 503 ||
          statusCode === 504 ||
          lower.includes('high demand') ||
          lower.includes('overloaded') ||
          lower.includes('unavailable') ||
          lower.includes('deadline')
        );
      };
      const isQuotaErr = (statusCode: number | undefined, msg: string): boolean => {
        const lower = msg.toLowerCase();
        return (
          statusCode === 429 ||
          lower.includes('resource_exhausted') ||
          lower.includes('quota') ||
          lower.includes('rate limit')
        );
      };

      const modelPlan: Array<{
        model: string;
        thinkingLevel: 'minimal' | 'low';
        timeoutMs: number;
        retryDelaysMs: number[];
      }> = [
        { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 12000, retryDelaysMs: [400] },
        { model: 'gemini-helium', thinkingLevel: 'minimal', timeoutMs: 12000, retryDelaysMs: [] },
        { model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 15000, retryDelaysMs: [] },
      ];

      // SSE Streaming path for instant word-by-word replies
      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        const writeEvent = (payload: Record<string, unknown>) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
          }
        };

        let sentAnyText = false;
        let lastErr: unknown = null;

        try {
          for (let planIdx = 0; planIdx < modelPlan.length; planIdx += 1) {
            const plan = modelPlan[planIdx];
            try {
              const stream = await geminiClient.interactions.create(
                {
                  model: plan.model,
                  system_instruction: systemInstruction,
                  input: inputParts,
                  generation_config: { thinking_level: plan.thinkingLevel },
                  stream: true,
                  store: false,
                },
                { timeout: plan.timeoutMs, maxRetries: 0 }
              );

              for await (const event of stream) {
                if (
                  event.event_type === 'step.delta' &&
                  event.delta.type === 'text' &&
                  event.delta.text
                ) {
                  sentAnyText = true;
                  writeEvent({ delta: event.delta.text });
                }
              }

              if (sentAnyText) {
                writeEvent({ done: true });
                res.end();
                return;
              }
            } catch (err) {
              lastErr = err;
              if (sentAnyText) {
                // Stream already started delivering text; stop cleanly instead of restarting another model
                writeEvent({ done: true });
                res.end();
                return;
              }
              const statusCode = extractStatusCode(err);
              if (statusCode === 401 || statusCode === 403) {
                throw err;
              }
              // Fall through to next model immediately
            }
          }

          if (!sentAnyText) {
            throw lastErr instanceof Error
              ? lastErr
              : new Error('SparkAI is temporarily unavailable.');
          }
        } catch (err) {
          const statusCode = extractStatusCode(err);
          const message = err instanceof Error ? err.message : 'Could not answer right now.';
          console.error('Study chat stream error:', message);
          const userMsg = isQuotaErr(statusCode, message)
            ? 'AI quota limit reached. Please wait a moment and try again.'
            : isTransientErr(statusCode, message)
            ? 'AI service is busy right now. Please try again in a few seconds.'
            : statusCode === 401 || statusCode === 403
            ? 'Invalid or unauthorized GEMINI_API_KEY. Please check Settings > Secrets.'
            : `Could not answer right now (${message.slice(0, 120)}).`;
          writeEvent({ error: userMsg });
          res.end();
          return;
        }
      }

      try {
        let interaction: { output_text?: string } | null = null;
        let lastErr: unknown = null;

        for (let planIdx = 0; planIdx < modelPlan.length; planIdx += 1) {
          const plan = modelPlan[planIdx];
          let shouldFallback = false;

          for (let attempt = 0; attempt <= plan.retryDelaysMs.length; attempt += 1) {
            if (attempt > 0) await sleep(plan.retryDelaysMs[attempt - 1]);
            try {
              interaction = await geminiClient.interactions.create(
                {
                  model: plan.model,
                  system_instruction: systemInstruction,
                  input: inputParts,
                  generation_config: { thinking_level: plan.thinkingLevel },
                  store: false,
                },
                { timeout: plan.timeoutMs, maxRetries: 0 }
              );
              break;
            } catch (err) {
              lastErr = err;
              const statusCode = extractStatusCode(err);
              const msg = err instanceof Error ? err.message : String(err || '');
              if (isQuotaErr(statusCode, msg)) {
                shouldFallback = planIdx < modelPlan.length - 1;
                break;
              }
              if (isTransientErr(statusCode, msg)) {
                if (attempt < plan.retryDelaysMs.length) continue;
                shouldFallback = planIdx < modelPlan.length - 1;
                break;
              }
              if (statusCode === 401 || statusCode === 403) throw err;
              shouldFallback = planIdx < modelPlan.length - 1;
              break;
            }
          }
          if (interaction || !shouldFallback) break;
        }

        if (!interaction) {
          throw lastErr instanceof Error ? lastErr : new Error('Study tutor is temporarily unavailable.');
        }

        const reply = (interaction.output_text || '').trim();
        if (!reply) {
          res.status(502).json({ error: 'Tutor returned an empty reply. Please try rephrasing.' });
          return;
        }
        res.json({ reply });
      } catch (err) {
        const statusCode = extractStatusCode(err);
        const message = err instanceof Error ? err.message : 'Could not answer right now.';
        console.error('Study chat error:', message);
        if (isQuotaErr(statusCode, message)) {
          res.status(429).json({ error: 'AI quota limit reached. Please wait a moment and try again.' });
          return;
        }
        if (isTransientErr(statusCode, message)) {
          res.status(503).json({
            error: 'AI service is temporarily experiencing high demand. Please try again in a moment.',
          });
          return;
        }
        if (statusCode === 401 || statusCode === 403) {
          res.status(statusCode).json({
            error: 'Invalid or unauthorized GEMINI_API_KEY. Please check Settings > Secrets.',
          });
          return;
        }
        res.status(502).json({ error: `Could not answer right now (${message.slice(0, 120)}).` });
      }
    }
  );

  app.use((err: { type?: string; status?: number }, req: Request, res: Response, next: (e?: unknown) => void) => {
    if (req.path.startsWith('/api/')) {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({
          error: 'Image payload is too large. Please upload a smaller or clearer cropped photo.',
        });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err?.status === 400) {
        res.status(400).json({ error: 'Invalid request format.' });
        return;
      }
    }
    next(err);
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

void startServer();
