import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Loader2,
  Megaphone,
  MessageSquareText,
  Send,
  Trash2,
} from 'lucide-react';
import {
  createAppNotification,
  deleteAppNotification,
  deleteUserRequest,
  listAllNotificationsForAdmin,
  updateUserRequestAsAdmin,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import type {
  AppNotification,
  NotificationTone,
  UserProfile,
  UserRequest,
  UserRequestStatus,
} from '../types/index.ts';

interface AdminNotificationsPanelProps {
  adminUid: string;
  isAdmin: boolean;
  profiles: UserProfile[];
  userRequests: UserRequest[];
  onNotice: (notice: { tone: 'success' | 'error'; text: string }) => void;
}

function formatWhen(ts?: { toMillis?: () => number } | null): string {
  if (!ts || typeof ts.toMillis !== 'function') return 'Just now';
  return new Date(ts.toMillis()).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminNotificationsPanel({
  adminUid,
  isAdmin,
  profiles,
  userRequests,
  onNotice,
}: AdminNotificationsPanelProps) {
  // Send notification state
  const [targetUid, setTargetUid] = useState('all');
  const [tone, setTone] = useState<NotificationTone>('update');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  // Sent history state
  const [sentList, setSentList] = useState<AppNotification[]>([]);
  const [loadingSent, setLoadingSent] = useState(false);
  const [busyNotifId, setBusyNotifId] = useState<string | null>(null);

  // User Requests management state
  const [statusFilter, setStatusFilter] = useState<'all' | UserRequestStatus>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, UserRequestStatus>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    setLoadingSent(true);
    listAllNotificationsForAdmin()
      .then((list) => {
        if (alive) setSentList(list);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingSent(false);
      });
    return () => {
      alive = false;
    };
  }, [isAdmin]);

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'all') return userRequests;
    return userRequests.filter((r) => r.status === statusFilter);
  }, [userRequests, statusFilter]);

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanTitle = title.trim();
    const cleanMsg = message.trim();
    if (!cleanTitle || !cleanMsg) {
      onNotice({ tone: 'error', text: 'Please enter both a title and message.' });
      return;
    }

    const pickedProfile = targetUid !== 'all' ? profiles.find((p) => p.uid === targetUid) : null;
    setSending(true);
    try {
      await createAppNotification(adminUid, {
        title: cleanTitle,
        message: cleanMsg,
        tone,
        targetUid,
        targetEmail: pickedProfile?.email || '',
      });
      setTitle('');
      setMessage('');
      setTargetUid('all');
      const updated = await listAllNotificationsForAdmin();
      setSentList(updated);
      onNotice({
        tone: 'success',
        text:
          targetUid === 'all'
            ? 'Notification sent to ALL users!'
            : `Notification sent to ${pickedProfile?.email || 'selected user'}!`,
      });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSending(false);
    }
  };

  const handleDeleteNotification = async (id: string) => {
    setBusyNotifId(id);
    try {
      await deleteAppNotification(id);
      setSentList((prev) => prev.filter((n) => n.id !== id));
      onNotice({ tone: 'success', text: 'Notification deleted.' });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyNotifId(null);
    }
  };

  const handleUpdateRequest = async (req: UserRequest, notifyUser: boolean) => {
    setBusyReqId(req.id);
    try {
      const nextStatus = statusDrafts[req.id] ?? req.status;
      const nextReply = replyDrafts[req.id] ?? req.adminReply ?? '';
      await updateUserRequestAsAdmin(req.id, {
        status: nextStatus,
        adminReply: nextReply,
        isReadByAdmin: true,
        notifyUser: notifyUser && Boolean(nextReply.trim()),
      });
      onNotice({
        tone: 'success',
        text:
          notifyUser && nextReply.trim()
            ? `Reply sent to ${req.senderEmail || req.senderName}!`
            : 'Request updated.',
      });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyReqId(null);
    }
  };

  const handleMarkReqRead = async (req: UserRequest) => {
    setBusyReqId(req.id);
    try {
      await updateUserRequestAsAdmin(req.id, {
        status: req.status,
        isReadByAdmin: true,
      });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyReqId(null);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    setBusyReqId(reqId);
    try {
      await deleteUserRequest(reqId);
      onNotice({ tone: 'success', text: 'User request deleted.' });
    } catch (err) {
      onNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyReqId(null);
    }
  };

  const openCount = userRequests.filter((r) => r.status === 'open').length;
  const unreadReqCount = userRequests.filter((r) => !r.isReadByAdmin).length;

  return (
    <div className="space-y-6">
      {/* 1. Send Notification to Users */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#14532D]" />
            <span>Send Notification to Users</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Send an announcement to all users or a specific user email. They will see a red badge on their Bell icon immediately.
          </p>
        </div>

        <form onSubmit={handleSendNotification} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Send To
              </label>
              <select
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="all">All Users (Broadcast)</option>
                {profiles.map((p) => (
                  <option key={p.uid} value={p.uid}>
                    {p.displayName} ({p.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Priority / Type
              </label>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as NotificationTone)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="update">Update / New Feature</option>
                <option value="info">General Info</option>
                <option value="important">Important Alert</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notification Title
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., 9th Biology Chapter 1 Notes Added!"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Message
            </label>
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your announcement or message for users..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D] resize-y"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || !isAdmin}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-60"
            >
              {sending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{sending ? 'Sending...' : 'Send Notification'}</span>
            </button>
          </div>
        </form>

        {/* Sent Notifications History */}
        <div className="border-t border-slate-200 px-5 py-3 bg-slate-50 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Sent Notifications ({sentList.length})
          </span>
        </div>
        {loadingSent ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
            <span>Loading history...</span>
          </div>
        ) : sentList.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            No notifications sent yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
            {sentList.map((n) => (
              <div key={n.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                      {n.targetUid === 'all' ? 'All Users' : n.targetEmail || 'Single User'}
                    </span>
                    <span className="text-[10px] font-semibold uppercase text-slate-500">
                      {n.tone}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">{n.title}</p>
                  <p className="text-xs text-slate-600 line-clamp-2 whitespace-pre-line">{n.message}</p>
                  <p className="text-[10.5px] text-slate-400">{formatWhen(n.createdAt)}</p>
                </div>
                <button
                  type="button"
                  disabled={busyNotifId === n.id}
                  onClick={() => void handleDeleteNotification(n.id)}
                  className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-50"
                  title="Delete notification"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. User Issues & Feature Requests Inbox */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-[#14532D]" />
              <span>User Issues &amp; Feature Requests ({userRequests.length})</span>
              {unreadReqCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-red-600 text-white tabular-nums">
                  {unreadReqCount} New
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Read problems or new option requests sent by users, update their status, and send a reply back to their Notifications &amp; Feedback page.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { k: 'all', label: `All (${userRequests.length})` },
                { k: 'open', label: `Open (${openCount})` },
                { k: 'in_review', label: 'In Review' },
                { k: 'resolved', label: 'Resolved' },
              ] as const
            ).map((f) => (
              <button
                key={f.k}
                type="button"
                onClick={() => setStatusFilter(f.k)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                  statusFilter === f.k
                    ? 'bg-[#14532D] text-white border-[#14532D]'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="py-12 text-center space-y-1.5 text-slate-500 px-4">
            <Bell className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">No user requests here</p>
            <p className="text-xs">
              When users send a problem or ask for a new feature, it will arrive here in real time.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredRequests.map((req) => {
              const draftStatus = statusDrafts[req.id] ?? req.status;
              const draftReply = replyDrafts[req.id] ?? req.adminReply ?? '';
              const busy = busyReqId === req.id;
              return (
                <div
                  key={req.id}
                  className={`p-5 space-y-3 ${!req.isReadByAdmin ? 'bg-amber-50/40' : 'bg-white'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!req.isReadByAdmin && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-red-600 text-white">
                            New
                          </span>
                        )}
                        <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-slate-100 text-slate-700 border border-slate-200">
                          {req.category === 'issue'
                            ? 'Problem'
                            : req.category === 'feature'
                            ? 'New Option'
                            : 'Other'}
                        </span>
                        <span className="text-xs font-semibold text-slate-800">
                          {req.senderName}
                        </span>
                        <span className="text-xs text-slate-500">({req.senderEmail})</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{req.subject}</h3>
                      <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                        {req.message}
                      </p>
                      <p className="text-[11px] text-slate-400">{formatWhen(req.createdAt)}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!req.isReadByAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMarkReqRead(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark Seen</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteRequest(req.id)}
                        className="p-1.5 text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 disabled:opacity-50"
                        title="Delete request"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Admin Status + Reply Controls */}
                  <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                    <div className="md:col-span-3">
                      <select
                        value={draftStatus}
                        onChange={(e) =>
                          setStatusDrafts((prev) => ({
                            ...prev,
                            [req.id]: e.target.value as UserRequestStatus,
                          }))
                        }
                        className="w-full px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                      >
                        <option value="open">Open</option>
                        <option value="in_review">In Review</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </div>

                    <div className="md:col-span-6">
                      <input
                        type="text"
                        maxLength={2000}
                        value={draftReply}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Write a reply for the user (optional)..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#14532D]"
                      />
                    </div>

                    <div className="md:col-span-3 flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUpdateRequest(req, true)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>Save &amp; Reply</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
