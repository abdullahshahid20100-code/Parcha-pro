import type { LanguageMode } from '../types/index.ts';

interface BilingualTextProps {
  text?: string;
  textUr?: string;
  language: LanguageMode;
  className?: string;
  urduClassName?: string;
}

export function BilingualText({
  text,
  textUr,
  language,
  className = '',
  urduClassName = '',
}: BilingualTextProps) {
  const hasEn = Boolean(text && text.trim());
  const hasUr = Boolean(textUr && textUr.trim());

  if (language === 'ur') {
    const content = hasUr ? textUr : text;
    return (
      <div dir="rtl" className={`font-urdu text-right leading-[2.3] ${urduClassName}`}>
        {content}
      </div>
    );
  }

  if (language === 'bilingual' && hasEn && hasUr) {
    return (
      <div className="space-y-1">
        <div className={className}>{text}</div>
        <div dir="rtl" className={`font-urdu text-right leading-[2.3] ${urduClassName}`}>
          {textUr}
        </div>
      </div>
    );
  }

  if (hasEn) {
    return <div className={className}>{text}</div>;
  }

  if (hasUr) {
    return (
      <div dir="rtl" className={`font-urdu text-right leading-[2.3] ${urduClassName}`}>
        {textUr}
      </div>
    );
  }

  return null;
}
