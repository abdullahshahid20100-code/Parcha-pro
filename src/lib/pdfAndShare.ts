import { getFontEmbedCSS, toCanvas } from 'html-to-image';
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
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

const imageDataUrlCache = new Map<string, Promise<string>>();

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

function toAbsoluteUrl(src: string): string {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:')) return src;
  try {
    return new URL(src, window.location.href).href;
  } catch {
    return src;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not convert image blob to data URL'));
      }
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function resolveImageAsDataUrl(rawSrc: string): Promise<string> {
  if (!rawSrc) return '';
  if (rawSrc.startsWith('data:')) return rawSrc;

  const absUrl = toAbsoluteUrl(rawSrc);
  const cached = imageDataUrlCache.get(absUrl);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const response = await fetch(absUrl, {
        mode: absUrl.startsWith(window.location.origin) ? 'same-origin' : 'cors',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      return await blobToDataUrl(blob);
    } catch {
      return rawSrc;
    }
  })();

  imageDataUrlCache.set(absUrl, promise);
  return promise;
}

function loadHtmlImage(src: string, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

async function waitForImgDecode(img: HTMLImageElement, timeoutMs = 3500): Promise<void> {
  const waitLoad = async () => {
    if (!img.complete) {
      await new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // Ignore decode rejections for fallback safety
      }
    }
  };
  await Promise.race([
    waitLoad(),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

async function inlineAndDecodeImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const rawSrc = img.getAttribute('src') || img.src || '';
      if (!rawSrc) return;
      const dataUrl = await resolveImageAsDataUrl(rawSrc);
      img.setAttribute('loading', 'eager');
      img.setAttribute('decoding', 'sync');
      if (dataUrl && img.getAttribute('src') !== dataUrl) {
        img.setAttribute('src', dataUrl);
      }
      await waitForImgDecode(img);
    })
  );
}

function drawSpacedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacing: number
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + letterSpacing * Math.max(0, chars.length - 1);
  let cursorX = -totalWidth / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], cursorX, 0);
    cursorX += widths[i] + letterSpacing;
  }
}

