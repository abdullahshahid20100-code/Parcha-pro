import { GoogleGenAI } from '@google/genai';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';

const geminiApiKey = defineSecret('GEMINI_API_KEY');

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 6_500_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function extractStatusCode(err) {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = Number(err.status ?? err.statusCode ?? err.code);
  return Number.isFinite(candidate) ? candidate : undefined;
}

function isTransientErr(statusCode, msg) {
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
}

function isQuotaErr(statusCode, msg) {
  const lower = msg.toLowerCase();
  return (
    statusCode === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

export const extractQuestions = onRequest(
  {
    region: 'us-central1',
    timeoutSeconds: 60,
    memory: '512MiB',
    secrets: [geminiApiKey],
    cors: false,
  },
  async (req, res) => {
    res.set('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    const apiKey = (geminiApiKey.value() || process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY secret is not configured on Firebase Functions.',
      });
      return;
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        res.status(400).json({ error: 'Invalid JSON request format.' });
        return;
      }
    }

    const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const className = typeof body?.className === 'string' ? body.className.trim().slice(0, 120) : '';
    const subjectName = typeof body?.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const chapterName = typeof body?.chapterName === 'string' ? body.chapterName.trim().slice(0, 160) : '';
    const typeHintRaw = typeof body?.typeHint === 'string' ? body.typeHint.trim().toLowerCase() : 'auto';
    const typeHint = /^[a-z0-9_]{2,40}$/.test(typeHintRaw) ? typeHintRaw : 'auto';
    const languageHint = typeof body?.languageHint === 'string' ? body.languageHint.trim().slice(0, 40) : 'auto';

    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      res.status(400).json({ error: 'Unsupported image format. Upload JPG, PNG, or WebP.' });
      return;
    }
    if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
      res.status(400).json({ error: 'Image is empty or too large. Please choose a smaller photo.' });
      return;
    }

    const defaultTypeCatalog = [
      { key: 'mcq', label: 'MCQs (Objective)', defaultMarks: 1 },
      { key: 'short', label: 'Short Questions', defaultMarks: 2 },
      { key: 'long', label: 'Long Questions', defaultMarks: 5 },
      { key: 'grammar_en', label: 'English Grammar', defaultMarks: 2 },
      { key: 'grammar_ur', label: 'Urdu Grammar', defaultMarks: 2 },
    ];
    const allowedTypesMap = new Map();
    defaultTypeCatalog.forEach((t) => allowedTypesMap.set(t.key, t));

    if (Array.isArray(body?.availableTypes)) {
      body.availableTypes.slice(0, 30).forEach((entry) => {
        if (!entry || typeof entry !== 'object') return;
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

    const schema = {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          language: {
            type: 'string',
            enum: ['en', 'ur', 'bilingual'],
          },
          questionText: { type: 'string' },
          questionTextUr: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          correctOptionIndex: { type: 'integer' },
          answerText: { type: 'string' },
          marks: { type: 'number' },
          difficulty: {
            type: 'string',
            enum: ['easy', 'medium', 'hard'],
          },
        },
        required: ['type', 'language', 'questionText', 'marks', 'difficulty'],
      },
    };

    const modelPlan = [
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

    const geminiClient = new GoogleGenAI({ apiKey });

    try {
      let interaction = null;
      let lastErr = null;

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

      const rawJson =
        (interaction.output_text || '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim() || '[]';
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed)) {
        res.status(200).json({ questions: [] });
        return;
      }

      const validLangs = new Set(['en', 'ur', 'bilingual']);
      const validDiffs = new Set(['easy', 'medium', 'hard']);

      const normalized = parsed
        .slice(0, 60)
        .map((item) => {
          const cleanedCandidate = String(item.type || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_')
            .slice(0, 40);
          const fallbackType = typeHint !== 'auto' ? typeHint : 'short';
          const type = allowedTypesMap.has(cleanedCandidate) ? cleanedCandidate : fallbackType;
          const language = validLangs.has(String(item.language)) ? String(item.language) : 'en';
          const difficulty = validDiffs.has(String(item.difficulty)) ? String(item.difficulty) : 'medium';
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

      res.status(200).json({ questions: normalized });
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
          error: 'Invalid or unauthorized GEMINI_API_KEY on Firebase Functions.',
        });
        return;
      }
      res.status(502).json({
        error: `Could not read questions from this image (${message.slice(0, 120)}).`,
      });
    }
  }
);
