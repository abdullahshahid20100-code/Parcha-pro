import React from 'react';

interface FormattedAnswerProps {
  text: string;
  isUrdu: boolean;
  prefixLabel?: string;
}

const KNOWN_HEADINGS = new Set([
  // English academic headings (lowercased)
  'introduction',
  'definition',
  'meaning',
  'overview',
  'background',
  'explanation',
  'description',
  'importance',
  'significance',
  'role',
  'advantages',
  'disadvantages',
  'merits',
  'demerits',
  'benefits',
  'limitations',
  'uses',
  'applications',
  'functions',
  'function',
  'features',
  'characteristics',
  'properties',
  'physical properties',
  'chemical properties',
  'types',
  'kinds',
  'classification',
  'branches',
  'parts',
  'components',
  'structure',
  'mechanism',
  'process',
  'procedure',
  'method',
  'steps',
  'stages',
  'phases',
  'causes',
  'effects',
  'symptoms',
  'prevention',
  'treatment',
  'control',
  'solution',
  'solving',
  'formula',
  'equation',
  'law',
  'principle',
  'theory',
  'hypothesis',
  'observation',
  'observations',
  'experiment',
  'deduction',
  'result',
  'results',
  'conclusion',
  'summary',
  'moral',
  'theme',
  'central idea',
  'example',
  'examples',
  'note',
  'important note',
  'key points',
  'main points',
  'difference',
  'differences',
  'comparison',
  'proof',
  'derivation',
  'given',
  'required',
  'to find',
  'to prove',
  'diagram',
  // Urdu academic headings
  'تعارف',
  'تعریف',
  'مفہوم',
  'پس منظر',
  'وضاحت',
  'تشریح',
  'اہمیت',
  'افادیت',
  'کردار',
  'فوائد',
  'نقصانات',
  'خوبیاں',
  'خامیاں',
  'استعمالات',
  'استعمال',
  'افعال',
  'خصوصیات',
  'خواص',
  'طبیعی خواص',
  'کیمیائی خواص',
  'اقسام',
  'درجہ بندی',
  'شاخیں',
  'حصے',
  'اجزاء',
  'ساخت',
  'طریقہ کار',
  'مراحل',
  'وجوہات',
  'اسباب',
  'اثرات',
  'نتائج',
  'نتیجہ',
  'علامات',
  'علاج',
  'روک تھام',
  'احتیاط',
  'حل',
  'فارمولا',
  'مساوات',
  'قانون',
  'اصول',
  'نظریہ',
  'مفروضہ',
  'مشاہدہ',
  'مشاہدات',
  'تجربہ',
  'خلاصہ',
  'مرکزی خیال',
  'سبق',
  'حاصل کلام',
  'مثال',
  'مثالیں',
  'نوٹ',
  'اہم نکات',
  'فرق',
  'موازنہ',
  'ثبوت',
  'سیاق و سباق',
  'مقصد',
  'مقاصد',
  'موضوع',
  'حوالہ متن',
  'ترجمہ',
  'لفظی ترجمہ',
  'بامحاورہ ترجمہ',
]);

function hasUrdu(str: string): boolean {
  return /[\u0600-\u06FF]/.test(str);
}

/**
 * Renders **bold** or __bold__ inline markdown markers cleanly without raw asterisks.
 */
