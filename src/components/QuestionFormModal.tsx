import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type {
  AcademicClass,
  Chapter,
  DifficultyLevel,
  LanguageMode,
  Question,
  QuestionType,
  QuestionVisibility,
  Subject,
} from '../types/index.ts';
import { QUESTION_TYPE_LABELS } from '../types/index.ts';
import type { QuestionInput } from '../lib/dataService.ts';

interface QuestionFormModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (input: QuestionInput, existingId?: string) => Promise<void>;
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  initialQuestion?: Question | null;
  defaultClassId?: string;
  defaultSubjectId?: string;
  defaultChapterId?: string;
  allowVisibilityToggle?: boolean;
  defaultVisibility?: QuestionVisibility;
  modalTitle?: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function QuestionFormModal({
  open,
  onClose,
  onSave,
  classes,
  subjects,
  chapters,
  initialQuestion,
  defaultClassId = '',
  defaultSubjectId = '',
  defaultChapterId = '',
  allowVisibilityToggle = false,
  defaultVisibility = 'private',
  modalTitle,
}: QuestionFormModalProps) {
  const [classId, setClassId] = useState(defaultClassId);
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [chapterId, setChapterId] = useState(defaultChapterId);
  const [type, setType] = useState<QuestionType>('mcq');
  const [language, setLanguage] = useState<LanguageMode>('en');
  const [questionText, setQuestionText] = useState('');
  const [questionTextUr, setQuestionTextUr] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(0);
  const [answerText, setAnswerText] = useState('');
  const [marks, setMarks] = useState<number>(1);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [visibility, setVisibility] = useState<QuestionVisibility>(defaultVisibility);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (initialQuestion) {
      setClassId(initialQuestion.classId);
      setSubjectId(initialQuestion.subjectId);
      setChapterId(initialQuestion.chapterId);
      setType(initialQuestion.type);
      setLanguage(initialQuestion.language);
      setQuestionText(initialQuestion.questionText || '');
      setQuestionTextUr(initialQuestion.questionTextUr || '');
      const opts = [...(initialQuestion.options || ['', '', '', ''])];
      while (opts.length < 4) opts.push('');
      setOptions(opts.slice(0, 4));
      setCorrectOptionIndex(initialQuestion.correctOptionIndex ?? 0);
      setAnswerText(initialQuestion.answerText || '');
      setMarks(initialQuestion.marks || 1);
      setDifficulty(initialQuestion.difficulty || 'medium');
      setVisibility(initialQuestion.visibility || defaultVisibility);
    } else {
      const cId = defaultClassId || classes[0]?.id || '';
      const validSubj = subjects.find((s) => s.id === defaultSubjectId && s.classId === cId)
        || subjects.find((s) => s.classId === cId);
      const sId = validSubj?.id || '';
      const validChap = chapters.find((c) => c.id === defaultChapterId && c.subjectId === sId)
        || chapters.find((c) => c.subjectId === sId);
      setClassId(cId);
      setSubjectId(sId);
      setChapterId(validChap?.id || '');
      setType('mcq');
      setLanguage(validSubj?.language || 'en');
      setQuestionText('');
      setQuestionTextUr('');
      setOptions(['', '', '', '']);
      setCorrectOptionIndex(0);
      setAnswerText('');
      setMarks(1);
      setDifficulty('medium');
      setVisibility(defaultVisibility);
    }
  }, [open, initialQuestion, defaultClassId, defaultSubjectId, defaultChapterId, defaultVisibility, classes, subjects, chapters]);

  if (!open) return null;

  const filteredSubjects = subjects.filter((s) => s.classId === classId);
  const filteredChapters = chapters.filter((c) => c.subjectId === subjectId);

  const handleClassChange = (nextClassId: string) => {
    setClassId(nextClassId);
    const nextSubj = subjects.find((s) => s.classId === nextClassId);
    setSubjectId(nextSubj?.id || '');
    const nextChap = chapters.find((c) => c.subjectId === nextSubj?.id);
    setChapterId(nextChap?.id || '');
  };

  const handleSubjectChange = (nextSubjectId: string) => {
    setSubjectId(nextSubjectId);
    const nextChap = chapters.find((c) => c.subjectId === nextSubjectId);
    setChapterId(nextChap?.id || '');
  };

  const handleTypeChange = (nextType: QuestionType) => {
    setType(nextType);
    if (nextType === 'mcq' && !initialQuestion) setMarks(1);
    if (nextType === 'short' && !initialQuestion) setMarks(2);
    if (nextType === 'long' && !initialQuestion) setMarks(5);
    if (nextType === 'grammar_en' && !initialQuestion) {
      setMarks(2);
      setLanguage('en');
    }
    if (nextType === 'grammar_ur' && !initialQuestion) {
      setMarks(2);
      setLanguage('ur');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!classId || !subjectId || !chapterId) {
      setError('Please select a Class, Subject, and Chapter.');
      return;
    }
    const primaryText = language === 'ur' ? (questionTextUr.trim() || questionText.trim()) : questionText.trim();
    if (!primaryText) {
      setError('Please enter the question text.');
      return;
    }
    if (type === 'mcq' && options.some((o) => !o.trim())) {
      setError('Please fill in all 4 MCQ options.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          classId,
          subjectId,
          chapterId,
          type,
          language,
          questionText: language === 'ur' && !questionText.trim() ? questionTextUr.trim() : questionText.trim(),
          questionTextUr: questionTextUr.trim(),
          options: type === 'mcq' ? options.map((o) => o.trim()) : [],
          correctOptionIndex: type === 'mcq' ? correctOptionIndex : undefined,
          answerText: answerText.trim(),
          marks: Math.max(0.5, Number(marks) || 1),
          difficulty,
          visibility,
        },
        initialQuestion?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSaving(false);
    }
  };

  const isUrduInput = language === 'ur' || type === 'grammar_ur';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-base font-semibold text-slate-900">
            {modalTitle || (initialQuestion ? 'Edit Question' : 'Add Question')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Class *</label>
              <select
                value={classId}
                onChange={(e) => handleClassChange(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Subject *</label>
              <select
                value={subjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Subject</option>
                {filteredSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chapter *</label>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Select Chapter</option>
                {filteredChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Ch {ch.chapterNumber}: {ch.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((k) => (
                  <option key={k} value={k}>
                    {QUESTION_TYPE_LABELS[k].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageMode)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="en">English</option>
                <option value="ur">Urdu (RTL)</option>
                <option value="bilingual">Bilingual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Marks</label>
              <input
                type="number"
                min={0.5}
                max={100}
                step={0.5}
                value={marks}
                onChange={(e) => setMarks(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>

          {language !== 'ur' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Question Text (English) *
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Enter question text in English..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
              />
            </div>
          )}

          {(language === 'ur' || language === 'bilingual') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Question Text (Urdu / RTL) {language === 'ur' ? '*' : ''}
              </label>
              <textarea
                rows={2}
                dir="rtl"
                maxLength={2000}
                value={questionTextUr}
                onChange={(e) => setQuestionTextUr(e.target.value)}
                placeholder="سوال یہاں اردو میں درج کریں..."
                className="w-full px-3 py-2 text-base font-urdu text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
              />
            </div>
          )}

          {type === 'mcq' && (
            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-medium text-slate-700">
                MCQ Options (select the correct answer radio button)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correctOption"
                      checked={correctOptionIndex === idx}
                      onChange={() => setCorrectOptionIndex(idx)}
                      className="accent-[#14532D] w-4 h-4 shrink-0"
                      aria-label={`Mark Option ${OPTION_LETTERS[idx]} correct`}
                    />
                    <span className="text-xs font-semibold text-slate-600 w-4 shrink-0">
                      {OPTION_LETTERS[idx]}
                    </span>
                    <input
                      type="text"
                      dir={isUrduInput ? 'rtl' : 'ltr'}
                      maxLength={500}
                      value={opt}
                      onChange={(e) => {
                        const next = [...options];
                        next[idx] = e.target.value;
                        setOptions(next);
                      }}
                      placeholder={isUrduInput ? `آپشن ${OPTION_LETTERS[idx]}` : `Option ${OPTION_LETTERS[idx]}`}
                      className={`w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D] ${
                        isUrduInput ? 'font-urdu text-right' : ''
                      }`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {type !== 'mcq' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Answer Key / Marking Rubric (optional)
              </label>
              <textarea
                rows={2}
                dir={isUrduInput ? 'rtl' : 'ltr'}
                maxLength={4000}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder={
                  isUrduInput
                    ? 'جوابی کلید یہاں درج کریں...'
                    : 'Model answer or key points for the Answer Key page...'
                }
                className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D] ${
                  isUrduInput ? 'font-urdu text-right text-base' : ''
                }`}
              />
            </div>
          )}

          {allowVisibilityToggle && (
            <div className="flex items-center gap-4 pt-1 text-xs">
              <span className="font-medium text-slate-700">Visibility:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="visibility"
                  checked={visibility === 'shared'}
                  onChange={() => setVisibility('shared')}
                  className="accent-[#14532D]"
                />
                <span>Shared Curriculum Bank</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="visibility"
                  checked={visibility === 'private'}
                  onChange={() => setVisibility('private')}
                  className="accent-[#14532D]"
                />
                <span>Private (Only Me)</span>
              </label>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{initialQuestion ? 'Save Changes' : 'Add Question'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
