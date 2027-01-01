import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type {
  CustomQuestionType,
  LanguageMode,
  PaperQuestionSnapshot,
  QuestionType,
  SchoolBranding,
  SectionAttemptCounts,
} from '../types/index.ts';
import { isValidLogoSrc } from '../lib/imageUtils.ts';
import { computeSectionMarks } from '../lib/paperGenerator.ts';
import {
  buildPdfFilename,
  captureSheetsToPdfBlob,
  formatAnswerKeyWhatsAppText,
  triggerBlobDownload,
} from '../lib/pdfAndShare.ts';
import {
  DEFAULT_QUESTION_TYPES,
  getQuestionTypeMeta,
  isUrduType,
  isWordsMeaningType,
} from '../lib/questionTypes.ts';

export interface PaperMetaPatch {
  title?: string;
  timeAllowed?: string;
  examDate?: string;
  instructions?: string;
}

export interface PaperPreviewProps {
  branding: SchoolBranding | null;
  title: string;
  className: string;
  subjectName: string;
  chapterNames: string[];
  examDate: string;
  timeAllowed: string;
  totalMarks: number;
  instructions?: string;
  language: LanguageMode;
  includeAnswerKey: boolean;
  questions: PaperQuestionSnapshot[];
  questionTypes?: CustomQuestionType[];
  attemptCounts?: SectionAttemptCounts;
  hideAppBranding?: boolean;
  editMode?: boolean;
  onUpdateMeta?: (patch: PaperMetaPatch) => void;
  onUpdateQuestion?: (sourceIndex: number, patch: Partial<PaperQuestionSnapshot>) => void;
  onPageCountChange?: (paperPages: number, answerKeyPages: number) => void;
}

export interface PaperPreviewHandle {
  downloadPaperPdf: () => Promise<void>;
  downloadAnswerKeyPdf: () => Promise<void>;
  shareAnswerKeyWhatsApp: () => Promise<'shared-file' | 'open-link'>;
  getAnswerKeyText: () => string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const OPTION_LETTERS_UR = ['الف', 'ب', 'ج', 'د'];

// Exact A4 dimensions at 96dpi (210mm x 297mm)
const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const A4_PAD_TOP = 44;
const A4_PAD_BOTTOM = 38;
const FOOTER_RESERVE = 34;
const CONTINUATION_HEADER_RESERVE = 36;
const SAFETY_BUFFER = 14;
const PAGE_1_BUDGET = A4_HEIGHT - A4_PAD_TOP - A4_PAD_BOTTOM - FOOTER_RESERVE - SAFETY_BUFFER;
const PAGE_N_BUDGET = PAGE_1_BUDGET - CONTINUATION_HEADER_RESERVE;
const PAGE_GAP = 24;

interface GroupedSection {
  type: QuestionType;
  sectionNumber: number;
  sectionMarks: number;
  attemptCount?: number;
  isUrduSection: boolean;
  items: Array<{ q: PaperQuestionSnapshot; sourceIndex: number }>;
}

interface AtomicBlock {
  key: string;
  kind: 'part-banner' | 'section-header' | 'question' | 'words-inline';
  group: GroupedSection;
  partLabelEn?: string;
  partLabelUr?: string;
  question?: PaperQuestionSnapshot;
  sourceIndex?: number;
  questionIndex?: number;
  wordItems?: Array<{ q: PaperQuestionSnapshot; sourceIndex: number; questionIndex: number }>;
}

interface AnswerBlock {
  key: string;
  kind: 'ans-section-header' | 'ans-mcq-grid' | 'ans-item';
  type: QuestionType;
  label: string;
  answeredMcqs?: Array<{ q: PaperQuestionSnapshot; sourceIndex: number; idx: number }>;
  item?: { q: PaperQuestionSnapshot; sourceIndex: number; idx: number };
}

function computePaperCode(
  title: string,
  className: string,
  subjectName: string,
  examDate: string,
  questionIds: string[]
): string {
  const seed = `${title}|${className}|${subjectName}|${examDate}|${questionIds.slice(0, 6).join(',')}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 9000;
  }
  return String(1000 + Math.abs(hash));
}

function formatPrintTimestamp(): string {
  const now = new Date();
  const datePart = now
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');
  const timePart = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} ${timePart}`;
}

function InlineEditable({
  value,
  onCommit,
  editable,
  multiline = false,
  dir,
  className = '',
  placeholder = '',
}: {
  value: string;
  onCommit?: (next: string) => void;
  editable: boolean;
  multiline?: boolean;
  dir?: 'ltr' | 'rtl';
  className?: string;
  placeholder?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el && el.textContent !== value) {
      el.textContent = value;
    }
  }, [value]);

  if (!editable || !onCommit) {
    return (
      <span dir={dir} className={className}>
        {value || placeholder}
      </span>
    );
  }

  const handleBlur = () => {
    const next = (ref.current?.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    if (next !== value.trim()) {
      onCommit(next);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (ref.current) ref.current.textContent = value;
      ref.current?.blur();
    } else if (!multiline && e.key === 'Enter') {
      e.preventDefault();
      ref.current?.blur();
    }
  };

  return (
    <span
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={multiline}
      dir={dir}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      title="Click to edit text"
      className={`paper-editable inline-block min-w-[24px] empty:before:content-[attr(data-placeholder)] empty:before:text-neutral-400 ${className}`}
      data-placeholder={placeholder}
    >
      {value}
    </span>
  );
}

