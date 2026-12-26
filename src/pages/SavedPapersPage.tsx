import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FilePlus2, Printer, Search, Trash2, Pencil, Loader2 } from 'lucide-react';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { deleteSavedPaper, listSavedPapers } from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import type { SavedPaper } from '../types/index.ts';

export function SavedPapersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [papers, setPapers] = useState<SavedPaper[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const rows = await listSavedPapers(user.uid);
      setPapers(rows);
    } catch (err) {
      setError(parseUserFacingError(err));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (paper: SavedPaper) => {
    setDeletingId(paper.id);
    setConfirmDeleteId(null);
    setError('');
    try {
      await deleteSavedPaper(paper.id);
      setPapers((prev) => prev.filter((p) => p.id !== paper.id));
    } catch (err) {
      setError(parseUserFacingError(err));
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = papers.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.className.toLowerCase().includes(q) ||
      p.subjectName.toLowerCase().includes(q)
    );
  });

  return (
    <Layout
      title="Saved Papers"
      subtitle="Reopen, edit, or reprint your previously saved examination papers"
      actions={
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>New Paper</span>
        </Link>
      }
    >
      <div className="max-w-6xl space-y-5">
        {error && (
          <div className="px-4 py-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, class, or subject..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
          />
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {[1, 2, 3].map((i) => (
              <div key={i} className="p-5 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-56 bg-slate-200 rounded" />
                  <div className="h-3 w-80 bg-slate-100 rounded" />
                </div>
                <div className="h-8 w-24 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              {papers.length === 0 ? 'No saved papers yet' : 'No matching papers found'}
            </h2>
            <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
              {papers.length === 0
                ? 'Generate your first exam paper in the Paper Builder and save it here to edit or reprint anytime.'
                : 'Try adjusting your search query.'}
            </p>
            {papers.length === 0 && (
              <Link
                to="/dashboard"
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Open Paper Builder</span>
              </Link>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Paper Title</th>
                    <th className="py-3 px-4">Class &amp; Subject</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Questions</th>
                    <th className="py-3 px-4 text-right">Marks</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filtered.map((paper) => (
                    <tr key={paper.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        <div>{paper.title}</div>
                        <div className="text-xs font-normal text-slate-500 truncate max-w-xs">
                          {paper.chapterNames.join(', ') || 'All chapters'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                        {paper.className} · {paper.subjectName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                        {paper.examDate || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right text-slate-700 tabular-nums">
                        {paper.questions.length}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                        {paper.totalMarks}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {confirmDeleteId === paper.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === paper.id}
                                onClick={() => void handleDelete(paper)}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded whitespace-nowrap"
                              >
                                {deletingId === paper.id ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded whitespace-nowrap"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => navigate(`/dashboard?paperId=${paper.id}`)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                                title="Edit paper"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => navigate(`/dashboard?paperId=${paper.id}&preview=1`)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] hover:bg-emerald-50 rounded transition-colors whitespace-nowrap"
                                title="Open print preview"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === paper.id}
                                onClick={() => setConfirmDeleteId(paper.id)}
                                className="inline-flex items-center p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors disabled:opacity-50"
                                aria-label={`Delete ${paper.title}`}
                              >
                                {deletingId === paper.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
