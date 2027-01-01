import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Crown,
  Download,
  FileText,
  Globe,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildPdfFilename,
  captureSheetsToPdfBlob,
  triggerBlobDownload,
} from '../lib/pdfAndShare.ts';
import {
  getQuestionTypeMeta,
  isUrduType,
  isWordsMeaningType,
} from '../lib/questionTypes.ts';
import type {
  AcademicClass,
  Chapter,
  CustomQuestionType,
  Question,
  Subject,
} from '../types/index.ts';
import { FormattedAnswer } from './FormattedAnswer.tsx';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const OPTION_LETTERS_UR = ['الف', 'ب', 'ج', 'د'];
const PRIORITY_TYPE_ORDER: Record<string, number> = {
  mcq: 1,
  short: 2,
  long: 3,
};

// Exact A4 dimensions at 96dpi (210mm x 297mm)
const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const A4_PAD_TOP = 44;
const A4_PAD_BOTTOM = 38;
const FOOTER_RESERVE = 34;
const CONTINUATION_HEADER_RESERVE = 36;
const SAFETY_BUFFER = 16;
const PAGE_1_BUDGET = A4_HEIGHT - A4_PAD_TOP - A4_PAD_BOTTOM - FOOTER_RESERVE - SAFETY_BUFFER;
const PAGE_N_BUDGET = PAGE_1_BUDGET - CONTINUATION_HEADER_RESERVE;
const PAGE_GAP = 22;

const NOTES_AUTHOR = 'Written by Abdullah Shahid';
const NOTES_APP_TITLE = 'ParchaPro Notes';

interface ChapterNotesModalProps {
  open: boolean;
  onClose: () => void;
  selectedClass: AcademicClass | null;
  selectedSubject: Subject | null;
  chapter: Chapter | null;
  questions: Question[];
  questionTypes: CustomQuestionType[];
  onNotice?: (notice: { tone: 'success' | 'error'; text: string }) => void;
  canDownload?: boolean;
  isAdmin?: boolean;
  isSharedWithUsers?: boolean;
  togglingShare?: boolean;
  onToggleShareNotes?: () => Promise<void> | void;
}

interface NotesSectionGroup {
  typeKey: string;
  sectionNumber: number;
  label: string;
  labelUr: string;
  isUrdu: boolean;
  items: Question[];
}

interface NotesBlock {
  key: string;
  kind: 'section-header' | 'mcq-item' | 'qa-item' | 'words-row';
  group: NotesSectionGroup;
  question?: Question;
  itemNumber?: number;
  wordPairItems?: Array<{ q: Question; num: number }>;
}