function NotchedField({
  label,
  value,
  className = '',
  valueClassName = '',
  align = 'center',
  editable = false,
  onCommit,
}: {
  label: string;
  value?: string | number;
  className?: string;
  valueClassName?: string;
  align?: 'left' | 'center';
  editable?: boolean;
  onCommit?: (next: string) => void;
}) {
  const strVal = String(value ?? '');
  return (
    <div
      className={`relative overflow-visible border border-black px-2 pt-[8px] pb-[4px] min-h-[31px] flex items-center ${
        align === 'center' ? 'justify-center' : 'justify-start'
      } ${className}`}
    >
      <span
        style={{
          top: '-7px',
          left: '6px',
          height: '13px',
          lineHeight: '11px',
          display: 'inline-flex',
          alignItems: 'center',
        }}
        className="absolute bg-white px-1 text-[8.5px] font-bold text-black whitespace-nowrap"
      >
        {label}
      </span>
      {editable && onCommit ? (
        <InlineEditable
          value={strVal}
          editable
          onCommit={onCommit}
          className={`text-[10.5px] font-bold text-black leading-tight w-full ${
            align === 'center' ? 'text-center' : 'text-left'
          } ${valueClassName}`}
        />
      ) : (
        <span
          className={`text-[10.5px] font-bold text-black leading-tight truncate w-full ${
            align === 'center' ? 'text-center' : 'text-left'
          } ${valueClassName}`}
        >
          {strVal}
        </span>
      )}
    </div>
  );
}

function paginateBlocks<T extends { key: string }>(
  blocks: T[],
  heights: Map<string, number>,
  firstPageHeaderHeight: number,
  isKeepWithNext: (b: T) => boolean
): T[][] {
  if (blocks.length === 0) return [[]];

  const pages: T[][] = [];
  let current: T[] = [];
  let used = firstPageHeaderHeight;
  let budget = PAGE_1_BUDGET;

  const flush = () => {
    pages.push(current);
    current = [];
    used = 0;
    budget = PAGE_N_BUDGET;
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const h = heights.get(block.key) ?? 48;

    // Never orphan a part banner or section heading at the bottom of a page
    if (isKeepWithNext(block) && i + 1 < blocks.length) {
      let groupH = h;
      let j = i + 1;
      while (j < blocks.length && isKeepWithNext(blocks[j])) {
        groupH += heights.get(blocks[j].key) ?? 32;
        j += 1;
      }
      if (j < blocks.length) {
        groupH += heights.get(blocks[j].key) ?? 48;
      }
      if (current.length > 0 && used + groupH > budget) {
        flush();
      }
    } else if (current.length > 0 && used + h > budget) {
      flush();
    }

    current.push(block);
    used += h;
  }

  if (current.length > 0 || pages.length === 0) {
    pages.push(current);
  }
  return pages;
}

