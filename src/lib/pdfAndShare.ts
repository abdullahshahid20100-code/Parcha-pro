import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type {
  CustomQuestionType,
  PaperQuestionSnapshot,
  QuestionType,
  SchoolBranding,
} from '../types/index.ts';
import {
  DEFAULT_QUESTION_TYPES,
  getQuestionTypeMeta,
  isWordsMeaningType,
} from './questionTypes.ts';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function buildPdfFilename(
  className: string,
  subjectName: string,
  title: string,
  suffix: 'Paper' | 'Answer-Key'
): string {
  const raw = [className, subjectName, title, suffix].filter(Boolean).join('-');
  const safe = raw
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 72);
  return `${safe || `Exam-${suffix}`}.pdf`;
}

async function renderSheetToPng(el: HTMLElement): Promise<string> {
  const baseOptions = {
    width: 794,
    height: 1123,
    pixelRatio: 2,
    backgroundColor: '#ffffff',
    cacheBust: false,
    style: {
      transform: 'none',
      margin: '0',
      boxShadow: 'none',
      border: 'none',
    },
  };

  try {
    return await toPng(el, baseOptions);
  } catch {
    // Fallback if a browser blocks reading cross-origin font CSS rules
    return await toPng(el, { ...baseOptions, skipFonts: true });
  }
}

/**
 * Renders one or more exact 794x1123 (A4 portrait) DOM sheet elements into a
 * multi-page A4 PDF Blob using browser-native font shaping so Urdu Nastaliq
 * ligatures and Tailwind v4 colors render accurately.
 */
export async function captureSheetsToPdfBlob(sheetElements: HTMLElement[]): Promise<Blob> {
  if (sheetElements.length === 0) {
    throw new Error('No pages available to export.');
  }

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font readiness promise rejects
    }
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let i = 0; i < sheetElements.length; i += 1) {
    const imgData = await renderSheetToPng(sheetElements[i]);
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  }

  return pdf.output('blob');
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export interface AnswerKeyShareMeta {
  branding: SchoolBranding | null;
  title: string;
  className: string;
  subjectName: string;
  examDate: string;
  totalMarks: number;
  questions: PaperQuestionSnapshot[];
  questionTypes?: CustomQuestionType[];
}

export function formatAnswerKeyWhatsAppText(meta: AnswerKeyShareMeta): string {
  const resolvedTypes =
    meta.questionTypes && meta.questionTypes.length > 0
      ? meta.questionTypes
      : DEFAULT_QUESTION_TYPES;

  const lines: string[] = [];
  const displaySchoolName = meta.branding?.schoolName?.trim() || 'The Abdullah School System';
  lines.push(`*${displaySchoolName.toUpperCase()}*`);
  lines.push(`*Answer Key — ${meta.title || 'Examination Paper'}*`);
  const subParts = [
    meta.className ? `Class: ${meta.className}` : '',
    meta.subjectName ? `Subject: ${meta.subjectName}` : '',
    meta.examDate ? `Date: ${meta.examDate}` : '',
    `Total Marks: ${meta.totalMarks}`,
  ].filter(Boolean);
  lines.push(subParts.join(' | '));
  lines.push('');

  const orderedTypes: QuestionType[] = resolvedTypes.map((t) => t.key);
  const seenTypes = new Set<string>(orderedTypes);
  for (const q of meta.questions) {
    if (!seenTypes.has(q.type)) {
      seenTypes.add(q.type);
      orderedTypes.push(q.type);
    }
  }

  const grouped = orderedTypes
    .map((type) => ({
      type,
      items: meta.questions.filter((q) => q.type === type),
    }))
    .filter((g) => g.items.length > 0);

  let hasAnyAnswer = false;

  for (const group of grouped) {
    const answered = group.items
      .map((q, idx) => ({ q, idx: idx + 1 }))
      .filter(
        ({ q }) =>
          (q.type === 'mcq' && typeof q.correctOptionIndex === 'number') ||
          Boolean(q.answerText && q.answerText.trim())
      );

    if (answered.length === 0) continue;
    hasAnyAnswer = true;

    const typeMeta = getQuestionTypeMeta(resolvedTypes, group.type);
    lines.push(`*${typeMeta.label}:*`);
    if (group.type === 'mcq') {
      const pairs = answered.map(
        ({ q, idx }) => `${idx}. (${OPTION_LETTERS[q.correctOptionIndex ?? 0] || 'A'})`
      );
      for (let i = 0; i < pairs.length; i += 5) {
        lines.push(pairs.slice(i, i + 5).join('   '));
      }
    } else if (isWordsMeaningType(group.type)) {
      for (const { q, idx } of answered) {
        const word = (q.questionTextUr || q.questionText || '').trim();
        lines.push(`${idx}. ${word} — ${(q.answerText || '').trim()}`);
      }
    } else {
      for (const { q, idx } of answered) {
        lines.push(`${idx}. ${(q.answerText || '').trim()}`);
      }
    }
    lines.push('');
  }

  if (!hasAnyAnswer) {
    lines.push('No reference answers recorded for the selected questions yet.');
  }

  return lines.join('\n').trim();
}

export function buildWhatsAppShareUrl(text: string): string {
  // Keep URL safe across WhatsApp Web & mobile apps
  const clipped = text.length > 3500 ? `${text.slice(0, 3490)}\n...` : text;
  return `https://wa.me/?text=${encodeURIComponent(clipped)}`;
}