function hasUrduChars(text?: string): boolean {
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

function sortTypeKeys(keys: string[], allTypes: CustomQuestionType[]): string[] {
  return [...keys].sort((a, b) => {
    const prioA = PRIORITY_TYPE_ORDER[a] ?? 100;
    const prioB = PRIORITY_TYPE_ORDER[b] ?? 100;
    if (prioA !== prioB) return prioA - prioB;
    const metaA = getQuestionTypeMeta(allTypes, a);
    const metaB = getQuestionTypeMeta(allTypes, b);
    const orderDiff = (metaA.orderIndex ?? 100) - (metaB.orderIndex ?? 100);
    if (orderDiff !== 0) return orderDiff;
    return metaA.label.localeCompare(metaB.label);
  });
}

function paginateNotesBlocks(
  blocks: NotesBlock[],
  heights: Map<string, number>,
  firstPageHeaderH: number
): NotesBlock[][] {
  if (blocks.length === 0) return [[]];

  const pages: NotesBlock[][] = [];
  let current: NotesBlock[] = [];
  let used = firstPageHeaderH;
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

    // Keep section heading together with at least its first item
    if (block.kind === 'section-header' && i + 1 < blocks.length) {
      const nextH = heights.get(blocks[i + 1].key) ?? 48;
      if (current.length > 0 && used + h + nextH > budget) {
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

export function ChapterNotesModal({
  open,
  onClose,
  selectedClass,
  selectedSubject,
  chapter,
  questions,
  questionTypes,
  onNotice,
  canDownload = true,
  isAdmin = false,
  isSharedWithUsers = false,
  togglingShare = false,
  onToggleShareNotes,
}: ChapterNotesModalProps) {
  const [disabledTypes, setDisabledTypes] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState('');
  const [showUpgradePrompt, setShowUpgradePrompt] = useState(false);
  const [pages, setPages] = useState<NotesBlock[][]>([[]]);
  const [fontTick, setFontTick] = useState(0);
  const [scale, setScale] = useState(1);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [zoom, setZoom] = useState(1);

  const previewOuterRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const measureHeaderRef = useRef<HTMLDivElement>(null);
  const measureBlocksRef = useRef<Record<string, HTMLDivElement | null>>({});
  const exportWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDisabledTypes(new Set());
      setError('');
      setShowUpgradePrompt(false);
      setIsFullScreen(false);
      setZoom(1);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
        scrollContainerRef.current.scrollLeft = 0;
      }
    }
  }, [open, chapter?.id]);

  // Lock background page scroll while modal is open (important on mobile)
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Escape exits Full Screen first, then closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullScreen) {
          setIsFullScreen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isFullScreen, onClose]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = previewOuterRef.current;
    if (!el) return;
    const updateScale = () => {
      const avail = el.clientWidth;
      if (avail > 0) {
        setScale(Math.min(isFullScreen ? 1.2 : 1, avail / A4_WIDTH));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, isFullScreen]);

  const availableTypeKeys = useMemo(() => {
    const unique = Array.from(new Set(questions.map((q) => q.type)));
    return sortTypeKeys(unique, questionTypes);
  }, [questions, questionTypes]);

  const groupedSections = useMemo<NotesSectionGroup[]>(() => {
    let secNum = 0;
    return availableTypeKeys
      .filter((k) => !disabledTypes.has(k))
      .map((typeKey) => {
        const items = questions.filter((q) => q.type === typeKey);
        if (items.length === 0) return null;
        secNum += 1;
        const meta = getQuestionTypeMeta(questionTypes, typeKey);
        const allItemsUrdu = items.every(
          (q) => q.language === 'ur' || (hasUrduChars(q.questionTextUr) && !q.questionText)
        );
        return {
          typeKey,
          sectionNumber: secNum,
          label: meta.label,
          labelUr: meta.labelUr || '',
          isUrdu: isUrduType(questionTypes, typeKey) || allItemsUrdu,
          items,
        };
      })
      .filter((s): s is NotesSectionGroup => s !== null);
  }, [availableTypeKeys, disabledTypes, questions, questionTypes]);

  const notesBlocks = useMemo<NotesBlock[]>(() => {
    const list: NotesBlock[] = [];
    for (const group of groupedSections) {
      list.push({
        key: `sec-${group.typeKey}`,
        kind: 'section-header',
        group,
      });

      if (isWordsMeaningType(group.typeKey)) {
        // Pair 2 words-meaning entries per row for compact, clean A4 notes
        for (let i = 0; i < group.items.length; i += 2) {
          const pair: Array<{ q: Question; num: number }> = [
            { q: group.items[i], num: i + 1 },
          ];
          if (i + 1 < group.items.length) {
            pair.push({ q: group.items[i + 1], num: i + 2 });
          }
          list.push({
            key: `words-${group.typeKey}-${i}`,
            kind: 'words-row',
            group,
            wordPairItems: pair,
          });
        }
      } else {
        group.items.forEach((q, idx) => {
          list.push({
            key: `item-${group.typeKey}-${q.id}-${idx}`,
            kind: q.type === 'mcq' ? 'mcq-item' : 'qa-item',
            group,
            question: q,
            itemNumber: idx + 1,
          });
        });
      }
    }
    return list;
  }, [groupedSections]);

  const measureAndPaginate = useCallback(() => {
    if (!open) return;
    const headerH = (measureHeaderRef.current?.getBoundingClientRect().height || 145) + 12;
    const heights = new Map<string, number>();
    notesBlocks.forEach((b) => {
      const node = measureBlocksRef.current[b.key];
      if (node) {
        heights.set(b.key, Math.ceil(node.getBoundingClientRect().height));
      }
    });
    setPages(paginateNotesBlocks(notesBlocks, heights, headerH));
  }, [open, notesBlocks]);

  useLayoutEffect(() => {
    measureAndPaginate();
  }, [measureAndPaginate, fontTick, chapter?.id, selectedClass?.name, selectedSubject?.name]);

  if (!open || !chapter) return null;

  const canShareFiles = (() => {
    const nav = navigator as Navigator & { canShare?: (data: { files?: File[] }) => boolean };
    return typeof nav.share === 'function' && typeof nav.canShare === 'function';
  })();

  const toggleType = (key: string) => {
    setDisabledTypes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chapterDisplayLabel = `Chapter ${chapter.chapterNumber}: ${chapter.title}`;
  const pdfFilename = buildPdfFilename(
    selectedClass?.name || 'Notes',
    selectedSubject?.name || '',
    `Ch${chapter.chapterNumber}-${chapter.title}-Notes`,
    'Paper'
  ).replace(/-Paper\.pdf$/, '.pdf');

  const buildNotesPdfBlob = async (): Promise<Blob> => {
    const nodes = Array.from(
      exportWrapRef.current?.querySelectorAll<HTMLElement>('[data-a4-sheet="notes"]') || []
    );
    return captureSheetsToPdfBlob(nodes);
  };

  const handleDownloadPdf = async () => {
    if (!canDownload) {
      setShowUpgradePrompt(true);
      return;
    }
    if (notesBlocks.length === 0) return;
    setExporting(true);
    setError('');
    try {
      const blob = await buildNotesPdfBlob();
      triggerBlobDownload(blob, pdfFilename);
      onNotice?.({
        tone: 'success',
        text: `Downloaded A4 Notes PDF for "${chapterDisplayLabel}" (${pages.length} page${pages.length === 1 ? '' : 's'}).`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Notes PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleSharePdf = async () => {
    if (!canDownload) {
      setShowUpgradePrompt(true);
      return;
    }
    if (notesBlocks.length === 0) return;
    setSharing(true);
    setError('');
    try {
      const blob = await buildNotesPdfBlob();
      const file = new File([blob], pdfFilename, { type: 'application/pdf' });
      const nav = navigator as Navigator & {
        canShare?: (data: { files?: File[] }) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        await nav.share({
          title: `${NOTES_APP_TITLE} — ${chapterDisplayLabel}`,
          text: `${selectedClass?.name || ''} ${selectedSubject?.name || ''} — ${chapterDisplayLabel}\n${NOTES_AUTHOR}`,
          files: [file],
        });
      } else {
        triggerBlobDownload(blob, pdfFilename);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setError(err instanceof Error ? err.message : 'Could not share Notes PDF.');
      }
    } finally {
      setSharing(false);
    }
  };

  const renderNotesWatermark = () => (
    <div
      data-pdf-watermark="true"
      data-watermark-src="/favicon.png"
      data-watermark-text={NOTES_APP_TITLE}
      data-watermark-subtext={NOTES_AUTHOR}
      data-watermark-has-logo="1"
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
        gap: '20px',
        zIndex: 0,
      }}
      aria-hidden="true"
    >
      <img
        src="/favicon.png"
        alt=""
        style={{
          width: '300px',
          height: '300px',
          objectFit: 'contain',
          opacity: 0.10,
          flexShrink: 0,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          transform: 'rotate(-18deg)',
          transformOrigin: 'center center',
        }}
      >
        <span
          className="font-display font-bold uppercase text-black whitespace-nowrap"
          style={{
            fontSize: '38px',
            letterSpacing: '0.16em',
            opacity: 0.12,
          }}
        >
          {NOTES_APP_TITLE}
        </span>
        <span
          className="font-display font-bold whitespace-nowrap"
          style={{
            fontSize: '20px',
            letterSpacing: '0.08em',
            color: '#14532d',
            opacity: 0.16,
          }}
        >
          {NOTES_AUTHOR}
        </span>
      </div>
    </div>
  );

  const renderNotesHeader = () => (
    <div className="mb-3 pb-2.5 border-b-2 border-[#14532D]">
      {/* Top School-Style App Logo + ParchaPro Notes Branding */}
      <div className="flex items-center justify-center gap-3.5 pb-2">
        <img
          src="/favicon.png"
          alt="ParchaPro Notes"
          className="w-[56px] h-[56px] object-contain rounded-md border border-slate-200 bg-white p-1 shrink-0"
        />
        <div className="text-center">
          <h2 className="font-display text-[26px] font-bold tracking-tight text-black leading-[1.1]">
            Parcha<span className="text-[#14532D]">Pro</span> Notes
          </h2>
          <p className="text-[11px] font-semibold text-neutral-700 tracking-wide mt-0.5">
            Complete Chapter Study Notes · {NOTES_AUTHOR}
          </p>
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="border border-black rounded-sm overflow-hidden">
        <div className="grid grid-cols-12 text-[11px] divide-x divide-black bg-neutral-50/70">
          <div className="col-span-3 px-2.5 py-1.5">
            <span className="block text-[8.5px] font-bold uppercase tracking-wider text-neutral-600 leading-none mb-0.5">
              Class
            </span>
            <span className="font-bold text-black">{selectedClass?.name || '—'}</span>
          </div>
          <div className="col-span-4 px-2.5 py-1.5">
            <span className="block text-[8.5px] font-bold uppercase tracking-wider text-neutral-600 leading-none mb-0.5">
              Subject
            </span>
            <span className="font-bold text-black">{selectedSubject?.name || '—'}</span>
          </div>
          <div className="col-span-5 px-2.5 py-1.5">
            <span className="block text-[8.5px] font-bold uppercase tracking-wider text-neutral-600 leading-none mb-0.5">
              Prepared By
            </span>
            <span className="font-bold text-[#14532D]">{NOTES_AUTHOR.replace(/^Written by\s+/i, '')}</span>
          </div>
        </div>
        <div className="border-t border-black px-2.5 py-1.5 flex items-baseline justify-between gap-3">
          <span className="text-[12px] font-bold text-black">
            Chapter {chapter.chapterNumber}: {chapter.title}
          </span>
          {chapter.titleUr && chapter.titleUr !== chapter.title && (
            <span dir="rtl" className="font-urdu text-[15px] font-bold text-black leading-[1.8]">
              {chapter.titleUr}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  const renderNotesBlock = (block: NotesBlock) => {
    if (block.kind === 'section-header') {
      const { group } = block;
      const headingUr = group.labelUr && group.labelUr !== group.label ? group.labelUr : '';
      return (
        <div className="pt-3 pb-1.5">
          <div
            className={`border-b-[1.5px] border-[#14532D] pb-1 flex items-baseline justify-between gap-3 ${
              group.isUrdu ? 'flex-row-reverse' : ''
            }`}
          >
            <h3
              className={`font-bold text-[#14532D] ${
                group.isUrdu
                  ? 'font-urdu text-[16px] leading-[2.0]'
                  : 'text-[13.5px] uppercase tracking-wide'
              }`}
            >
              {group.isUrdu && headingUr ? (
                <>
                  حصہ {group.sectionNumber}: {headingUr}
                </>
              ) : (
                <>
                  {group.sectionNumber}. {group.label}
                  {headingUr && (
                    <span dir="rtl" className="font-urdu font-semibold ml-2 text-[14px]">
                      ({headingUr})
                    </span>
                  )}
                </>
              )}
            </h3>
            <span className="text-[10.5px] font-bold text-neutral-700 tabular-nums whitespace-nowrap">
              {group.items.length} {group.items.length === 1 ? 'Item' : 'Items'}
            </span>
          </div>
        </div>
      );
    }

    if (block.kind === 'words-row') {
      const pair = block.wordPairItems || [];
      const isUrSec = block.group.isUrdu;
      return (
        <div
          dir={isUrSec ? 'rtl' : 'ltr'}
          className="grid grid-cols-2 gap-x-3 py-1 print-break-inside-avoid"
        >
          {pair.map(({ q, num }) => {
            const isUr =
              q.language === 'ur' || (hasUrduChars(q.questionTextUr) && !q.questionText) || isUrSec;
            const word = isUr
              ? q.questionTextUr || q.questionText
              : q.questionText || q.questionTextUr;
            const meaning = (q.answerText || '').trim();
            return (
              <div
                key={`${q.id}-${num}`}
                className={`border border-neutral-300 rounded-sm px-2.5 py-1 flex items-baseline justify-between gap-2 ${
                  isUr ? 'font-urdu text-[13.5px] leading-[1.95]' : 'text-[11.5px] leading-[1.5]'
                }`}
              >
                <span className="font-bold text-black">
                  <span className="text-neutral-500 tabular-nums mr-1 ml-1">{num}.</span>
                  {word}
                </span>
                <span className="text-[#14532D] font-semibold">
                  {meaning || '—'}
                </span>
              </div>
            );
          })}
        </div>
      );
    }

    const q = block.question!;
    const num = block.itemNumber ?? 1;
    const isUr = q.language === 'ur' || block.group.isUrdu;
    const showEn = q.language !== 'ur' && Boolean(q.questionText?.trim());
    const showUr =
      (q.language === 'ur' || q.language === 'bilingual') &&
      Boolean(q.questionTextUr?.trim() || (q.language === 'ur' && q.questionText?.trim()));

    if (block.kind === 'mcq-item') {
      const correctIdx = typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : -1;
      const letters = isUr ? OPTION_LETTERS_UR : OPTION_LETTERS;
      return (
        <div className="py-1.5 border-b border-dotted border-neutral-300 last:border-b-0 print-break-inside-avoid">
          <div className={`flex items-start gap-2 ${isUr ? 'flex-row-reverse text-right' : ''}`}>
            <span className="text-[11.5px] font-bold text-black tabular-nums shrink-0 w-6">
              {isUr ? `(${num})` : `${num}.`}
            </span>
            <div className="flex-1 min-w-0 space-y-1">
              {showEn && (
                <p className="text-[12px] font-semibold text-black leading-[1.45]">
                  {q.questionText}
                </p>
              )}
              {showUr && (
                <p
                  dir="rtl"
                  className="font-urdu text-[14.5px] font-semibold text-black leading-[2.1] text-right"
                >
                  {q.questionTextUr || q.questionText}
                </p>
              )}
              {q.options && q.options.length > 0 && (
                <div
                  dir={isUr ? 'rtl' : 'ltr'}
                  className="grid grid-cols-2 gap-x-3 gap-y-1 pt-0.5"
                >
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = optIdx === correctIdx;
                    return (
                      <div
                        key={optIdx}
                        className={`flex items-center gap-1.5 px-2 py-0.5 rounded-sm border text-[11px] ${
                          isCorrect
                            ? 'border-[#14532D] bg-[#ECFDF5] text-[#14532D] font-bold'
                            : 'border-transparent text-neutral-800'
                        } ${isUr || hasUrduChars(opt) ? 'font-urdu text-[12.5px] leading-[1.85]' : 'leading-[1.4]'}`}
                      >
                        <span className="font-bold shrink-0">({letters[optIdx]})</span>
                        <span className="min-w-0 flex-1 break-words">{opt}</span>
                        {isCorrect && (
                          <span
                            className="inline-flex items-center justify-center w-[15px] h-[15px] rounded-full bg-[#14532D] text-white shrink-0"
                            style={{ fontSize: '9px', lineHeight: '1' }}
                          >
                            ✓
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    // Short, Long, Grammar, Ayats, Tashreeh, Khulasa, Custom Q&A
    const answerText = (q.answerText || '').trim();
    const ansIsUrdu = isUr || hasUrduChars(answerText);
    return (
      <div className="py-1.5 border-b border-dotted border-neutral-300 last:border-b-0 print-break-inside-avoid">
        <div className={`flex items-start gap-2 ${isUr ? 'flex-row-reverse text-right' : ''}`}>
          <span className="text-[11.5px] font-bold text-black tabular-nums shrink-0 w-6">
            {isUr ? `(${num})` : `Q${num}.`}
          </span>
          <div className="flex-1 min-w-0 space-y-1">
            {showEn && (
              <p className="text-[12px] font-bold text-black leading-[1.45]">
                {q.questionText}
              </p>
            )}
            {showUr && (
              <p
                dir="rtl"
                className="font-urdu text-[14.5px] font-bold text-black leading-[2.1] text-right"
              >
                {q.questionTextUr || q.questionText}
              </p>
            )}
            {answerText ? (
              <div
                dir={ansIsUrdu ? 'rtl' : 'ltr'}
                className={`text-neutral-900 bg-neutral-50/80 px-2.5 py-1 ${
                  ansIsUrdu
                    ? 'border-r-2 border-[#14532D] font-urdu text-[13.5px] leading-[2.1] text-right'
                    : 'border-l-2 border-[#14532D] text-[11.5px] leading-[1.55]'
                }`}
              >
                <FormattedAnswer
                  text={answerText}
                  isUrdu={ansIsUrdu}
                  prefixLabel={ansIsUrdu ? 'جواب: ' : 'Ans: '}
                />
              </div>
            ) : (
              <p
                dir={isUr ? 'rtl' : 'ltr'}
                className={`text-[10.5px] italic text-neutral-500 ${isUr ? 'text-right' : ''}`}
              >
                {isUr ? '(جواب ابھی درج نہیں کیا گیا)' : '(No answer added for this question yet.)'}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderNotesFooter = (pageIdx: number, totalCount: number) => (
    <div className="relative z-10 pt-2 border-t border-neutral-300 grid grid-cols-3 items-center text-[9.5px] leading-tight text-neutral-800 shrink-0 min-h-[26px]">
      <span className="font-bold text-[#14532D] text-left truncate">
        {NOTES_AUTHOR}
      </span>
      <span className="inline-flex items-center justify-center gap-1 font-semibold tracking-tight whitespace-nowrap text-neutral-800">
        <img
          src="/favicon.png"
          alt=""
          className="w-3.5 h-3.5 rounded-[2px] object-contain shrink-0"
        />
        <span>
          Parcha<span className="text-[#14532D]">Pro</span> Notes
        </span>
      </span>
      <span className="font-semibold tabular-nums whitespace-nowrap text-right">
        Page {pageIdx + 1} of {totalCount}
      </span>
    </div>
  );

  const renderSheetNode = (
    blocks: NotesBlock[],
    pageIdx: number,
    totalCount: number,
    isExport: boolean
  ) => (
    <div
      key={`${isExport ? 'exp' : 'vis'}-notes-${pageIdx}`}
      data-a4-sheet={isExport ? 'notes' : undefined}
      className="a4-page-box font-paper-en text-black bg-white"
    >
      {renderNotesWatermark()}

      <div className="relative z-10 flex-1 min-h-0 flex flex-col">
        {pageIdx === 0 ? (
          renderNotesHeader()
        ) : (
          <div className="flex items-center justify-between text-[10.5px] font-semibold text-neutral-700 border-b border-[#14532D] pb-1.5 mb-2.5 min-h-[26px]">
            <span className="truncate flex items-center gap-1.5">
              <img
                src="/favicon.png"
                alt=""
                className="w-4 h-4 rounded-[2px] object-contain shrink-0"
              />
              <span className="truncate">
                <strong className="text-black">ParchaPro Notes</strong> — Chapter {chapter.chapterNumber}: {chapter.title}
              </span>
            </span>
            <span className="whitespace-nowrap ml-3">
              {selectedClass?.name} · {selectedSubject?.name}
            </span>
          </div>
        )}

        {notesBlocks.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded mt-6">
            Select at least one section above to include in the Notes PDF.
          </div>
        ) : (
          <div>
            {blocks.map((b) => (
              <div key={b.key}>{renderNotesBlock(b)}</div>
            ))}
          </div>
        )}
      </div>

      {renderNotesFooter(pageIdx, totalCount)}
    </div>
  );

  const totalUnscaledHeight =
    pages.length * A4_HEIGHT + Math.max(0, pages.length - 1) * PAGE_GAP;
  const effectiveScale = scale * zoom;
  const scaledWidth = Math.round(A4_WIDTH * effectiveScale);
  const scaledHeight = Math.round(totalUnscaledHeight * effectiveScale);

  return (
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 ${
        isFullScreen ? 'p-0' : 'p-0 sm:p-3 lg:p-4'
      }`}
    >
      <div
        className={`flex flex-col bg-slate-200/95 shadow-2xl overflow-hidden transition-all ${
          isFullScreen
            ? 'w-screen h-[100dvh] max-w-none max-h-none rounded-none border-0'
            : 'w-full h-[100dvh] sm:h-[94dvh] sm:max-w-5xl sm:rounded-xl sm:border sm:border-slate-300'
        }`}
      >
        {/* Top Toolbar — Compact on mobile, razor-thin in Full Screen mode */}
        <div
          className={`bg-white border-b border-slate-200 shrink-0 ${
            isFullScreen ? 'px-2.5 sm:px-4 py-1.5' : 'px-3 sm:px-5 py-2 sm:py-2.5'
          }`}
        >
          {/* Row 1: Brand + Title + Full Screen + Close (ALWAYS single row, never pushes Close down) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <img
                src="/favicon.png"
                alt="ParchaPro Notes"
                className={`${
                  isFullScreen ? 'w-6 h-6' : 'w-6 h-6 sm:w-7 sm:h-7'
                } rounded object-contain border border-slate-200 p-0.5 shrink-0`}
              />
              <div className="min-w-0">
                <h2
                  className={`${
                    isFullScreen ? 'text-xs sm:text-sm' : 'text-[13px] sm:text-sm'
                  } font-bold text-slate-900 truncate flex items-center gap-1.5 leading-tight`}
                >
                  <FileText className="w-3.5 h-3.5 text-[#14532D] shrink-0 hidden sm:inline" />
                  <span className="truncate">
                    {isFullScreen
                      ? `Ch ${chapter.chapterNumber}: ${chapter.title}`
                      : `ParchaPro Notes — Ch ${chapter.chapterNumber}: ${chapter.title}`}
                  </span>
                </h2>
                {!isFullScreen && (
                  <p className="text-[10.5px] sm:text-[11px] text-slate-500 truncate tabular-nums leading-tight mt-0.5">
                    {selectedClass?.name} / {selectedSubject?.name} · {pages.length} page
                    {pages.length === 1 ? '' : 's'} · {NOTES_AUTHOR}
                  </p>
                )}
              </div>
            </div>

            {/* Right Controls on Row 1: Zoom (in Full Screen) + Full Screen Toggle + Close */}
            <div className="flex items-center gap-1 shrink-0">
              {isFullScreen && (
                <>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    aria-label="Zoom out"
                    title="Zoom out"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="px-1.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 rounded tabular-nums min-w-[38px]"
                    title="Reset zoom to fit screen"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    aria-label="Zoom in"
                    title="Zoom in"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <span className="w-px h-4 bg-slate-200 mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    disabled={canDownload ? exporting || sharing || notesBlocks.length === 0 : false}
                    onClick={() => void handleDownloadPdf()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md disabled:opacity-50 whitespace-nowrap ${
                      canDownload
                        ? 'text-white bg-[#14532D] hover:bg-[#166534]'
                        : 'text-amber-900 bg-amber-100 border border-amber-300'
                    }`}
                    title={canDownload ? 'Download Notes PDF' : 'Paid plan required for PDF download'}
                  >
                    {canDownload ? (
                      exporting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {!canDownload ? 'Pro PDF' : exporting ? 'PDF...' : 'Download'}
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsFullScreen((v) => !v);
                  setZoom(1);
                }}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
                  isFullScreen
                    ? 'text-slate-800 bg-slate-100 border-slate-300 hover:bg-slate-200'
                    : 'text-[#14532D] bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                }`}
                title={isFullScreen ? 'Exit Full Screen' : 'Open Notes Full Screen'}
              >
                {isFullScreen ? (
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className={isFullScreen ? 'inline' : 'hidden sm:inline'}>
                  {isFullScreen ? 'Exit' : 'Full Screen'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 shrink-0"
                aria-label="Close Notes preview"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Row 2 (hidden in Full Screen): Actions + Zoom on single scrollable line */}
          {!isFullScreen && (
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1.5 shrink-0">
                {isAdmin && onToggleShareNotes && (
                  <button
                    type="button"
                    disabled={togglingShare || questions.length === 0}
                    onClick={() => void onToggleShareNotes()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md border transition-colors disabled:opacity-50 whitespace-nowrap ${
                      isSharedWithUsers
                        ? 'text-[#14532D] bg-emerald-50 border-emerald-300 hover:bg-emerald-100'
                        : 'text-slate-800 bg-white border-slate-300 hover:bg-slate-50'
                    }`}
                    title={
                      isSharedWithUsers
                        ? 'Currently visible to all users in Notes menu. Click to unshare.'
                        : 'Publish these notes to the user Notes menu'
                    }
                  >
                    {togglingShare ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isSharedWithUsers ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Globe className="w-3.5 h-3.5" />
                    )}
                    <span>{isSharedWithUsers ? 'Shared' : 'Share Notes'}</span>
                  </button>
                )}

                {canDownload && canShareFiles && (
                  <button
                    type="button"
                    disabled={sharing || exporting || notesBlocks.length === 0}
                    onClick={() => void handleSharePdf()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                    title="Share PDF"
                  >
                    {sharing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    <span>Share PDF</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={canDownload ? exporting || sharing || notesBlocks.length === 0 : false}
                  onClick={() => void handleDownloadPdf()}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md disabled:opacity-50 whitespace-nowrap transition-colors ${
                    canDownload
                      ? 'text-white bg-[#14532D] hover:bg-[#166534]'
                      : 'text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200'
                  }`}
                >
                  {canDownload ? (
                    exporting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {!canDownload
                      ? 'Download (Pro)'
                      : exporting
                      ? 'Creating PDF...'
                      : 'Download PDF'}
                  </span>
                </button>
              </div>

              {/* Compact Zoom Controls */}
              <div className="flex items-center gap-0.5 bg-slate-100 border border-slate-200 rounded-md px-1 py-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                  className="p-1 text-slate-600 hover:text-slate-900 rounded"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-1 text-[10.5px] font-semibold text-slate-700 tabular-nums min-w-[34px]"
                  title="Fit to screen width"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
                  className="p-1 text-slate-600 hover:text-slate-900 rounded"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section Include Toggles — Single horizontal scrollable strip (never wraps into tall rows!) */}
        {!isFullScreen && availableTypeKeys.length > 0 && (
          <div className="px-3 sm:px-5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 shrink-0 text-xs overflow-x-auto flex-nowrap">
            <span className="font-semibold text-slate-600 text-[11px] whitespace-nowrap shrink-0 mr-0.5">
              Sections:
            </span>
            {availableTypeKeys.map((key) => {
              const meta = getQuestionTypeMeta(questionTypes, key);
              const count = questions.filter((q) => q.type === key).length;
              const enabled = !disabledTypes.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleType(key)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    enabled
                      ? 'bg-[#14532D] text-white border-[#14532D]'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  {enabled && <Check className="w-3 h-3" />}
                  <span>
                    {meta.short || meta.label} ({count})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!canDownload && showUpgradePrompt && (
          <div className="mx-3 sm:mx-5 mt-2 px-3.5 py-2.5 bg-amber-50 border border-amber-300 rounded-md flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-start gap-2 text-xs text-amber-950">
              <Crown className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">PDF Download is for Paid Plan Users</p>
                <p className="text-amber-900/90 mt-0.5">
                  You can read all shared ParchaPro Notes here for free. Upgrade to{' '}
                  <strong>Basic (Rs 300/month)</strong> or{' '}
                  <strong>Premium (Rs 1,500/month)</strong> to download &amp; share A4 PDF notes.
                </p>
              </div>
            </div>
            <Link
              to="/plans"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Upgrade Plan</span>
            </Link>
          </div>
        )}

        {error && (
          <div className="mx-3 sm:mx-5 mt-2 px-3.5 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md shrink-0">
            {error}
          </div>
        )}

        {/* Hidden Measurement Layer */}
        <div className="a4-page-measure font-paper-en text-black" aria-hidden="true">
          <div ref={measureHeaderRef}>{renderNotesHeader()}</div>
          {notesBlocks.map((b) => (
            <div
              key={`mn-${b.key}`}
              ref={(el) => {
                measureBlocksRef.current[b.key] = el;
              }}
            >
              {renderNotesBlock(b)}
            </div>
          ))}
        </div>

        {/* Off-screen unscaled export sheets */}
        <div className="a4-export-host" aria-hidden="true">
          <div ref={exportWrapRef}>
            {pages.map((pg, idx) => renderSheetNode(pg, idx, pages.length, true))}
          </div>
        </div>

        {/* Scrollable Scaled A4 Preview */}
        <div
          ref={scrollContainerRef}
          className={`flex-1 min-h-0 overflow-auto ${
            isFullScreen ? 'p-1.5 sm:p-4 bg-slate-800/90' : 'p-2 sm:p-5 bg-slate-200/80'
          }`}
        >
          <div
            ref={previewOuterRef}
            className={`w-full mx-auto ${isFullScreen ? 'max-w-[960px]' : 'max-w-[794px]'}`}
          >
            <div
              className={zoom > 1 ? 'overflow-hidden shadow-lg' : 'mx-auto overflow-hidden shadow-md'}
              style={{
                width: scaledWidth,
                height: scaledHeight,
              }}
            >
              <div
                className="flex flex-col"
                style={{
                  width: A4_WIDTH,
                  gap: PAGE_GAP,
                  transform: effectiveScale !== 1 ? `scale(${effectiveScale})` : 'none',
                  transformOrigin: 'top left',
                }}
              >
                {pages.map((pg, idx) => renderSheetNode(pg, idx, pages.length, false))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
