import { GoogleGenAI } from '@google/genai';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 5_000_000;

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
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

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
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
    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event.body || '{}';
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON request body.' });
  }

  const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const typeHint = typeof body?.typeHint === 'string' ? body.typeHint.trim() : 'auto';
  const languageHint = typeof body?.languageHint === 'string' ? body.languageHint.trim() : 'auto';

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return jsonResponse(400, { error: 'Unsupported image format. Upload JPG, PNG, or WebP.' });
  }
  if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
    return jsonResponse(400, {
      error: 'Image is empty or too large. Please choose a smaller or cropped photo.',
    });
  }

  const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

  const geminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = [
    'You are an expert OCR and exam-paper extraction assistant for Pakistani schools and academies (Matric/BISE/O-Level/FSc).',
    'Extract EVERY visible question, MCQ, short question, long question, and English/Urdu grammar item accurately from the provided image.',
    'Preserve Urdu script verbatim in Nastaliq/Unicode inside questionTextUr (never romanize Urdu).',
    'Preserve English text verbatim inside questionText.',
    'If a question is bilingual (both English and Urdu printed), include both fields and set language to "bilingual".',
    'If a question is only Urdu, set language to "ur" and put the Urdu text in questionTextUr (leave questionText empty or matching).',
    'If a question is only English, set language to "en" and put the English text in questionText.',
    'For MCQs: extract exactly 4 options into options[] (clean without "(A)/(B)" prefixes), and set correctOptionIndex (0-3) if an answer is highlighted, ticked, or listed; otherwise use 0.',
    'Set type accurately: "mcq", "short", "long", "grammar_en", or "grammar_ur".',
    'Suggest realistic Pakistani board marks: 1 for MCQ, 2 for short/grammar, 5 for long (unless explicit marks are printed in the image).',
    'Suggest difficulty: "easy", "medium", or "hard".',
    'If no questions are legible, return an empty array.',
  ].join(' ');

  const userPrompt = `Extract all exam questions from this image. Type focus hint: ${typeHint}. Language hint: ${languageHint}.`;

  try {
    const interaction = await geminiClient.interactions.create({
      model: 'gemini-helium',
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
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['mcq', 'short', 'long', 'grammar_en', 'grammar_ur'],
              },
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
        },
      },
    });

    const parsed = parseJsonArraySafe(interaction.output_text);

    const validTypes = new Set(['mcq', 'short', 'long', 'grammar_en', 'grammar_ur']);
    const validLangs = new Set(['en', 'ur', 'bilingual']);
    const validDiffs = new Set(['easy', 'medium', 'hard']);

    const normalized = parsed
      .slice(0, 60)
      .map((item) => {
        const type = validTypes.has(String(item.type)) ? String(item.type) : 'short';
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
        const marks =
          Number.isFinite(rawMarks) && rawMarks >= 0.5 && rawMarks <= 100
            ? rawMarks
            : type === 'mcq'
            ? 1
            : type === 'long'
            ? 5
            : 2;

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

    return jsonResponse(200, { questions: normalized });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to extract questions from image.';
    console.error('Netlify Gemini extraction error:', message);
    return jsonResponse(502, {
      error:
        message.includes('API_KEY') || message.includes('403')
          ? 'Please check your GEMINI_API_KEY in Netlify Environment variables.'
          : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 'AI quota limit reached. Please wait a moment and try again.'
          : 'Could not read questions from this image. Try a clearer, well-lit photo.',
    });
  }
}
