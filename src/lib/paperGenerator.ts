import type {
  PaperQuestionSnapshot,
  Question,
  QuestionType,
  SectionAttemptCounts,
} from '../types/index.ts';

export type AutoGenerateCounts = Record<string, number>;

export interface AutoGenerateResult {
  questions: PaperQuestionSnapshot[];
  excludedReusedCount: number;
  shortfalls: { type: QuestionType; requested: number; available: number }[];
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function toSnapshot(q: Question): PaperQuestionSnapshot {
  const snap: PaperQuestionSnapshot = {
    id: q.id,
    type: q.type,
    language: q.language,
    questionText: q.questionText,
    marks: q.marks,
    chapterId: q.chapterId,
  };
  if (q.questionTextUr) snap.questionTextUr = q.questionTextUr;
  if (q.options && q.options.length > 0) snap.options = [...q.options];
  if (typeof q.correctOptionIndex === 'number') snap.correctOptionIndex = q.correctOptionIndex;
  if (q.answerText) snap.answerText = q.answerText;
  return snap;
}

/**
 * Randomly selects questions from the pool matching the requested counts per section,
 * prioritizing unseen questions by excluding `excludeIds` so consecutive generations
 * produce a different exam paper.
 */
export function autoGeneratePaperQuestions(
  pool: Question[],
  counts: AutoGenerateCounts,
  excludeIds: Set<string>,
  orderedTypeKeys?: QuestionType[]
): AutoGenerateResult {
  const baseOrder: QuestionType[] =
    orderedTypeKeys && orderedTypeKeys.length > 0
      ? [...orderedTypeKeys]
      : ['mcq', 'short', 'long', 'grammar_en', 'grammar_ur'];
  const seenTypes = new Set<string>(baseOrder);
  for (const key of Object.keys(counts)) {
    if (!seenTypes.has(key) && (counts[key] || 0) > 0) {
      seenTypes.add(key);
      baseOrder.push(key);
    }
  }

  const selected: PaperQuestionSnapshot[] = [];
  const shortfalls: { type: QuestionType; requested: number; available: number }[] = [];
  let excludedReusedCount = 0;

  for (const type of baseOrder) {
    const requested = Math.max(0, Math.floor(counts[type] || 0));
    if (requested === 0) continue;

    const matching = pool.filter((q) => q.type === type);
    const fresh = shuffleArray(matching.filter((q) => !excludeIds.has(q.id)));
    const previouslyUsed = shuffleArray(matching.filter((q) => excludeIds.has(q.id)));

    const picked: Question[] = [];
    for (const q of fresh) {
      if (picked.length >= requested) break;
      picked.push(q);
    }

    if (picked.length < requested) {
      for (const q of previouslyUsed) {
        if (picked.length >= requested) break;
        picked.push(q);
        excludedReusedCount += 1;
      }
    }

    if (picked.length < requested) {
      shortfalls.push({ type, requested, available: matching.length });
    }

    selected.push(...picked.map(toSnapshot));
  }

  return { questions: selected, excludedReusedCount, shortfalls };
}

export function computeSectionMarks(
  items: PaperQuestionSnapshot[],
  attemptCount?: number
): number {
  const validLimit =
    typeof attemptCount === 'number' &&
    Number.isFinite(attemptCount) &&
    attemptCount >= 1 &&
    attemptCount < items.length
      ? Math.floor(attemptCount)
      : items.length;
  const subset = items.slice(0, validLimit);
  const sum = subset.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
  return Math.round(sum * 100) / 100;
}

export function computeTotalMarks(
  questions: PaperQuestionSnapshot[],
  attemptCounts?: SectionAttemptCounts
): number {
  const byType = new Map<QuestionType, PaperQuestionSnapshot[]>();
  for (const q of questions) {
    const arr = byType.get(q.type) || [];
    arr.push(q);
    byType.set(q.type, arr);
  }
  let total = 0;
  for (const [type, items] of byType.entries()) {
    total += computeSectionMarks(items, attemptCounts?.[type]);
  }
  return Math.round(total * 100) / 100;
}