function renderInlineEmphasis(text: string, keyPrefix: string): React.ReactNode {
  if (!text.includes('**') && !text.includes('__')) {
    return text;
  }
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
  return parts.map((part, idx) => {
    if (
      (part.startsWith('**') && part.endsWith('**') && part.length > 4) ||
      (part.startsWith('__') && part.endsWith('__') && part.length > 4)
    ) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-bold text-black">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

/**
 * Checks whether a line starts with a heading/label prefix followed by ':' or '：'.
 * Returns { label, rest } or null if it looks like a normal sentence, URL, or time/ratio.
 */
function splitLabelColon(text: string): { label: string; rest: string } | null {
  const match = text.match(/^([^:：\n]{2,65}?)[:：]\s*(.*)$/);
  if (!match) return null;

  const rawLabel = match[1].trim();
  const rest = match[2] ?? '';

  // Skip URLs (http:, https:, mailto:)
  if (/^(https?|ftp|mailto)$/i.test(rawLabel)) return null;
  // Skip pure numbers/ratios/times like "10:30" or "2:1"
  if (/^\d+$/.test(rawLabel)) return null;
  // Clean accidental markdown bold wrappers around the label
  const cleanLabel = rawLabel.replace(/^\*\*|\*\*$/g, '').replace(/^__|__$/g, '').trim();
  if (!cleanLabel) return null;

  // Reject if label has internal sentence-ending punctuation (ignoring leading list numbers like "1.")
  const labelWithoutLeadingNum = cleanLabel.replace(/^(\d+|[a-zA-Z]|[ivxIVX]+|[۰-۹]+)[.)۔]\s*/, '');
  if (/[!?۔]/.test(labelWithoutLeadingNum) || /\.\s/.test(labelWithoutLeadingNum)) return null;

  // Reject if too many words to be a heading/label
  const wordCount = cleanLabel.split(/\s+/).filter(Boolean).length;
  if (wordCount > 9) return null;

  // Must contain at least one letter (English or Urdu/Arabic)
  if (!/[a-zA-Z\u0600-\u06FF]/.test(cleanLabel)) return null;

  return { label: cleanLabel, rest };
}

/**
 * Detects standalone English ALL-CAPS heading lines like "TYPES OF CELLS".
 */
function isAllCapsHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 70) return false;
  if (/[.!?]$/.test(trimmed)) return false;
  if (hasUrdu(trimmed)) return false;
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 3) return false;
  return letters === letters.toUpperCase() && trimmed.split(/\s+/).length <= 9;
}

/**
 * Detects known standalone English/Urdu academic headings even without a trailing colon.
 */
function isKnownStandaloneHeading(line: string): boolean {
  const cleaned = line
    .trim()
    .replace(/^(\d+|[a-zA-Z]|[ivxIVX]+|[۰-۹]+)[.)۔]\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^__|__$/g, '')
    .replace(/[:：]+$/, '')
    .trim()
    .toLowerCase();
  if (!cleaned) return false;
  return KNOWN_HEADINGS.has(cleaned);
}

/**
 * Splits a bullet or numbered list marker from the rest of the line.
 */
function parseListLine(line: string): { marker: string; content: string; isBullet: boolean } | null {
  const bulletMatch = line.match(/^([•▪▸\-*–—])\s+(.+)$/);
  if (bulletMatch) {
    return { marker: '•', content: bulletMatch[2].trim(), isBullet: true };
  }
  const numMatch = line.match(/^((?:\d+|[۰-۹]+|[a-zA-Z]|[ivxIVX]{1,4})[.)۔]|\([a-zA-Z0-9]+\))\s+(.+)$/);
  if (numMatch) {
    return { marker: numMatch[1], content: numMatch[2].trim(), isBullet: false };
  }
  return null;
}

/**
 * Smart academic answer renderer that automatically formats existing and new answers:
 * - Markdown headings (#, ##, ###) and **bold** text
 * - Heading lines ending with ":" (English & Urdu)
 * - Known standalone academic headings (Definition, Importance, تعریف, اہمیت, etc.)
 * - ALL-CAPS headings
 * - Inline "Label: explanation" bolding inside paragraphs and list items
 * - Clean bullet & numbered list spacing
 */
