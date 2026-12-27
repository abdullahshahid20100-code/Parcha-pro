import type { ModerationSeverity } from '../types/index.ts';

export interface ModerationResult {
  flagged: boolean;
  severity: ModerationSeverity;
  matchedTerms: string[];
}

interface RuleEntry {
  label: string;
  severity: ModerationSeverity;
  patterns: RegExp[];
}

// Severity ordering helper
const SEVERITY_RANK: Record<ModerationSeverity, number> = {
  mild: 1,
  moderate: 2,
  severe: 3,
};

function maxSeverity(a: ModerationSeverity, b: ModerationSeverity): ModerationSeverity {
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

/**
 * Normalize Latin/Roman Urdu text so obfuscated spellings like "k*u*t*t*a",
 * "kuuuuttaaa", "f@ck", "sh1t", "b.c." are still detected accurately without
 * breaking ordinary words.
 */
function normalizeLatinText(raw: string): { spaced: string; collapsed: string } {
  const lowered = raw.toLowerCase();
  // Map common leetspeak substitutions inside words
  const deLeeted = lowered
    .replace(/@/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i');

  // Remove punctuation inserted inside single words like "k.u.t.a" or "k*ta"
  // Keep whitespace separating normal words
  const spaced = deLeeted
    .replace(/[\u0600-\u06FF]/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Also create a version where repeated chars (3+ -> 1, and double-t normalized inside checks)
  const collapsed = spaced.replace(/(.)\1{1,}/g, '$1');

  return { spaced, collapsed };
}

/**
 * Build a regex for Roman Urdu / English obfuscated token where single-char
 * separators like dots, dashes, stars, or spaces may appear (e.g. "k*u*t*a", "f u c k").
 */
function compactObfuscated(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/0/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/[^a-z]/g, '');
}

function normalizeUrduText(raw: string): string {
  return raw
    // Remove common Urdu diacritics / tatweel
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LATIN_RULES: RuleEntry[] = [
  // Mild / moderate Roman Urdu & English insults (including "kuta" explicitly requested)
  {
    label: 'kuta',
    severity: 'mild',
    patterns: [
      /\bk+u+t+a+(?:y|e|s|n|o)?\b/,
      /\bk+u+t+i+(?:y?a+)?\b/,
      /\bk+u+t+e+\b/,
      /\bk+o+t+a+\b/,
    ],
  },
  {
    label: 'khota',
    severity: 'mild',
    patterns: [/\bk+h+o+t+(?:a|ay|e|i)\b/],
  },
  {
    label: 'suar',
    severity: 'moderate',
    patterns: [/\bs+u+w*a+r+\b/],
  },
  {
    label: 'gadha',
    severity: 'mild',
    patterns: [/\bg+a+d+h+(?:a|ay|e|i)\b/],
  },
  {
    label: 'ullu',
    severity: 'mild',
    patterns: [/\bu+l+l*u+\b/, /\bullu\s+k[ae]\s+pat+h[ae]\b/],
  },
  {
    label: 'pagal',
    severity: 'mild',
    patterns: [/\bp+a+g+a+l+\b/],
  },
  {
    label: 'bewakoof',
    severity: 'mild',
    patterns: [/\bb+e+w+a+k+o+f+\b/, /\bb+e+v+a+k+o+f+\b/, /\bb+e+w+a+q+o+f+\b/],
  },
  {
    label: 'jahil',
    severity: 'mild',
    patterns: [/\bj+a+h+i+l+\b/],
  },
  {
    label: 'badtameez',
    severity: 'mild',
    patterns: [/\bb+a+d+t+a+m+e+z+\b/, /\bb+a+d+t+m+e+z+\b/],
  },
  {
    label: 'besharam',
    severity: 'mild',
    patterns: [/\bb+e+s+h+a+r+a*m+\b/],
  },
  {
    label: 'bakwas',
    severity: 'mild',
    patterns: [/\bb+a+k+w+a+s+\b/, /\bb+a+k+v+a+s+\b/],
  },
  {
    label: 'sala',
    severity: 'mild',
    patterns: [/\bs+a+l+(?:a|ay|e|i|o)\b/],
  },
  {
    label: 'dafa ho',
    severity: 'mild',
    patterns: [/\bdafa\s+ho+\b/],
  },
  {
    label: 'kamina',
    severity: 'moderate',
    patterns: [/\bk+a+m+i+n+(?:a|ay|e|i|o)\b/, /\bk+a+m+e+n+(?:a|ay|e|i|o)\b/],
  },
  {
    label: 'harami',
    severity: 'moderate',
    patterns: [/\bh+a+r+a+m+i+\b/, /\bh+a+r+a+m+k+h+o+r+\b/, /\bh+a+r+a+m+z+a+d+(?:a|e|i)\b/],
  },
  {
    label: 'kanjar',
    severity: 'moderate',
    patterns: [/\bk+a+n+j+a+r+\b/, /\bk+a+n+j+r+i+\b/],
  },
  {
    label: 'khabees',
    severity: 'moderate',
    patterns: [/\bk+h+a+b+e+s+\b/, /\bk+h+a+b+i+s+\b/],
  },
  {
    label: 'lanat',
    severity: 'moderate',
    patterns: [/\bl+a+n+a+t+i?\b/],
  },
  {
    label: 'chutiya',
    severity: 'severe',
    patterns: [/\bc+h+u+t+i+y*a+\b/, /\bc+h+u+t+\b/, /\bc+h+o+t+i+y*a+\b/],
  },
  {
    label: 'bhenchod',
    severity: 'severe',
    patterns: [/\bb+h*e+n+c+h+o+d+\b/, /\bb+e+h+n+c+h+o+d+\b/, /\bb+c+\b/],
  },
  {
    label: 'madarchod',
    severity: 'severe',
    patterns: [/\bm+a+d+a*r+c+h+o+d+\b/, /\bm+c+\b/],
  },
  {
    label: 'gandu',
    severity: 'severe',
    patterns: [/\bg+a+n+d+u+\b/, /\bg+a+n+d+\b/],
  },
  {
    label: 'lund',
    severity: 'severe',
    patterns: [/\bl+u+n+d+\b/, /\bl+o+d+a+\b/, /\bl+o+r+a+\b/],
  },
  {
    label: 'randi',
    severity: 'severe',
    patterns: [/\br+a+n+d+i+\b/, /\bg+a+s+h+t+i+\b/],
  },
  // English insults & profanity
  {
    label: 'stupid',
    severity: 'mild',
    patterns: [/\bstupid\b/],
  },
  {
    label: 'idiot',
    severity: 'mild',
    patterns: [/\bidiot\b/],
  },
  {
    label: 'fool',
    severity: 'mild',
    patterns: [/\bfool\b/, /\bfoolish\b/],
  },
  {
    label: 'dumb',
    severity: 'mild',
    patterns: [/\bdumb\b/, /\bdumbass\b/],
  },
  {
    label: 'shut up',
    severity: 'mild',
    patterns: [/\bshut\s+up\b/, /\bshutup\b/],
  },
  {
    label: 'moron',
    severity: 'mild',
    patterns: [/\bmoron\b/],
  },
  {
    label: 'loser',
    severity: 'mild',
    patterns: [/\bloser\b/],
  },
  {
    label: 'damn',
    severity: 'mild',
    patterns: [/\bdamn\b/],
  },
  {
    label: 'crap',
    severity: 'mild',
    patterns: [/\bcrap\b/],
  },
  {
    label: 'bastard',
    severity: 'moderate',
    patterns: [/\bbastard\b/],
  },
  {
    label: 'bitch',
    severity: 'moderate',
    patterns: [/\bbitch(?:es|y)?\b/],
  },
  {
    label: 'asshole',
    severity: 'moderate',
    patterns: [/\basshole\b/, /\bass\b/],
  },
  {
    label: 'shit',
    severity: 'moderate',
    patterns: [/\bshit(?:ty)?\b/, /\bbullshit\b/],
  },
  {
    label: 'dick',
    severity: 'moderate',
    patterns: [/\bdick(?:head)?\b/],
  },
  {
    label: 'wtf',
    severity: 'moderate',
    patterns: [/\bwtf\b/],
  },
  {
    label: 'fuck',
    severity: 'severe',
    patterns: [/\bfuck(?:ing|ed|er|ers)?\b/, /\bmotherfucker\b/, /\bfuk\b/, /\bfck\b/],
  },
];

// Explicit Urdu Unicode words (matched on whitespace boundaries so normal words are safe)
const URDU_TERMS: Array<{ term: string; severity: ModerationSeverity }> = [
  { term: 'کتا', severity: 'mild' },
  { term: 'کتے', severity: 'mild' },
  { term: 'کتی', severity: 'mild' },
  { term: 'کتیا', severity: 'moderate' },
  { term: 'کھوتا', severity: 'mild' },
  { term: 'کھوتے', severity: 'mild' },
  { term: 'گدھا', severity: 'mild' },
  { term: 'گدھے', severity: 'mild' },
  { term: 'الو', severity: 'mild' },
  { term: 'پاگل', severity: 'mild' },
  { term: 'بیوقوف', severity: 'mild' },
  { term: 'بےوقوف', severity: 'mild' },
  { term: 'جاہل', severity: 'mild' },
  { term: 'بدتمیز', severity: 'mild' },
  { term: 'بےشرم', severity: 'mild' },
  { term: 'بیشرم', severity: 'mild' },
  { term: 'بکواس', severity: 'mild' },
  { term: 'سالا', severity: 'mild' },
  { term: 'سالے', severity: 'mild' },
  { term: 'کمینہ', severity: 'moderate' },
  { term: 'کمینے', severity: 'moderate' },
  { term: 'کمینی', severity: 'moderate' },
  { term: 'حرامی', severity: 'moderate' },
  { term: 'حرامخور', severity: 'moderate' },
  { term: 'خبیث', severity: 'moderate' },
  { term: 'کنجر', severity: 'moderate' },
  { term: 'کنجری', severity: 'moderate' },
  { term: 'سور', severity: 'moderate' },
  { term: 'لعنت', severity: 'moderate' },
  { term: 'لعنتی', severity: 'moderate' },
  { term: 'چوتیا', severity: 'severe' },
  { term: 'چوت', severity: 'severe' },
  { term: 'گانڈو', severity: 'severe' },
  { term: 'رنڈی', severity: 'severe' },
  { term: 'لنڈ', severity: 'severe' },
  { term: 'بہن چود', severity: 'severe' },
  { term: 'مادر چود', severity: 'severe' },
];

// Compact obfuscation fallback tokens (e.g. "k.u.t.a", "k u t a", "f*ck")
const OBFUSCATED_TOKENS: Array<{ label: string; regex: RegExp; severity: ModerationSeverity }> = [
  { label: 'kuta', regex: /(?:^|[^a-z])k+u+t+a+(?:$|[^a-z])/, severity: 'mild' },
  { label: 'fuck', regex: /f+u+c+k+/, severity: 'severe' },
  { label: 'bhenchod', regex: /b+h*e+n+c+h+o+d+/, severity: 'severe' },
  { label: 'madarchod', regex: /m+a+d+a*r+c+h+o+d+/, severity: 'severe' },
  { label: 'chutiya', regex: /c+h+u+t+i+y*a+/, severity: 'severe' },
  { label: 'harami', regex: /h+a+r+a+m+i+/, severity: 'moderate' },
  { label: 'kamina', regex: /k+a+m+[ie]+n+a+/, severity: 'moderate' },
];

export function detectInappropriateLanguage(text: string): ModerationResult {
  const input = (text || '').trim();
  if (!input) {
    return { flagged: false, severity: 'mild', matchedTerms: [] };
  }

  const matched = new Set<string>();
  let highest: ModerationSeverity = 'mild';

  const { spaced, collapsed } = normalizeLatinText(input);

  // 1) Word-level Latin / Roman Urdu checks
  for (const rule of LATIN_RULES) {
    const hit = rule.patterns.some((re) => re.test(spaced) || re.test(collapsed));
    if (hit) {
      matched.add(rule.label);
      highest = maxSeverity(highest, rule.severity);
    }
  }

  // 2) Catch heavily punctuated tokens like "k*u*t*a" or "k.u.t.t.a"
  const rawTokens = input.split(/\s+/);
  for (const token of rawTokens) {
    if (!/[^a-zA-Z0-9\u0600-\u06FF]/.test(token)) continue;
    const compacted = compactObfuscated(token);
    if (compacted.length < 3 || compacted.length > 24) continue;
    for (const ob of OBFUSCATED_TOKENS) {
      if (ob.regex.test(compacted)) {
        matched.add(ob.label);
        highest = maxSeverity(highest, ob.severity);
      }
    }
  }

  // 3) Urdu Unicode script checks (space/phrase bounded)
  const urduClean = normalizeUrduText(input);
  if (urduClean) {
    const padded = ` ${urduClean} `;
    for (const entry of URDU_TERMS) {
      if (padded.includes(` ${entry.term} `)) {
        matched.add(entry.term);
        highest = maxSeverity(highest, entry.severity);
      }
    }
    // Check joined spellings without space for compound Urdu insults
    if (padded.includes(' بہنچود ') || padded.includes(' مادرچود ')) {
      matched.add('severe slur');
      highest = maxSeverity(highest, 'severe');
    }
    if (padded.includes(' دفع ہو ') || padded.includes('دفع ہو')) {
      matched.add('دفع ہو');
      highest = maxSeverity(highest, 'mild');
    }
  }

  const matchedTerms = Array.from(matched).slice(0, 10);
  return {
    flagged: matchedTerms.length > 0,
    severity: highest,
    matchedTerms,
  };
}
