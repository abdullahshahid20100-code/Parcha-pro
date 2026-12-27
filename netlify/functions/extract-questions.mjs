import { GoogleGenAI } from '@google/genai';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 6_500_000;

function jsonResponse(statusCode, payload) {
  return new Response(JSON.stringify(payload), {
    status: statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function parseJsonArraySafe(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(unfenced);
  return Array.isArray(parsed) ? parsed : [];
}

function formatGeminiError(err) {
  const message = err instanceof Error ? err.message : String(err || 'Failed to extract questions.');
  if (message.includes('API_KEY') || message.includes('401') || message.includes('403')) {
    return 'Invalid or unauthorized GEMINI_API_KEY on Netlify. Verify your key in Site configuration -> Environment variables, then redeploy.';
  }
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API quota limit reached. Please wait a minute and try again.';
  }
  return `Could not read questions from this image (${message.slice(0, 140)}). Try a clearer or cropped photo.`;
}

export default async function handler(req) {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return jsonResponse(503, {
      error:
        'GEMINI_API_KEY is not configured on Netlify. Add GEMINI_API_KEY in Netlify Dashboard -> Site configuration -> Environment variables, then redeploy.',
    });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON request body.' });
  }

  const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const typeHintRaw = typeof body?.typeHint === 'string' ? body.typeHint.trim().toLowerCase() : 'auto';
  const typeHint = /^[a-z0-9_]{2,40}$/.test(typeHintRaw) ? typeHintRaw : 'auto';
  const languageHint = typeof body?.languageHint === 'string' ? body.languageHint.trim() : 'auto';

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

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return jsonResponse(400, { error: 'Unsupported image format. Upload JPG, PNG, or WebP.' });
  }
  if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
    return jsonResponse(400, {
      error: 'Image is empty or too large. Please choose a smaller or cropped photo.',
    });
  }

  const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  const typeCatalogSummary = Array.from(allowedTypesMap.values())
    .map((t) => `"${t.key}" (${t.label})`)
    .join(', ');

  const geminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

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
    'Suggest realistic Pakistani board marks (e.g. 1 for MCQ or Words/Meanings, 2 for short/grammar, 5 for long/khulasa/ayats unless explicit marks are printed).',
    'Suggest difficulty: "easy", "medium", or "hard".',
    'If no items are legible, return an empty array.',
  ].join(' ');

  const userPrompt = `Extract all exam items from this image. Type focus hint: ${typeHint}. Language hint: ${languageHint}. Allowed type keys: ${Array.from(allowedTypesMap.keys()).join(', ')}.`;

  // Use Netlify Functions v2 streaming NDJSON response so headers flush immediately
  // and long OCR scans (12-30s) never hit Netlify's 10s synchronous timeout.
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const sendLine = (obj) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
        } catch {
          closed = true;
        }
      };

      sendLine({ status: 'processing' });
      const heartbeat = setInterval(() => {
        sendLine({ status: 'processing' });
      }, 2000);

      try {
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

        const attempts = [
          { model: 'gemini-helium', thinkingLevel: 'minimal', timeoutMs: 16000 },
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 18000 },
          { model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 20000 },
        ];

        let interaction = null;
        let lastErr = null;
        for (const attempt of attempts) {
          try {
            interaction = await geminiClient.interactions.create(
              {
                model: attempt.model,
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
                generation_config: { thinking_level: attempt.thinkingLevel },
                store: false,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema,
                },
              },
              { timeout: attempt.timeoutMs, maxRetries: 0 }
            );
            break;
          } catch (err) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err || '');
            // Stop immediately if the API key itself is invalid/unauthorized
            if (msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
              throw err;
            }
          }
        }

        if (!interaction) {
          throw lastErr || new Error('All AI extraction models were unavailable.');
        }

        const parsed = parseJsonArraySafe(interaction.output_text);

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

        sendLine({ questions: normalized });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Netlify Gemini extraction error:', msg);
        sendLine({ error: formatGeminiError(err) });
      } finally {
        clearInterval(heartbeat);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
    },
  });
}
