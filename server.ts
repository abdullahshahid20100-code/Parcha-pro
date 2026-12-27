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
    if (req.path.replace(/\/+$/, '').toLowerCase() === '/api/extract-questions') {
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
