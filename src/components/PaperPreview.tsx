import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  QUESTION_TYPE_LABELS,
  type LanguageMode,
  type PaperQuestionSnapshot,
  type QuestionType,
  type SchoolBranding,
} from '../types/index.ts';
import { isValidLogoSrc } from '../lib/imageUtils.ts';
import {
  buildPdfFilename,
  captureSheetsToPdfBlob,
  formatAnswerKeyWhatsAppText,
  triggerBlobDownload,
} from '../lib/pdfAndShare.ts';
import { BilingualText } from './UrduText.tsx';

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
const SECTION_ORDER: QuestionType[] = ['mcq', 'short', 'long', 'grammar_en', 'grammar_ur'];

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
  isUrduSection: boolean;
  items: PaperQuestionSnapshot[];
}

interface AtomicBlock {
  key: string;
  kind: 'part-banner' | 'section-header' | 'question';
  group: GroupedSection;
  partLabelEn?: string;
  partLabelUr?: string;
  question?: PaperQuestionSnapshot;
  questionIndex?: number;
}

interface AnswerBlock {
  key: string;
  kind: 'ans-section-header' | 'ans-mcq-grid' | 'ans-item';
  type: QuestionType;
  label: string;
  answeredMcqs?: Array<{ q: PaperQuestionSnapshot; idx: number }>;
  item?: { q: PaperQuestionSnapshot; idx: number };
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
  const datePart = now.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).replace(/ /g, '-');
  const timePart = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} ${timePart}`;
}

function NotchedField({
  label,
  value,
  className = '',
  valueClassName = '',
  align = 'center',
}: {
  label: string;
  value?: string | number;
  className?: string;
  valueClassName?: string;
  align?: 'left' | 'center';
}) {
  return (
    <div
      className={`relative border border-black px-2 pt-[7px] pb-[3px] min-h-[30px] flex items-center ${
        align === 'center' ? 'justify-center' : 'justify-start'
      } ${className}`}
    >
      <span className="absolute -top-[6.5px] left-1.5 bg-white px-1 text-[8.5px] font-bold leading-none text-black whitespace-nowrap">
        {label}
      </span>
      <span
        className={`text-[10.5px] font-bold text-black leading-tight truncate w-full ${
          align === 'center' ? 'text-center' : 'text-left'
        } ${valueClassName}`}
      >
        {value ?? ''}
      </span>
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
    onPageCountChange,
  },
  ref
) {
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
    return SECTION_ORDER.map((type) => ({
      type,
      items: questions.filter((q) => q.type === type),
    }))
      .filter((g) => g.items.length > 0)
      .map((g) => {
        secNum += 1;
        const marks =
          Math.round(g.items.reduce((s, q) => s + (Number(q.marks) || 0), 0) * 100) / 100;
        return {
          type: g.type,
          sectionNumber: secNum,
          sectionMarks: marks,
          isUrduSection: g.type === 'grammar_ur' || isUrduPrimary,
          items: g.items,
        };
      });
  }, [questions, isUrduPrimary]);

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
      group.items.forEach((q, idx) => {
        list.push({
          key: `q-${group.type}-${q.id}-${idx}`,
          kind: 'question',
          group,
          question: q,
          questionIndex: idx,
        });
      });
    }
    return list;
  }, [grouped]);

  const answerBlocks: AnswerBlock[] = useMemo(() => {
    const list: AnswerBlock[] = [];
    for (const group of grouped) {
      const answered = group.items
        .map((q, idx) => ({ q, idx: idx + 1 }))
        .filter(
          ({ q }) =>
            (q.type === 'mcq' && typeof q.correctOptionIndex === 'number') ||
            Boolean(q.answerText && q.answerText.trim())
        );
      if (answered.length === 0) continue;
      list.push({
        key: `ans-sec-${group.type}`,
        kind: 'ans-section-header',
        type: group.type,
        label: QUESTION_TYPE_LABELS[group.type].label,
      });
      if (group.type === 'mcq') {
        list.push({
          key: `ans-mcq-grid-${group.type}`,
          kind: 'ans-mcq-grid',
          type: group.type,
          label: QUESTION_TYPE_LABELS[group.type].label,
          answeredMcqs: answered,
        });
      } else {
        answered.forEach((entry) => {
          list.push({
            key: `ans-item-${group.type}-${entry.q.id}-${entry.idx}`,
            kind: 'ans-item',
            type: group.type,
            label: QUESTION_TYPE_LABELS[group.type].label,
            item: entry,
          });
        });
      }
    }
    return list;
  }, [grouped]);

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
      }),
    [branding, title, className, subjectName, examDate, totalMarks, questions]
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

  // Subtle centered logo watermark placed behind all sheet content (same logo uploaded by user)
  const renderWatermark = () => {
    if (!hasLogo) return null;
    return (
      <div
        className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0"
        aria-hidden="true"
      >
        <img
          src={branding!.logoDataUrl}
          alt=""
          className="w-[410px] h-[410px] max-w-[66%] max-h-[46%] object-contain opacity-[0.11]"
        />
      </div>
    );
  };

  // Classic Pakistani academy paper header: centered school title + address, logo left, notched field box grid right
  const renderPaperHeader = () => {
    const syllabusText =
      chapterNames.length > 0 ? chapterNames.join(', ') : 'All Selected Chapters';
    const examLabel = [title || 'Examination Paper', examDate].filter(Boolean).join(' — ');
    const bubbleCount = Math.min(mcqItems.length, 40);
    const bubbleCols = 4;
    const perCol = Math.ceil(bubbleCount / bubbleCols);

    return (
      <div className="mb-2">
        {/* Top Centered Academy Title & Address */}
        <div className="text-center mb-2.5">
          <h2 className="text-[26px] font-bold tracking-tight text-black leading-[1.15]">
            {branding?.schoolName || 'School / Academy Name'}
          </h2>
          {(branding?.address || branding?.phone || branding?.tagline) && (
            <p className="text-[11px] font-semibold text-black mt-0.5">
              {branding?.address || branding?.tagline || ''}
              {(branding?.address || branding?.tagline) && branding?.phone ? '  ·  ' : ''}
              {branding?.phone ? `Tel: ${branding.phone}` : ''}
            </p>
          )}
        </div>

        {/* Logo Left + Structured Notched-Label Box Grid Right */}
        <div className="flex items-stretch gap-3">
          <div className="w-[86px] shrink-0 flex items-center justify-center">
            {hasLogo ? (
              <img
                src={branding!.logoDataUrl}
                alt={branding?.schoolName || 'School Logo'}
                className="w-[82px] h-[82px] object-contain"
              />
            ) : (
              <div className="w-[78px] h-[78px] border border-dashed border-slate-300 flex items-center justify-center text-[10px] text-slate-400 uppercase tracking-wider text-center print:hidden">
                Logo
              </div>
            )}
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
              <NotchedField label="Time Allowed" value={timeAllowed || ''} className="col-span-3" />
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
                value={examLabel}
                align="left"
                className="col-span-5"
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
                              className="w-[19px] h-[19px] rounded-full border-[1.25px] border-black inline-flex items-center justify-center text-[9.5px] font-bold leading-none shrink-0"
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

        {instructions && instructions.trim() && (
          <p className="mt-1.5 text-[10px] text-neutral-800 italic">
            <span className="font-bold not-italic">Instructions: </span>
            {instructions}
          </p>
        )}
      </div>
    );
  };

  const renderPaperBlock = (block: AtomicBlock) => {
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
      const meta = QUESTION_TYPE_LABELS[group.type];
      const count = group.items.length;
      const perMark = count > 0 ? Math.round((group.sectionMarks / count) * 100) / 100 : 0;
      const isUniform =
        count > 0 && group.items.every((q) => Math.abs((Number(q.marks) || 0) - perMark) < 0.01);
      const marksLabel = isUniform
        ? `(${perMark} x ${count} = ${group.sectionMarks})`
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
                  سوال نمبر {group.sectionNumber}: {meta.labelUr}
                </>
              ) : (
                <>
                  Q{group.sectionNumber}. {meta.label}
                  {language === 'bilingual' && (
                    <span className="font-urdu font-normal ml-2.5 text-[13px]" dir="rtl">
                      ({meta.labelUr})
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

    const q = block.question!;
    const idx = block.questionIndex ?? 0;
    const qIsUrdu = q.language === 'ur' || block.group.type === 'grammar_ur';

    return (
      <div className="py-1 print-break-inside-avoid text-[12px] leading-[1.48]">
        <div
          className={`flex items-start gap-2.5 ${qIsUrdu ? 'flex-row-reverse text-right' : ''}`}
        >
          <span className="font-bold tabular-nums shrink-0 w-6">
            {qIsUrdu ? `(${idx + 1})` : `${idx + 1}.`}
          </span>
          <div className="flex-1 min-w-0">
            <BilingualText
              text={q.questionText}
              textUr={q.questionTextUr}
              language={q.language}
              className="text-black"
              urduClassName="text-[14.5px] text-black"
            />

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
                    <span className="break-words min-w-0">{opt}</span>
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
    <div className="border-b-2 border-black pb-3 mb-3 text-center">
      {branding?.schoolName && (
        <p className="text-[13px] font-bold uppercase tracking-wide text-black">
          {branding.schoolName}
        </p>
      )}
      <h3 className="text-[17px] font-bold uppercase tracking-wide text-black mt-0.5">
        Answer Key — {title || 'Examination Paper'}
      </h3>
      <p className="text-[11px] font-semibold text-black mt-1">
        {className || '—'} · {subjectName || '—'} · Paper Code: {paperCode}
        {examDate ? ` · ${examDate}` : ''} · Total Marks: {totalMarks}
      </p>
    </div>
  );

  const renderAnswerBlock = (block: AnswerBlock) => {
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
    const isUrduAns = entry.q.language === 'ur' || entry.q.type === 'grammar_ur';
    return (
      <div className="py-1.5 flex items-start gap-2 text-[12px] border-b border-dotted border-neutral-400 last:border-b-0">
        <span className="font-semibold tabular-nums shrink-0 w-6">{entry.idx}.</span>
        <div
          dir={isUrduAns ? 'rtl' : 'ltr'}
          className={
            isUrduAns ? 'font-urdu text-[14px] leading-[2.1] flex-1 text-right' : 'flex-1'
          }
        >
          {entry.q.answerText}
        </div>
      </div>
    );
  };

  const renderPaperSheetNode = (
    blocks: AtomicBlock[],
    pageIdx: number,
    totalCount: number,
    isExport: boolean
  ) => (
    <div
      key={`${isExport ? 'exp' : 'vis'}-paper-${pageIdx}`}
      data-a4-sheet={isExport ? 'paper' : undefined}
      className="a4-page-box font-paper-en text-black bg-white"
    >
      {renderWatermark()}

      <div className="relative z-10 flex-1 min-h-0 flex flex-col">
        {pageIdx === 0 ? (
          renderPaperHeader()
        ) : (
          <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-700 border-b border-black pb-1.5 mb-2.5 h-[26px]">
            <span className="truncate">
              {branding?.schoolName ? `${branding.schoolName} — ` : ''}
              {title || 'Examination Paper'} (Code: {paperCode})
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
              <div key={b.key}>{renderPaperBlock(b)}</div>
            ))}
          </div>
        )}
      </div>

      <div className="relative z-10 pt-2 border-t border-neutral-300 flex items-center justify-between text-[9.5px] text-neutral-700 shrink-0 h-[24px]">
        <span className="tabular-nums truncate">Print Date/Time: {printStamp}</span>
        <span className="font-semibold tabular-nums whitespace-nowrap ml-4">
          Page {pageIdx + 1} of {totalCount}
        </span>
      </div>
    </div>
  );

  const renderAnswerSheetNode = (
    blocks: AnswerBlock[],
    pageIdx: number,
    totalCount: number,
    isExport: boolean
  ) => (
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
          <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-700 border-b border-black pb-1.5 mb-2.5 h-[26px]">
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
              <div key={b.key}>{renderAnswerBlock(b)}</div>
            ))}
          </div>
        )}
      </div>

      <div className="relative z-10 pt-2 border-t border-neutral-300 flex items-center justify-between text-[9.5px] text-neutral-700 shrink-0 h-[24px]">
        <span className="truncate">
          Answer Key · {branding?.schoolName || title || 'Examination Paper'} · Code: {paperCode}
        </span>
        <span className="font-semibold tabular-nums whitespace-nowrap ml-4">
          Page {pageIdx + 1} of {totalCount}
        </span>
      </div>
    </div>
  );

  const visibleSheetCount =
    paperPages.length + (includeAnswerKey && questions.length > 0 ? answerPages.length : 0);
  const totalUnscaledHeight =
    visibleSheetCount * A4_HEIGHT + Math.max(0, visibleSheetCount - 1) * PAGE_GAP;

  return (
    <div ref={outerContainerRef} className="w-full">
      {/* Hidden exact-width measurement layer (never printed, never visible) */}
      <div className="a4-page-measure font-paper-en text-black" aria-hidden="true">
        <div ref={paperMeasureHeaderRef}>{renderPaperHeader()}</div>
        {paperBlocks.map((b) => (
          <div
            key={`m-${b.key}`}
            ref={(el) => {
              paperMeasureBlocksRef.current[b.key] = el;
            }}
          >
            {renderPaperBlock(b)}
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
            {renderAnswerBlock(b)}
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