async function compositeWatermarkBehindContent(
  contentCanvas: HTMLCanvasElement,
  ratio: number,
  watermarkMeta: { src: string; text: string; subtext?: string; hasLogo: boolean } | null
): Promise<HTMLCanvasElement> {
  const outW = Math.round(A4_WIDTH_PX * ratio);
  const outH = Math.round(A4_HEIGHT_PX * ratio);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;

  const ctx = out.getContext('2d');
  if (!ctx) return contentCanvas;

  // 1. Crisp pure white page background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  // 2. Mathematically dead-center watermark behind the paper content
  if (watermarkMeta && (watermarkMeta.src || watermarkMeta.text || watermarkMeta.subtext)) {
    const hasText = Boolean(watermarkMeta.text.trim());
    const hasSubtext = Boolean(watermarkMeta.subtext?.trim());
    const centerX = outW / 2;
    const logoCenterY =
      hasText && hasSubtext
        ? outH / 2 - 78 * ratio
        : hasText
        ? outH / 2 - 42 * ratio
        : outH / 2;

    if (watermarkMeta.src) {
      const dataUrl = await resolveImageAsDataUrl(watermarkMeta.src);
      const wmImg = await loadHtmlImage(dataUrl);
      if (wmImg && wmImg.naturalWidth > 0 && wmImg.naturalHeight > 0) {
        const boxSize = (watermarkMeta.hasLogo ? 360 : 320) * ratio;
        const aspect = wmImg.naturalWidth / wmImg.naturalHeight;
        let drawW = boxSize;
        let drawH = boxSize;
        if (aspect > 1) {
          drawH = boxSize / aspect;
        } else if (aspect < 1) {
          drawW = boxSize * aspect;
        }
        ctx.save();
        ctx.globalAlpha = watermarkMeta.hasLogo ? 0.12 : 0.10;
        ctx.drawImage(wmImg, centerX - drawW / 2, logoCenterY - drawH / 2, drawW, drawH);
        ctx.restore();
      }
    }

    if (hasText) {
      const textLabel = watermarkMeta.text.trim().toUpperCase();
      const fontSize = (hasSubtext ? 38 : watermarkMeta.hasLogo ? 46 : 50) * ratio;
      const angleDeg = watermarkMeta.hasLogo ? -18 : -22;
      const letterSpacing = (hasSubtext ? 6 : watermarkMeta.hasLogo ? 10 : 9) * ratio;
      const textCenterY = watermarkMeta.src
        ? outH / 2 + (hasSubtext ? 150 : 190) * ratio
        : hasSubtext
        ? outH / 2 - 22 * ratio
        : outH / 2;

      ctx.save();
      ctx.translate(centerX, textCenterY);
      ctx.rotate((angleDeg * Math.PI) / 180);
      ctx.globalAlpha = 0.13;
      ctx.fillStyle = '#000000';
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      drawSpacedCenteredText(ctx, textLabel, letterSpacing);
      ctx.restore();
    }

    if (hasSubtext) {
      const subLabel = watermarkMeta.subtext!.trim();
      const subFontSize = 20 * ratio;
      const angleDeg = watermarkMeta.hasLogo ? -18 : -22;
      const subLetterSpacing = 2 * ratio;
      const subCenterY = watermarkMeta.src ? outH / 2 + 216 * ratio : outH / 2 + 30 * ratio;

      ctx.save();
      ctx.translate(centerX, subCenterY);
      ctx.rotate((angleDeg * Math.PI) / 180);
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = '#14532d';
      ctx.font = `700 ${subFontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      drawSpacedCenteredText(ctx, subLabel, subLetterSpacing);
      ctx.restore();
    }
  }

  // 3. Draw crisp page content (header logo, text, borders, OMR bubbles, footer) on top
  ctx.drawImage(contentCanvas, 0, 0, outW, outH);
  return out;
}

async function renderSheetToDataUrl(
  el: HTMLElement,
  cachedFontCss: string | undefined
): Promise<string> {
  // Clone into a fixed (0, 0) zero-size viewport sandbox so mobile Safari/Chrome
  // never miscalculate SVG <foreignObject> paint coordinates from left: -12000px.
  const sandbox = document.createElement('div');
  sandbox.style.position = 'fixed';
  sandbox.style.left = '0';
  sandbox.style.top = '0';
  sandbox.style.width = '0';
  sandbox.style.height = '0';
  sandbox.style.overflow = 'hidden';
  sandbox.style.pointerEvents = 'none';
  sandbox.style.zIndex = '9999';
  sandbox.setAttribute('aria-hidden', 'true');

  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.width = `${A4_WIDTH_PX}px`;
  clone.style.height = `${A4_HEIGHT_PX}px`;
  clone.style.margin = '0';
  clone.style.transform = 'none';
  clone.style.boxShadow = 'none';
  clone.style.border = 'none';
  clone.style.position = 'relative';
  clone.style.left = '0';
  clone.style.top = '0';
  clone.style.background = 'transparent';
  clone.style.backgroundColor = 'transparent';
  clone.style.setProperty('-webkit-text-size-adjust', '100%');
  clone.style.setProperty('text-size-adjust', '100%');

  // Extract watermark metadata and remove the DOM watermark so it is composited
  // mathematically dead-center on Canvas 2D (immune to mobile CSS/SVG rotate bugs).
  const wmEl = clone.querySelector<HTMLElement>('[data-pdf-watermark="true"]');
  let watermarkMeta: { src: string; text: string; subtext?: string; hasLogo: boolean } | null = null;
  if (wmEl) {
    watermarkMeta = {
      src: wmEl.getAttribute('data-watermark-src') || '',
      text: wmEl.getAttribute('data-watermark-text') || '',
      subtext: wmEl.getAttribute('data-watermark-subtext') || '',
      hasLogo: wmEl.getAttribute('data-watermark-has-logo') === '1',
    };
    wmEl.remove();
  }

  sandbox.appendChild(clone);
  document.body.appendChild(sandbox);

  try {
    await inlineAndDecodeImages(clone);

    const captureAttempts: Array<{ ratio: number; skipFonts: boolean }> = [
      { ratio: 2, skipFonts: false },
      { ratio: 1.5, skipFonts: false },
      { ratio: 1.5, skipFonts: true },
    ];

    let capturedCanvas: HTMLCanvasElement | null = null;
    let usedRatio = 2;

    for (const attempt of captureAttempts) {
      try {
        const canvas = await toCanvas(clone, {
          width: A4_WIDTH_PX,
          height: A4_HEIGHT_PX,
          pixelRatio: attempt.ratio,
          skipAutoScale: true,
          cacheBust: false,
          waitForFonts: !attempt.skipFonts,
          skipFonts: attempt.skipFonts,
          fontEmbedCSS: !attempt.skipFonts && cachedFontCss ? cachedFontCss : undefined,
          stabilizationAttempts: 2,
          style: {
            width: `${A4_WIDTH_PX}px`,
            height: `${A4_HEIGHT_PX}px`,
            margin: '0',
            transform: 'none',
            boxShadow: 'none',
            border: 'none',
            background: 'transparent',
            backgroundColor: 'transparent',
          },
        });
        capturedCanvas = canvas;
        usedRatio = attempt.ratio;
        break;
      } catch {
        // Retry with lower ratio or skipFonts fallback for constrained mobile browsers
      }
    }

    if (!capturedCanvas) {
      throw new Error('Could not render PDF page on this device.');
    }

    const finalCanvas = await compositeWatermarkBehindContent(
      capturedCanvas,
      usedRatio,
      watermarkMeta
    );
    return finalCanvas.toDataURL('image/png');
  } finally {
    sandbox.remove();
  }
}

/**
 * Renders one or more exact 794x1123 (A4 portrait) DOM sheet elements into a
 * multi-page A4 PDF Blob using browser-native font shaping so Urdu Nastaliq
 * ligatures render accurately, with inlined logos and Canvas-centered watermarks
 * for reliable output on both mobile and desktop browsers.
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

  // Pre-embed fonts once and share across all pages (faster + avoids per-page CORS errors)
  let cachedFontCss: string | undefined;
  try {
    const fontCssPromise = getFontEmbedCSS(sheetElements[0], { cacheBust: false });
    cachedFontCss = await Promise.race([
      fontCssPromise,
      new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 5000)),
    ]);
  } catch {
    cachedFontCss = undefined;
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let i = 0; i < sheetElements.length; i += 1) {
    const imgData = await renderSheetToDataUrl(sheetElements[i], cachedFontCss);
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
  // Keep blob URL alive longer on mobile browsers so downloads never truncate
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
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