export const PaperPreview = forwardRef<PaperPreviewHandle, PaperPreviewProps>(function PaperPreview(
  {
    branding,
    title,
    className,
    subjectName,
    chapterNames,
    examDate,
    timeAllowed,
    totalMarks,
    instructions,
    language,
    includeAnswerKey,
    questions,
    questionTypes,
    attemptCounts,
    hideAppBranding = false,
    editMode = false,
    onUpdateMeta,
    onUpdateQuestion,
    onPageCountChange,
  },
  ref
) {
  const resolvedTypes = useMemo(
    () => (questionTypes && questionTypes.length > 0 ? questionTypes : DEFAULT_QUESTION_TYPES),
    [questionTypes]
  );
  const isUrduPrimary = language === 'ur';
  const hasLogo = isValidLogoSrc(branding?.logoDataUrl);
  const printStamp = useMemo(() => formatPrintTimestamp(), []);

  const paperCode = useMemo(
    () =>
      computePaperCode(
        title,
        className,
        subjectName,
        examDate,
        questions.map((q) => q.id)
      ),
    [title, className, subjectName, examDate, questions]
  );

  const grouped: GroupedSection[] = useMemo(() => {
    let secNum = 0;
    const indexed = questions.map((q, sourceIndex) => ({ q, sourceIndex }));
    const orderedTypes: QuestionType[] = resolvedTypes.map((t) => t.key);
    const seen = new Set<string>(orderedTypes);
    for (const q of questions) {
      if (!seen.has(q.type)) {
        seen.add(q.type);
        orderedTypes.push(q.type);
      }
    }

    return orderedTypes
      .map((type) => ({
        type,
        items: indexed.filter((entry) => entry.q.type === type),
      }))
      .filter((g) => g.items.length > 0)
      .map((g) => {
        secNum += 1;
        const rawAttempt = attemptCounts?.[g.type];
        const effectiveAttempt =
          typeof rawAttempt === 'number' && rawAttempt >= 1 && rawAttempt < g.items.length
            ? Math.floor(rawAttempt)
            : undefined;
        const marks = computeSectionMarks(
          g.items.map((e) => e.q),
          effectiveAttempt
        );
        const allItemsUrdu = g.items.every(({ q }) => q.language === 'ur');
        return {
          type: g.type,
          sectionNumber: secNum,
          sectionMarks: marks,
          attemptCount: effectiveAttempt,
          isUrduSection: isUrduPrimary || isUrduType(resolvedTypes, g.type) || allItemsUrdu,
          items: g.items,
        };
      });
  }, [questions, resolvedTypes, isUrduPrimary, attemptCounts]);

  const mcqItems = useMemo(
    () => grouped.find((g) => g.type === 'mcq')?.items || [],
    [grouped]
  );

  const paperBlocks: AtomicBlock[] = useMemo(() => {
    const list: AtomicBlock[] = [];
    let addedObjectiveBanner = false;
    let addedSubjectiveBanner = false;

    for (const group of grouped) {
      if (group.type === 'mcq' && !addedObjectiveBanner) {
        addedObjectiveBanner = true;
        list.push({
          key: 'part-objective',
          kind: 'part-banner',
          group,
          partLabelEn: 'Objective Part',
          partLabelUr: 'حصہ معروضی',
        });
      } else if (group.type !== 'mcq' && !addedSubjectiveBanner) {
        addedSubjectiveBanner = true;
        list.push({
          key: 'part-subjective',
          kind: 'part-banner',
          group,
          partLabelEn: 'Subjective Part',
          partLabelUr: 'حصہ انشائیہ',
        });
      }

      list.push({
        key: `sec-${group.type}`,
        kind: 'section-header',
        group,
      });
      if (isWordsMeaningType(group.type)) {
        const CHUNK_SIZE = 12;
        for (let start = 0; start < group.items.length; start += CHUNK_SIZE) {
          const slice = group.items.slice(start, start + CHUNK_SIZE).map((entry, offset) => ({
            ...entry,
            questionIndex: start + offset,
          }));
          list.push({
            key: `words-${group.type}-${start}`,
            kind: 'words-inline',
            group,
            wordItems: slice,
          });
        }
      } else {
        group.items.forEach(({ q, sourceIndex }, idx) => {
          list.push({
            key: `q-${group.type}-${q.id}-${sourceIndex}`,
            kind: 'question',
            group,
            question: q,
            sourceIndex,
            questionIndex: idx,
          });
        });
      }
    }
    return list;
  }, [grouped]);

  const answerBlocks: AnswerBlock[] = useMemo(() => {
    const list: AnswerBlock[] = [];
    for (const group of grouped) {
      const answered = group.items
        .map(({ q, sourceIndex }, idx) => ({ q, sourceIndex, idx: idx + 1 }))
        .filter(
          ({ q }) =>
            (q.type === 'mcq' && typeof q.correctOptionIndex === 'number') ||
            Boolean(q.answerText && q.answerText.trim())
        );
      if (answered.length === 0) continue;
      const secMeta = getQuestionTypeMeta(resolvedTypes, group.type);
      list.push({
        key: `ans-sec-${group.type}`,
        kind: 'ans-section-header',
        type: group.type,
        label: secMeta.label,
      });
      if (group.type === 'mcq') {
        list.push({
          key: `ans-mcq-grid-${group.type}`,
          kind: 'ans-mcq-grid',
          type: group.type,
          label: secMeta.label,
          answeredMcqs: answered,
        });
      } else {
        answered.forEach((entry) => {
          list.push({
            key: `ans-item-${group.type}-${entry.q.id}-${entry.sourceIndex}`,
            kind: 'ans-item',
            type: group.type,
            label: secMeta.label,
            item: entry,
          });
        });
      }
    }
    return list;
  }, [grouped, resolvedTypes]);

  const hasAnswerKeyContent = answerBlocks.length > 0;

  // Measurement refs
  const paperMeasureHeaderRef = useRef<HTMLDivElement>(null);
  const paperMeasureBlocksRef = useRef<Record<string, HTMLDivElement | null>>({});
  const ansMeasureHeaderRef = useRef<HTMLDivElement>(null);
  const ansMeasureBlocksRef = useRef<Record<string, HTMLDivElement | null>>({});

  // Unscaled off-screen export sheet refs
  const paperExportWrapRef = useRef<HTMLDivElement>(null);
  const answerExportWrapRef = useRef<HTMLDivElement>(null);

  // Responsive preview scaling container
  const outerContainerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const [paperPages, setPaperPages] = useState<AtomicBlock[][]>([[]]);
  const [answerPages, setAnswerPages] = useState<AnswerBlock[][]>([[]]);
  const [fontTick, setFontTick] = useState(0);

  useEffect(() => {
    let alive = true;
    if (document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (alive) setFontTick((n) => n + 1);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = outerContainerRef.current;
    if (!el) return;
    const updateScale = () => {
      const avail = el.clientWidth;
      if (avail > 0) {
        setScale(Math.min(1, avail / A4_WIDTH));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measureAndPaginate = useCallback(() => {
    const pHeaderH = (paperMeasureHeaderRef.current?.getBoundingClientRect().height || 260) + 10;
    const pHeights = new Map<string, number>();
    paperBlocks.forEach((b) => {
      const node = paperMeasureBlocksRef.current[b.key];
      if (node) {
        pHeights.set(b.key, Math.ceil(node.getBoundingClientRect().height));
      }
    });
    const nextPaperPages = paginateBlocks(
      paperBlocks,
      pHeights,
      pHeaderH,
      (b) => b.kind === 'part-banner' || b.kind === 'section-header'
    );

    const aHeaderH = (ansMeasureHeaderRef.current?.getBoundingClientRect().height || 110) + 14;
    const aHeights = new Map<string, number>();
    answerBlocks.forEach((b) => {
      const node = ansMeasureBlocksRef.current[b.key];
      if (node) {
        aHeights.set(b.key, Math.ceil(node.getBoundingClientRect().height));
      }
    });
    const nextAnswerPages = paginateBlocks(
      answerBlocks,
      aHeights,
      aHeaderH,
      (b) => b.kind === 'ans-section-header'
    );

    setPaperPages(nextPaperPages);
    setAnswerPages(nextAnswerPages);
    onPageCountChange?.(nextPaperPages.length, hasAnswerKeyContent ? nextAnswerPages.length : 1);
  }, [paperBlocks, answerBlocks, hasAnswerKeyContent, onPageCountChange]);

  useLayoutEffect(() => {
    measureAndPaginate();
  }, [
    measureAndPaginate,
    branding,
    title,
    className,
    subjectName,
    chapterNames,
    examDate,
    timeAllowed,
    totalMarks,
    instructions,
    language,
    fontTick,
  ]);

  const getAnswerKeyText = useCallback(
    () =>
      formatAnswerKeyWhatsAppText({
        branding,
        title,
        className,
        subjectName,
        examDate,
        totalMarks,
        questions,
        questionTypes: resolvedTypes,
      }),
    [branding, title, className, subjectName, examDate, totalMarks, questions, resolvedTypes]
  );

  const exportPaperSheets = useCallback(async (): Promise<Blob> => {
    const nodes = Array.from(
      paperExportWrapRef.current?.querySelectorAll<HTMLElement>('[data-a4-sheet="paper"]') || []
    );
    return captureSheetsToPdfBlob(nodes);
  }, []);

  const exportAnswerSheets = useCallback(async (): Promise<Blob> => {
    const nodes = Array.from(
      answerExportWrapRef.current?.querySelectorAll<HTMLElement>('[data-a4-sheet="answer-key"]') || []
    );
    return captureSheetsToPdfBlob(nodes);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      async downloadPaperPdf() {
        const blob = await exportPaperSheets();
        triggerBlobDownload(blob, buildPdfFilename(className, subjectName, title, 'Paper'));
      },
      async downloadAnswerKeyPdf() {
        const blob = await exportAnswerSheets();
        triggerBlobDownload(blob, buildPdfFilename(className, subjectName, title, 'Answer-Key'));
      },
      async shareAnswerKeyWhatsApp() {
        const filename = buildPdfFilename(className, subjectName, title, 'Answer-Key');
        const text = getAnswerKeyText();
        const nav = navigator as Navigator & {
          canShare?: (data: { files?: File[] }) => boolean;
        };
        if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
          try {
            const blob = await exportAnswerSheets();
            const file = new File([blob], filename, { type: 'application/pdf' });
            if (nav.canShare({ files: [file] })) {
              await nav.share({
                title: `Answer Key — ${title || 'Exam Paper'}`,
                text,
                files: [file],
              });
              return 'shared-file';
            }
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              return 'shared-file';
            }
          }
        }
        return 'open-link';
      },
      getAnswerKeyText,
    }),
    [className, subjectName, title, exportPaperSheets, exportAnswerSheets, getAnswerKeyText]
  );

  // Subtle background watermark: user's uploaded school logo (when present) or default school emblem + ParchaPro app name watermark (Free plan only)
  const renderWatermark = () => {
    if (hideAppBranding && !hasLogo) return null;
    const wmSrc = hasLogo ? branding!.logoDataUrl! : '/default_school_logo.png';
    const wmSize = hasLogo ? 360 : 320;
    const wmText = !hideAppBranding ? 'ParchaPro' : '';
    const wmAngle = hasLogo ? -18 : -22;
    return (
      <div
        data-pdf-watermark="true"
        data-watermark-src={wmSrc}
        data-watermark-text={wmText}
        data-watermark-has-logo={hasLogo ? '1' : '0'}
        className="pointer-events-none select-none overflow-hidden"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '24px',
          zIndex: 0,
        }}
        aria-hidden="true"
      >
        <img
          src={wmSrc}
          alt=""
          style={{
            width: `${wmSize}px`,
            height: `${wmSize}px`,
            objectFit: 'contain',
            opacity: hasLogo ? 0.13 : 0.10,
            flexShrink: 0,
          }}
        />
        {wmText && (
          <span
            className="font-display font-bold uppercase text-black whitespace-nowrap"
            style={{
              display: 'inline-block',
              fontSize: hasLogo ? '46px' : '50px',
              letterSpacing: hasLogo ? '0.26em' : '0.2em',
              opacity: 0.14,
              transform: `rotate(${wmAngle}deg)`,
              transformOrigin: 'center center',
            }}
          >
            {wmText}
          </span>
        )}
      </div>
    );
  };

  const renderPaperHeader = (allowEdit: boolean) => {
    const syllabusText =
      chapterNames.length > 0 ? chapterNames.join(', ') : 'All Selected Chapters';
    const bubbleCount = Math.min(mcqItems.length, 40);
    const bubbleCols = 4;
    const perCol = Math.ceil(bubbleCount / bubbleCols);

    return (
      <div className="mb-2">
        {/* Top Centered Academy Title & Address */}
        <div className={`relative text-center mb-2.5 ${!hideAppBranding ? 'px-[88px]' : ''}`}>
          {!hideAppBranding && (
            <div className="absolute top-0 right-0 flex items-center gap-1.5 bg-white border border-neutral-300 rounded px-2 py-1">
              <img
                src="/favicon.png"
                alt="ParchaPro"
                className="w-4 h-4 rounded-[3px] object-contain shrink-0"
              />
              <span className="font-display text-[10px] font-bold tracking-tight text-black whitespace-nowrap leading-none">
                Parcha<span className="text-[#14532D]">Pro</span>
              </span>
            </div>
          )}
          <h2 className="text-[26px] font-bold tracking-tight text-black leading-[1.15]">
            {branding?.schoolName?.trim() || 'The Abdullah School System'}
          </h2>
          {branding?.address || branding?.phone || branding?.tagline ? (
            <p className="text-[11px] font-semibold text-black mt-0.5">
              {branding?.address || branding?.tagline || ''}
              {(branding?.address || branding?.tagline) && branding?.phone ? '  ·  ' : ''}
              {branding?.phone ? `Tel: ${branding.phone}` : ''}
            </p>
          ) : (
            <p className="text-[11px] font-semibold text-black mt-0.5">
              Excellence in Education · Examination Department
            </p>
          )}
        </div>

        {/* Logo Left + Structured Notched-Label Box Grid Right */}
        <div className="flex items-stretch gap-3">
          <div className="w-[86px] shrink-0 flex items-center justify-center">
            <img
              src={hasLogo ? branding!.logoDataUrl : '/default_school_logo.png'}
              alt={branding?.schoolName?.trim() || 'The Abdullah School System'}
              className="w-[82px] h-[82px] object-contain"
            />
          </div>

          <div className="flex-1 min-w-0 space-y-2.5 pt-1">
            {/* Row 1: Student Name | Roll Number | Class Name | Paper Code */}
            <div className="grid grid-cols-12 gap-2">
              <NotchedField label="Student Name" value="" className="col-span-4" />
              <NotchedField label="Roll Number" value="" className="col-span-3" />
              <NotchedField
                label="Class Name"
                value={className || '—'}
                className="col-span-3"
                valueClassName="uppercase"
              />
              <NotchedField
                label="Paper Code"
                value={paperCode}
                className="col-span-2"
                valueClassName="tabular-nums tracking-wider"
              />
            </div>

            {/* Row 2: Subject Name | Time Allowed | Total Marks | Exam Date */}
            <div className="grid grid-cols-12 gap-2">
              <NotchedField label="Subject Name" value={subjectName || '—'} className="col-span-4" />
              <NotchedField
                label="Time Allowed"
                value={timeAllowed || ''}
                className="col-span-3"
                editable={allowEdit}
                onCommit={(next) => onUpdateMeta?.({ timeAllowed: next })}
              />
              <NotchedField
                label="Total Marks"
                value={totalMarks}
                className="col-span-2"
                valueClassName="tabular-nums"
              />
              <NotchedField
                label="Exam Date"
                value={examDate || ''}
                className="col-span-3"
                valueClassName="tabular-nums"
                editable={allowEdit}
                onCommit={(next) => onUpdateMeta?.({ examDate: next })}
              />
            </div>

            {/* Row 3: Exam Syllabus | Exam */}
            <div className="grid grid-cols-12 gap-2">
              <NotchedField
                label="Exam Syllabus"
                value={syllabusText}
                align="left"
                className="col-span-7"
              />
              <NotchedField
                label="Exam"
                value={title || 'Examination Paper'}
                align="left"
                className="col-span-5"
                editable={allowEdit}
                onCommit={(next) => onUpdateMeta?.({ title: next })}
              />
            </div>
          </div>
        </div>

        {/* Optional MCQ OMR Bubble Sheet (auto-shown when paper includes MCQs) */}
        {bubbleCount > 0 && (
          <div className="mt-2.5 border border-black px-3 py-2 grid grid-cols-4 gap-x-2">
            {Array.from({ length: bubbleCols }).map((_, colIdx) => {
              const start = colIdx * perCol;
              const end = Math.min(start + perCol, bubbleCount);
              return (
                <div
                  key={colIdx}
                  className={`space-y-1.5 text-[10.5px] font-bold text-black tabular-nums ${
                    colIdx > 0 ? 'border-l border-black pl-2.5' : ''
                  }`}
                >
                  {Array.from({ length: Math.max(0, end - start) }).map((__, rowIdx) => {
                    const num = start + rowIdx + 1;
                    return (
                      <div key={num} className="flex items-center gap-2">
                        <span className="w-5 text-right shrink-0 leading-none">{num}.</span>
                        <span className="flex items-center gap-1.5">
                          {OPTION_LETTERS.map((ltr) => (
                            <span
                              key={ltr}
                              className="w-[19px] h-[19px] rounded-full border-[1.25px] border-black inline-flex items-center justify-center text-center text-[9.5px] font-bold leading-none shrink-0"
                            >
                              {ltr}
                            </span>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        {(instructions?.trim() || allowEdit) && (
          <p className="mt-1.5 text-[10px] text-neutral-800 italic">
            <span className="font-bold not-italic">Instructions: </span>
            <InlineEditable
              value={instructions || ''}
              editable={allowEdit}
              multiline
              placeholder="Click to add instructions"
              onCommit={(next) => onUpdateMeta?.({ instructions: next })}
              className="italic"
            />
          </p>
        )}
      </div>
    );
  };

  const renderPaperBlock = (block: AtomicBlock, allowEdit: boolean) => {
    if (block.kind === 'part-banner') {
      return (
        <div className="pt-2 pb-1">
          <div className="border-t border-black pt-1 flex items-center justify-center gap-5">
            <span className="text-[13px] font-bold text-black">{block.partLabelEn}</span>
            <span dir="rtl" className="font-urdu text-[15px] font-bold text-black leading-[1.9]">
              {block.partLabelUr}
            </span>
          </div>
        </div>
      );
    }

    if (block.kind === 'section-header') {
      const { group } = block;
      const meta = getQuestionTypeMeta(resolvedTypes, group.type);
      const headingEn = (meta.paperHeading || '').trim() || meta.label;
      const headingUr = (meta.paperHeadingUr || '').trim() || meta.labelUr || meta.label;
      const showBilingualUr =
        language === 'bilingual' &&
        Boolean(headingUr) &&
        headingUr.trim().toLowerCase() !== headingEn.trim().toLowerCase();
      const effectiveCount = group.attemptCount ?? group.items.length;
      const subset = group.items.slice(0, effectiveCount);
      const perMark =
        effectiveCount > 0 ? Math.round((group.sectionMarks / effectiveCount) * 100) / 100 : 0;
      const isUniform =
        effectiveCount > 0 &&
        subset.every((e) => Math.abs((Number(e.q.marks) || 0) - perMark) < 0.01);
      const marksLabel = isUniform
        ? `(${perMark} x ${effectiveCount} = ${group.sectionMarks})`
        : `[${group.sectionMarks} ${group.sectionMarks === 1 ? 'Mark' : 'Marks'}]`;

      return (
        <div className="pt-2 pb-1">
          <div
            className={`flex items-baseline justify-between gap-4 ${
              group.isUrduSection ? 'flex-row-reverse' : ''
            }`}
          >
            <h3
              className={`font-bold text-black ${
                group.isUrduSection
                  ? 'font-urdu text-[15px] leading-[2.2]'
                  : 'text-[13px] tracking-tight'
              }`}
            >
              {group.isUrduSection ? (
                <>
                  سوال نمبر {group.sectionNumber}: {headingUr}
                  {group.attemptCount && (
                    <span className="font-urdu font-semibold mr-2">
                      (کوئی سے {group.attemptCount} حل کریں)
                    </span>
                  )}
                </>
              ) : (
                <>
                  Q{group.sectionNumber}. {headingEn}
                  {group.attemptCount && (
                    <span className="font-bold ml-1.5">(Any {group.attemptCount})</span>
                  )}
                  {showBilingualUr && (
                    <span className="font-urdu font-normal ml-2.5 text-[13px]" dir="rtl">
                      ({headingUr}
                      {group.attemptCount ? ` - کوئی سے ${group.attemptCount}` : ''})
                    </span>
                  )}
                </>
              )}
            </h3>
            <span className="text-[12px] font-bold tabular-nums whitespace-nowrap text-black">
              {marksLabel}
            </span>
          </div>
        </div>
      );
    }

    if (block.kind === 'words-inline') {
      const items = block.wordItems || [];
      const isUrSec = block.group.isUrduSection;
      return (
        <div
          dir={isUrSec ? 'rtl' : 'ltr'}
          className={`py-1.5 print-break-inside-avoid flex flex-wrap items-baseline gap-x-6 gap-y-1.5 ${
            isUrSec
              ? 'font-urdu text-[15px] leading-[2.2] text-right'
              : 'text-[12.5px] leading-[1.6] text-left'
          }`}
        >
          {items.map(({ q, sourceIndex, questionIndex }) => {
            const itemIsUrdu =
              q.language === 'ur' || (Boolean(q.questionTextUr) && !q.questionText) || isUrSec;
            const displayText = itemIsUrdu
              ? q.questionTextUr || q.questionText || ''
              : q.questionText || q.questionTextUr || '';
            return (
              <span
                key={`${q.id}-${sourceIndex}`}
                dir={itemIsUrdu ? 'rtl' : 'ltr'}
                className="inline-flex items-baseline gap-1.5 whitespace-nowrap"
              >
                <span className="font-bold tabular-nums">({questionIndex + 1})</span>
                <InlineEditable
                  value={displayText}
                  editable={allowEdit && sourceIndex >= 0}
                  dir={itemIsUrdu ? 'rtl' : 'ltr'}
                  className={`font-medium text-black ${itemIsUrdu ? 'font-urdu text-[15px]' : ''}`}
                  onCommit={(next) =>
                    onUpdateQuestion?.(
                      sourceIndex,
                      itemIsUrdu
                        ? { questionTextUr: next, questionText: next }
                        : { questionText: next }
                    )
                  }
                />
              </span>
            );
          })}
        </div>
      );
    }

    const q = block.question!;
    const sIdx = block.sourceIndex ?? -1;
    const idx = block.questionIndex ?? 0;
    const qIsUrdu = q.language === 'ur' || isUrduType(resolvedTypes, block.group.type);
    const isWordItem = isWordsMeaningType(q.type);
    const showEnglish = q.language !== 'ur' && Boolean(q.questionText);
    const showUrdu =
      (q.language === 'ur' || q.language === 'bilingual') &&
      Boolean(q.questionTextUr || (q.language === 'ur' && q.questionText));

    return (
      <div className="py-1 print-break-inside-avoid text-[12px] leading-[1.48]">
        <div
          className={`flex items-start gap-2.5 ${qIsUrdu ? 'flex-row-reverse text-right' : ''}`}
        >
          <span className="font-bold tabular-nums shrink-0 w-6">
            {qIsUrdu ? `(${idx + 1})` : `${idx + 1}.`}
          </span>
          <div className="flex-1 min-w-0 space-y-0.5">
            {showEnglish && (
              <div className={isWordItem ? 'flex items-baseline justify-between gap-4' : ''}>
                <InlineEditable
                  value={q.questionText}
                  editable={allowEdit && sIdx >= 0}
                  multiline={!isWordItem}
                  dir="ltr"
                  className={isWordItem ? 'text-black font-medium' : 'text-black w-full'}
                  onCommit={(next) => onUpdateQuestion?.(sIdx, { questionText: next })}
                />
                {isWordItem && (
                  <span className="flex-1 border-b border-dotted border-black min-w-[120px] max-w-[260px]" />
                )}
              </div>
            )}

            {showUrdu && (
              <div
                dir="rtl"
                className={
                  isWordItem
                    ? 'flex items-baseline justify-between gap-4 text-right'
                    : 'text-right'
                }
              >
                <InlineEditable
                  value={q.questionTextUr || q.questionText}
                  editable={allowEdit && sIdx >= 0}
                  multiline={!isWordItem}
                  dir="rtl"
                  className={`font-urdu text-[14.5px] leading-[2.2] text-black text-right ${
                    isWordItem ? 'font-medium' : 'w-full'
                  }`}
                  onCommit={(next) =>
                    onUpdateQuestion?.(
                      sIdx,
                      q.language === 'ur'
                        ? { questionTextUr: next, questionText: next }
                        : { questionTextUr: next }
                    )
                  }
                />
                {isWordItem && (
                  <span className="flex-1 border-b border-dotted border-black min-w-[120px] max-w-[260px]" />
                )}
              </div>
            )}

            {!showEnglish && !showUrdu && (
              <InlineEditable
                value={q.questionText || q.questionTextUr || ''}
                editable={allowEdit && sIdx >= 0}
                multiline
                className="text-black w-full"
                onCommit={(next) => onUpdateQuestion?.(sIdx, { questionText: next })}
              />
            )}

            {q.type === 'mcq' && q.options && q.options.length > 0 && (
              <div
                dir={qIsUrdu ? 'rtl' : 'ltr'}
                className="mt-0.5 grid grid-cols-4 gap-x-3 gap-y-0.5 text-[11.5px]"
              >
                {q.options.map((opt, optIdx) => (
                  <div
                    key={optIdx}
                    className={`flex items-baseline gap-1 ${
                      qIsUrdu ? 'font-urdu text-[12.5px] leading-[1.95]' : ''
                    }`}
                  >
                    <span className="font-bold shrink-0">
                      ({qIsUrdu ? OPTION_LETTERS_UR[optIdx] : OPTION_LETTERS[optIdx]})
                    </span>
                    <InlineEditable
                      value={opt}
                      editable={allowEdit && sIdx >= 0}
                      dir={qIsUrdu ? 'rtl' : 'ltr'}
                      className="break-words min-w-0 flex-1"
                      onCommit={(next) => {
                        const updated = [...(q.options || ['', '', '', ''])];
                        updated[optIdx] = next;
                        onUpdateQuestion?.(sIdx, { options: updated });
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderAnswerHeader = () => (
    <div className={`relative border-b-2 border-black pb-3 mb-3 text-center ${!hideAppBranding ? 'px-[88px]' : ''}`}>
      {!hideAppBranding && (
        <div className="absolute top-0 right-0 flex items-center gap-1.5 bg-white border border-neutral-300 rounded px-2 py-1">
          <img
            src="/favicon.png"
            alt="ParchaPro"
            className="w-4 h-4 rounded-[3px] object-contain shrink-0"
          />
          <span className="font-display text-[10px] font-bold tracking-tight text-black whitespace-nowrap leading-none">
            Parcha<span className="text-[#14532D]">Pro</span>
          </span>
        </div>
      )}
      <div className="flex items-center justify-center gap-2 mb-1">
        <img
          src={hasLogo ? branding!.logoDataUrl : '/default_school_logo.png'}
          alt={branding?.schoolName?.trim() || 'The Abdullah School System'}
          className="w-6 h-6 object-contain"
        />
        <p className="text-[13px] font-bold uppercase tracking-wide text-black">
          {branding?.schoolName?.trim() || 'The Abdullah School System'}
        </p>
      </div>
      <h3 className="text-[17px] font-bold uppercase tracking-wide text-black mt-0.5">
        Answer Key — {title || 'Examination Paper'}
      </h3>
      <p className="text-[11px] font-semibold text-black mt-1">
        {className || '—'} · {subjectName || '—'} · Paper Code: {paperCode}
        {examDate ? ` · ${examDate}` : ''} · Total Marks: {totalMarks}
      </p>
    </div>
  );

  const renderAnswerBlock = (block: AnswerBlock, allowEdit: boolean) => {
    if (block.kind === 'ans-section-header') {
      return (
        <div className="pt-3 pb-1.5">
          <h4 className="text-[12px] font-bold uppercase tracking-wide border-b border-black pb-0.5">
            {block.label}
          </h4>
        </div>
      );
    }

    if (block.kind === 'ans-mcq-grid') {
      return (
        <div className="py-1.5 grid grid-cols-6 gap-2 text-[11.5px]">
          {(block.answeredMcqs || []).map(({ q, idx }) => (
            <div
              key={`${q.id}-k-${idx}`}
              className="border border-black px-2 py-1 text-center tabular-nums"
            >
              <span className="font-semibold">{idx}:</span>{' '}
              <span className="font-bold">{OPTION_LETTERS[q.correctOptionIndex ?? 0]}</span>
            </div>
          ))}
        </div>
      );
    }

    const entry = block.item!;
    const isUrduAns = entry.q.language === 'ur' || isUrduType(resolvedTypes, entry.q.type);
    const showWordPrefix = isWordsMeaningType(entry.q.type);
    const wordLabel = entry.q.questionTextUr || entry.q.questionText || '';
    return (
      <div className="py-1.5 flex items-start gap-2 text-[12px] border-b border-dotted border-neutral-400 last:border-b-0">
        <span className="font-semibold tabular-nums shrink-0 w-6">{entry.idx}.</span>
        <div
          dir={isUrduAns ? 'rtl' : 'ltr'}
          className={
            isUrduAns ? 'font-urdu text-[14px] leading-[2.1] flex-1 text-right' : 'flex-1'
          }
        >
          {showWordPrefix && wordLabel && (
            <span className="font-bold mr-1.5 ml-1.5">{wordLabel} — </span>
          )}
          <InlineEditable
            value={entry.q.answerText || ''}
            editable={allowEdit && entry.sourceIndex >= 0}
            multiline
            dir={isUrduAns ? 'rtl' : 'ltr'}
            className="w-full"
            onCommit={(next) => onUpdateQuestion?.(entry.sourceIndex, { answerText: next })}
          />
        </div>
      </div>
    );
  };

  const renderSheetFooter = (leftLabel: string, pageIdx: number, totalCount: number) => (
    <div
      className={`relative z-10 pt-2 border-t border-neutral-300 grid items-center text-[9.5px] leading-tight text-neutral-700 shrink-0 min-h-[26px] ${
        hideAppBranding ? 'grid-cols-2' : 'grid-cols-3'
      }`}
    >
      <span className="tabular-nums truncate text-left">{leftLabel}</span>
      {!hideAppBranding && (
        <span className="inline-flex items-center justify-center gap-1 font-semibold tracking-tight whitespace-nowrap text-neutral-800">
          <img
            src="/favicon.png"
            alt=""
            className="w-3.5 h-3.5 rounded-[2px] object-contain shrink-0"
          />
          <span>
            Powered by Parcha<span className="text-[#14532D]">Pro</span>
          </span>
        </span>
      )}
      <span className="font-semibold tabular-nums whitespace-nowrap text-right">
        Page {pageIdx + 1} of {totalCount}
      </span>
    </div>
  );

  const renderPaperSheetNode = (
    blocks: AtomicBlock[],
    pageIdx: number,
    totalCount: number,
    isExport: boolean
  ) => {
    const allowEdit = Boolean(editMode && !isExport);
    return (
      <div
        key={`${isExport ? 'exp' : 'vis'}-paper-${pageIdx}`}
        data-a4-sheet={isExport ? 'paper' : undefined}
        className="a4-page-box font-paper-en text-black bg-white"
      >
        {renderWatermark()}

        <div className="relative z-10 flex-1 min-h-0 flex flex-col">
          {pageIdx === 0 ? (
            renderPaperHeader(allowEdit)
          ) : (
            <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-700 border-b border-black pb-1.5 mb-2.5 min-h-[26px]">
              <span className="truncate flex items-center gap-1.5">
                <img
                  src={hasLogo ? branding!.logoDataUrl : '/default_school_logo.png'}
                  alt=""
                  className="w-4 h-4 object-contain shrink-0"
                />
                <span className="truncate">
                  {branding?.schoolName?.trim() || 'The Abdullah School System'} —{' '}
                  {title || 'Examination Paper'} (Code: {paperCode})
                </span>
              </span>
              <span className="whitespace-nowrap ml-3">
                {className} · {subjectName}
              </span>
            </div>
          )}

          {questions.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded mt-6">
              No questions selected yet. Choose chapters and click Auto Generate or select questions from the bank.
            </div>
          ) : (
            <div>
              {blocks.map((b) => (
                <div key={b.key}>{renderPaperBlock(b, allowEdit)}</div>
              ))}
            </div>
          )}
        </div>

        {renderSheetFooter(`Print Date/Time: ${printStamp}`, pageIdx, totalCount)}
      </div>
    );
  };

  const renderAnswerSheetNode = (
    blocks: AnswerBlock[],
    pageIdx: number,
    totalCount: number,
    isExport: boolean
  ) => {
    const allowEdit = Boolean(editMode && !isExport);
    return (
      <div
        key={`${isExport ? 'exp' : 'vis'}-ans-${pageIdx}`}
        data-a4-sheet={isExport ? 'answer-key' : undefined}
        className="a4-page-box font-paper-en text-black bg-white"
      >
        {renderWatermark()}

        <div className="relative z-10 flex-1 min-h-0 flex flex-col">
          {pageIdx === 0 ? (
            renderAnswerHeader()
          ) : (
            <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-700 border-b border-black pb-1.5 mb-2.5 min-h-[26px]">
              <span className="truncate">
                Answer Key — {title || 'Examination Paper'} (Code: {paperCode})
              </span>
              <span className="whitespace-nowrap ml-3">
                {className} · {subjectName}
              </span>
            </div>
          )}

          {!hasAnswerKeyContent ? (
            <p className="text-xs text-neutral-600 text-center italic py-10">
              No reference answers were recorded for the selected questions.
            </p>
          ) : (
            <div>
              {blocks.map((b) => (
                <div key={b.key}>{renderAnswerBlock(b, allowEdit)}</div>
              ))}
            </div>
          )}
        </div>

        {renderSheetFooter(`Answer Key · Code: ${paperCode}`, pageIdx, totalCount)}
      </div>
    );
  };

  const visibleSheetCount =
    paperPages.length + (includeAnswerKey && questions.length > 0 ? answerPages.length : 0);
  const totalUnscaledHeight =
    visibleSheetCount * A4_HEIGHT + Math.max(0, visibleSheetCount - 1) * PAGE_GAP;

  return (
    <div ref={outerContainerRef} className="w-full">
      {/* Hidden exact-width measurement layer (never printed, never visible) */}
      <div className="a4-page-measure font-paper-en text-black" aria-hidden="true">
        <div ref={paperMeasureHeaderRef}>{renderPaperHeader(false)}</div>
        {paperBlocks.map((b) => (
          <div
            key={`m-${b.key}`}
            ref={(el) => {
              paperMeasureBlocksRef.current[b.key] = el;
            }}
          >
            {renderPaperBlock(b, false)}
          </div>
        ))}
        <div ref={ansMeasureHeaderRef}>{renderAnswerHeader()}</div>
        {answerBlocks.map((b) => (
          <div
            key={`ma-${b.key}`}
            ref={(el) => {
              ansMeasureBlocksRef.current[b.key] = el;
            }}
          >
            {renderAnswerBlock(b, false)}
          </div>
        ))}
      </div>

      {/* Off-screen unscaled export host so PDF captures are always crisp 794x1123 A4 regardless of mobile screen width */}
      <div className="a4-export-host" aria-hidden="true">
        <div ref={paperExportWrapRef}>
          {paperPages.map((pg, idx) => renderPaperSheetNode(pg, idx, paperPages.length, true))}
        </div>
        <div ref={answerExportWrapRef}>
          {answerPages.map((pg, idx) => renderAnswerSheetNode(pg, idx, answerPages.length, true))}
        </div>
      </div>

      {/* Visible scaled A4 preview sheets (unscaled automatically during window.print()) */}
      <div
        className="a4-scale-outer mx-auto overflow-hidden"
        style={{
          width: Math.round(A4_WIDTH * scale),
          height: Math.round(totalUnscaledHeight * scale),
        }}
      >
        <div
          className="a4-scale-inner flex flex-col"
          style={{
            width: A4_WIDTH,
            gap: PAGE_GAP,
            transform: scale < 1 ? `scale(${scale})` : 'none',
            transformOrigin: 'top left',
          }}
        >
          {paperPages.map((pg, idx) => renderPaperSheetNode(pg, idx, paperPages.length, false))}
          {includeAnswerKey &&
            questions.length > 0 &&
            answerPages.map((pg, idx) =>
              renderAnswerSheetNode(pg, idx, answerPages.length, false)
            )}
        </div>
      </div>
    </div>
  );
});