export function FormattedAnswer({ text, isUrdu, prefixLabel }: FormattedAnswerProps) {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');

  // Trim leading/trailing blank lines and collapse consecutive blank lines
  const lines: string[] = [];
  for (const raw of rawLines) {
    const t = raw.trim();
    if (!t) {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
    } else {
      lines.push(t);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  if (lines.length === 0) return null;

  // Decide if prefix ("Ans:" / "جواب:") should sit on its own top line (when line 0 is a heading)
  const firstLine = lines[0];
  const firstIsMarkdownHeading = /^#{1,4}\s+/.test(firstLine);
  const firstColon = splitLabelColon(firstLine);
  const firstIsHeadingOnly =
    firstIsMarkdownHeading ||
    (firstColon !== null && !firstColon.rest.trim()) ||
    isAllCapsHeading(firstLine) ||
    isKnownStandaloneHeading(firstLine);

  const prefixNode = prefixLabel ? (
    <span className="font-bold text-[#14532D]">{prefixLabel}</span>
  ) : null;

  const isMultiLine = lines.filter(Boolean).length > 1;

  return (
    <div className="space-y-0.5">
      {firstIsHeadingOnly && isMultiLine && prefixNode && (
        <div className="leading-tight">{prefixNode}</div>
      )}

      {lines.map((line, idx) => {
        if (!line) {
          return <div key={`gap-${idx}`} className="h-1" aria-hidden="true" />;
        }

        const attachPrefixHere = idx === 0 && (!firstIsHeadingOnly || !isMultiLine) && prefixNode;

        // 1. Markdown heading (# Heading)
        const mdHeadingMatch = line.match(/^#{1,4}\s+(.+)$/);
        if (mdHeadingMatch) {
          const clean = mdHeadingMatch[1].replace(/[:：]+$/, '').trim();
          return (
            <p
              key={`h-${idx}`}
              className={`font-bold text-[#14532D] ${idx > 0 ? 'pt-1' : ''} ${
                isUrdu ? 'text-[14px] leading-[1.95]' : 'text-[12px] leading-[1.4]'
              }`}
            >
              {attachPrefixHere}
              {renderInlineEmphasis(clean, `mh-${idx}`)}:
            </p>
          );
        }

        // 2. Check list item first (bullet or numbered)
        const listItem = parseListLine(line);
        if (listItem) {
          const colonParts = splitLabelColon(listItem.content);
          const headingOnly =
            (colonParts !== null && !colonParts.rest.trim()) ||
            isKnownStandaloneHeading(listItem.content);

          return (
            <div
              key={`li-${idx}`}
              className={`flex items-start gap-1.5 ${
                isUrdu ? 'pr-1.5 text-right' : 'pl-1.5 text-left'
              }`}
            >
              {attachPrefixHere && <span className="shrink-0">{attachPrefixHere}</span>}
              <span
                className={`font-bold shrink-0 ${
                  listItem.isBullet ? 'text-[#14532D]' : 'text-black tabular-nums'
                }`}
              >
                {listItem.marker}
              </span>
              <div className="flex-1 min-w-0">
                {colonParts ? (
                  <>
                    <strong className="font-bold text-black">
                      {renderInlineEmphasis(colonParts.label, `lil-${idx}`)}:
                    </strong>
                    {colonParts.rest.trim() && (
                      <> {renderInlineEmphasis(colonParts.rest, `lir-${idx}`)}</>
                    )}
                  </>
                ) : headingOnly ? (
                  <strong className="font-bold text-[#14532D]">
                    {renderInlineEmphasis(listItem.content, `lih-${idx}`)}
                  </strong>
                ) : (
                  renderInlineEmphasis(listItem.content, `li-${idx}`)
                )}
              </div>
            </div>
          );
        }

        // 3. Standalone known heading or ALL-CAPS heading
        if (isAllCapsHeading(line) || isKnownStandaloneHeading(line)) {
          const clean = line.replace(/^\*\*|\*\*$/g, '').replace(/^__|__$/g, '').trim();
          return (
            <p
              key={`kh-${idx}`}
              className={`font-bold text-[#14532D] ${idx > 0 ? 'pt-1' : ''}`}
            >
              {attachPrefixHere}
              {clean}
            </p>
          );
        }

        // 4. Label / Heading followed by colon ":" (either heading-only OR "Label: text")
        const colonParts = splitLabelColon(line);
        if (colonParts) {
          const isHeadingOnly = !colonParts.rest.trim();
          return (
            <p
              key={`c-${idx}`}
              className={isHeadingOnly && idx > 0 ? 'pt-1' : undefined}
            >
              {attachPrefixHere}
              <strong
                className={`font-bold ${
                  isHeadingOnly ? 'text-[#14532D] underline decoration-[#14532D]/30 underline-offset-2' : 'text-black'
                }`}
              >
                {renderInlineEmphasis(colonParts.label, `cl-${idx}`)}:
              </strong>
              {!isHeadingOnly && (
                <> {renderInlineEmphasis(colonParts.rest, `cr-${idx}`)}</>
              )}
            </p>
          );
        }

        // 5. Normal line (still renders any explicit **bold** markers)
        return (
          <p key={`p-${idx}`}>
            {attachPrefixHere}
            {renderInlineEmphasis(line, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
