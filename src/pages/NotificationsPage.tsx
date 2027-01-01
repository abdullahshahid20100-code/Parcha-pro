import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Info,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  createUserRequest,
  deleteUserRequest,
  markNotificationsRead,
  markUserRequestReplyRead,
  subscribeMyUserRequests,
  subscribeUserNotifications,
  subscribeUserNotificationState,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import type {
  AppNotification,
  NotificationTone,
  UserNotificationState,
  UserRequest,
  UserRequestCategory,
} from '../types/index.ts';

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

function getToneBadge(tone: NotificationTone) {
  if (tone === 'important') {
    return {
      label: 'Important',
      className: 'bg-red-50 text-red-700 border-red-200',
      icon: AlertCircle,
    };
  }
  if (tone === 'update') {
    return {
      label: 'Update',
      className: 'bg-emerald-50 text-[#14532D] border-emerald-200',
      icon: Sparkles,
    };
  }
  return {
    label: 'Info',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Info,
  };
}

function getStatusBadge(status: UserRequest['status']) {
  if (status === 'resolved') {
    return { label: 'Resolved', className: 'bg-emerald-50 text-[#14532D] border-emerald-200' };
  }
  if (status === 'in_review') {
    return { label: 'In Review', className: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  return { label: 'Open', className: 'bg-slate-100 text-slate-700 border-slate-200' };
}

function getCategoryLabel(cat: UserRequestCategory): string {
  if (cat === 'issue') return 'Problem / Issue';
  if (cat === 'feature') return 'New Option Request';
  return 'Other';
}

export function NotificationsPage() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<'inbox' | 'feedback'>('inbox');

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readState, setReadState] = useState<UserNotificationState | null>(null);
  const [loadingNotifs, setLoadingNotifs] = useState(true);
  const [markingRead, setMarkingRead] = useState(false);

  const [requests, setRequests] = useState<UserRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [category, setCategory] = useState<UserRequestCategory>('feature');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!user?.uid) return;
    setLoadingNotifs(true);
    const unsubNotifs = subscribeUserNotifications(
      user.uid,
      (list) => {
        setNotifications(list);
        setLoadingNotifs(false);
      },
      () => {
        setLoadingNotifs(false);
      }
    );
    const unsubState = subscribeUserNotificationState(
      user.uid,
      (st) => setReadState(st),
      () => setReadState(null)
    );
    return () => {
      unsubNotifs();
      unsubState();
    };
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    setLoadingRequests(true);
    const unsub = subscribeMyUserRequests(
      user.uid,
      (list) => {
        setRequests(list);
        setLoadingRequests(false);
      },
      () => {
        setLoadingRequests(false);
      }
    );
    return unsub;
  }, [user?.uid]);

  const readSet = useMemo(() => new Set(readState?.readIds || []), [readState]);
  const unreadNotifIds = useMemo(
    () => notifications.filter((n) => !readSet.has(n.id)).map((n) => n.id),
    [notifications, readSet]
  );
  const unreadReplyCount = useMemo(
    () => requests.filter((r) => Boolean(r.adminReply) && !r.isReplyReadByUser).length,
    [requests]
  );

  const handleMarkOneRead = async (notifId: string) => {
    if (!user?.uid || readSet.has(notifId)) return;
    try {
      await markNotificationsRead(user.uid, [notifId]);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    }
  };

  const handleMarkAllRead = async () => {
    if (!user?.uid || unreadNotifIds.length === 0) return;
    setMarkingRead(true);
    try {
      await markNotificationsRead(user.uid, unreadNotifIds);
      setNotice({ tone: 'success', text: 'All notifications marked as read.' });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setMarkingRead(false);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();
    if (!cleanSubject || !cleanMessage) {
      setNotice({ tone: 'error', text: 'Please enter both a subject and message.' });
      return;
    }

    setSubmitting(true);
    try {
      await createUserRequest(user.uid, {
        senderName: profile?.displayName || user.displayName || user.email?.split('@')[0] || 'User',
        senderEmail: user.email || '',
        category,
        subject: cleanSubject,
        message: cleanMessage,
      });
      setSubject('');
      setMessage('');
      setNotice({
        tone: 'success',
        text: 'Your message has been sent to the Admin Panel! You will see any reply here.',
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkReplyRead = async (reqId: string) => {
    setBusyReqId(reqId);
    try {
      await markUserRequestReplyRead(reqId);
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyReqId(null);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    setBusyReqId(reqId);
    try {
      await deleteUserRequest(reqId);
      setNotice({ tone: 'success', text: 'Request removed.' });
    } catch (err) {
      setNotice({ tone: 'error', text: parseUserFacingError(err) });
    } finally {
      setBusyReqId(null);
    }
  };

  return (
    <Layout
      title="Notifications & Feedback"
      subtitle="Read admin updates or send a problem report / new feature request to the admin"
      actions={
        <div className="flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'inbox'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Notifications</span>
            {unreadNotifIds.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                {unreadNotifIds.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('feedback')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'feedback'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Feedback / Request</span>
            {unreadReplyCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#14532D] text-white text-[10px] font-bold tabular-nums">
                {unreadReplyCount}
              </span>
            )}
          </button>
        </div>
      }
    >
      <div className="max-w-4xl space-y-5">
        {notice && (
          <div
            className={`px-4 py-3 text-xs font-medium rounded-md border ${
              notice.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-[#14532D]'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {notice.text}
          </div>
        )}

        {activeTab === 'inbox' ? (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Admin Notifications ({notifications.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Announcements and messages sent by the administrator appear here instantly.
                </p>
              </div>
              {unreadNotifIds.length > 0 && (
                <button
                  type="button"
                  disabled={markingRead}
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                >
                  {markingRead ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCheck className="w-3.5 h-3.5" />
                  )}
                  <span>Mark All Read ({unreadNotifIds.length})</span>
                </button>
              )}
            </div>

            {loadingNotifs ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
                <span>Loading notifications...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-14 text-center space-y-2 text-slate-500 px-4">
                <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">No notifications yet</p>
                <p className="text-xs">
                  When the admin posts an update or sends you a message, it will show up here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {notifications.map((item) => {
                  const isRead = readSet.has(item.id);
                  const badge = getToneBadge(item.tone);
                  const BadgeIcon = badge.icon;
                  return (
                    <div
                      key={item.id}
                      className={`p-4 sm:p-5 transition-colors ${
                        isRead ? 'bg-white' : 'bg-emerald-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded border ${badge.className}`}
                            >
                              <BadgeIcon className="w-3 h-3" />
                              <span>{badge.label}</span>
                            </span>
                            {item.targetUid !== 'all' && (
                              <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-slate-900 text-white">
                                For You
                              </span>
                            )}
                            {!isRead && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[#14532D]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#14532D]" />
                                New
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {item.message}
                          </p>
                          <p className="text-[11px] text-slate-500 pt-0.5">
                            {formatWhen(item.createdAt)}
                          </p>
                        </div>

                        {!isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkOneRead(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] bg-white border border-emerald-200 rounded-md hover:bg-emerald-50 shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Mark Read</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <div className="space-y-5">
            {/* Submit Problem / Feature Request Form */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-[#14532D]" />
                <span>Send a Problem Report or Request a New Option</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Koi masla aa raha ho ya app mein koi naya option add karwana chahte hon to yahan likh kar bhej dein — seedha Admin Panel mein pohonch jaye ga.
              </p>

              <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { k: 'feature', label: 'Request New Option' },
                      { k: 'issue', label: 'Report a Problem' },
                      { k: 'other', label: 'Other Suggestion' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => setCategory(opt.k)}
                      className={`px-3 py-2 text-xs font-semibold rounded-md border transition-colors ${
                        category === opt.k
                          ? 'bg-[#14532D] text-white border-[#14532D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject / Title
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g., Add Class 12 Chemistry notes OR PDF download issue"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message / Details
                  </label>
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write clearly what problem you are facing or what option you want added..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#14532D] resize-y"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-60"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{submitting ? 'Sending...' : 'Send to Admin'}</span>
                  </button>
                </div>
              </form>
            </section>

            {/* User's Submitted Requests & Admin Replies */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  My Requests &amp; Replies ({requests.length})
                </h3>
              </div>

              {loadingRequests ? (
                <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
                  <span>Loading your requests...</span>
                </div>
              ) : requests.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  You have not submitted any requests or issues yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {requests.map((req) => {
                    const statusBadge = getStatusBadge(req.status);
                    const hasUnreadReply = Boolean(req.adminReply) && !req.isReplyReadByUser;
                    return (
                      <div
                        key={req.id}
                        className={`p-4 sm:p-5 space-y-3 ${
                          hasUnreadReply ? 'bg-emerald-50/40' : 'bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded border ${statusBadge.className}`}
                              >
                                {statusBadge.label}
                              </span>
                              <span className="text-[11px] font-medium text-slate-500">
                                {getCategoryLabel(req.category)}
                              </span>
                              {hasUnreadReply && (
                                <span className="text-[10px] font-bold uppercase text-[#14532D]">
                                  · New Reply
                                </span>
                              )}
                            </div>
                            <h4 className="text-sm font-bold text-slate-900">{req.subject}</h4>
                            <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                              {req.message}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Sent {formatWhen(req.createdAt)}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={() => void handleDeleteRequest(req.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-50"
                            title="Delete request"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {req.adminReply && (
                          <div className="border-l-2 border-[#14532D] bg-slate-50 px-3.5 py-2.5 rounded-r space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#14532D] uppercase tracking-wide">
                                Admin Reply
                              </span>
                              {hasUnreadReply && (
                                <button
                                  type="button"
                                  disabled={busyReqId === req.id}
                                  onClick={() => void handleMarkReplyRead(req.id)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#14532D] bg-white border border-emerald-200 rounded hover:bg-emerald-50"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Mark Seen</span>
                                </button>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                              {req.adminReply}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </Layout>
  );
}
