import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Building2,
  Crown,
  FilePlus2,
  FolderOpen,
  Home,
  LogOut,
  Menu,
  MessageSquareText,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { PWAInstallSidebarButton } from './PWAInstallUI.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  subscribeAllUserRequestsForAdmin,
  subscribeModerationAlerts,
  subscribeMyUserRequests,
  subscribeUserNotifications,
  subscribeUserNotificationState,
} from '../lib/dataService.ts';
import { isValidLogoSrc } from '../lib/imageUtils.ts';

interface LayoutProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function Layout({ title, subtitle, actions, children }: LayoutProps) {
  const { user, profile, branding, isAdmin, plan, logout, resendVerificationEmail, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState('');
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [unreadAdminReqs, setUnreadAdminReqs] = useState(0);
  const [notifIds, setNotifIds] = useState<string[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const [unreadReplies, setUnreadReplies] = useState(0);

  useEffect(() => {
    if (!isAdmin || !user?.uid) {
      setUnreadAlerts(0);
      setUnreadAdminReqs(0);
      return;
    }
    const unsubAlerts = subscribeModerationAlerts(
      (alerts) => {
        setUnreadAlerts(alerts.filter((a) => !a.isRead).length);
      },
      () => {
        setUnreadAlerts(0);
      }
    );
    const unsubReqs = subscribeAllUserRequestsForAdmin(
      (reqs) => {
        setUnreadAdminReqs(reqs.filter((r) => !r.isReadByAdmin).length);
      },
      () => {
        setUnreadAdminReqs(0);
      }
    );
    return () => {
      unsubAlerts();
      unsubReqs();
    };
  }, [isAdmin, user?.uid]);

  useEffect(() => {
    if (!user?.uid) {
      setNotifIds([]);
      setReadNotifIds([]);
      setUnreadReplies(0);
      return;
    }
    const unsubNotifs = subscribeUserNotifications(
      user.uid,
      (items) => setNotifIds(items.map((n) => n.id)),
      () => setNotifIds([])
    );
    const unsubState = subscribeUserNotificationState(
      user.uid,
      (state) => setReadNotifIds(state?.readIds || []),
      () => setReadNotifIds([])
    );
    const unsubMyReqs = subscribeMyUserRequests(
      user.uid,
      (reqs) =>
        setUnreadReplies(
          reqs.filter((r) => Boolean(r.adminReply?.trim()) && !r.isReplyReadByUser).length
        ),
      () => setUnreadReplies(0)
    );
    return () => {
      unsubNotifs();
      unsubState();
      unsubMyReqs();
    };
  }, [user?.uid]);

  const unreadUserNotifTotal = React.useMemo(() => {
    const readSet = new Set(readNotifIds);
    const unreadNotifs = notifIds.filter((id) => !readSet.has(id)).length;
    return unreadNotifs + unreadReplies;
  }, [notifIds, readNotifIds, unreadReplies]);

  const adminTotalBadge = unreadAlerts + unreadAdminReqs;

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const navItems = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/dashboard', label: 'Paper Builder', icon: FilePlus2, end: false },
    { to: '/saved-papers', label: 'Saved Papers', icon: FolderOpen, end: false },
    { to: '/notes', label: 'Notes', icon: BookOpen, end: false },
    { to: '/notifications', label: 'Notifications', icon: Bell, end: false },
    { to: '/study-chat', label: 'SparkAI', icon: MessageSquareText, end: false },
    { to: '/branding', label: 'School Branding', icon: Building2, end: false },
    { to: '/plans', label: 'Plans & Pricing', icon: Crown, end: false },
    { to: '/admin', label: 'Admin Panel', icon: ShieldCheck, end: false },
  ];

  const handleResend = async () => {
    try {
      await resendVerificationEmail();
      setVerifyMessage('Verification link sent. Check your inbox.');
    } catch {
      setVerifyMessage('Could not send link right now. Try again shortly.');
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 h-16 flex items-center border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            navigate('/');
          }}
          className="shrink-0"
        >
          <BrandLogo size="sm" showSubtitle />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#14532D] text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-0 truncate">{label}</span>
            {to === '/notifications' && unreadUserNotifTotal > 0 && (
              <span
                className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums shrink-0"
                title={`${unreadUserNotifTotal} unread notification(s)`}
              >
                {unreadUserNotifTotal > 99 ? '99+' : unreadUserNotifTotal}
              </span>
            )}
            {to === '/admin' && isAdmin && adminTotalBadge > 0 && (
              <span
                className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums shrink-0"
                title={`${unreadAlerts} alert(s), ${unreadAdminReqs} unread user request(s)`}
              >
                {adminTotalBadge > 99 ? '99+' : adminTotalBadge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 shrink-0 space-y-3">
        <PWAInstallSidebarButton onAction={() => setMobileOpen(false)} />
        {branding?.schoolName && (
          <div className="flex items-center gap-2.5">
            {isValidLogoSrc(branding.logoDataUrl) && (
              <img
                src={branding.logoDataUrl}
                alt={branding.schoolName}
                className="w-8 h-8 rounded object-contain border border-slate-200 bg-white shrink-0"
              />
            )}
            <p className="text-xs font-medium text-slate-700 truncate">{branding.schoolName}</p>
          </div>
        )}
        <div className="text-xs text-slate-600 truncate">
          <p className="font-semibold text-slate-900 truncate">
            {profile?.displayName || user?.displayName || 'Teacher'}
          </p>
          <p className="truncate">{user?.email}</p>
          <p className="mt-0.5 text-slate-500 flex items-center gap-1.5">
            <span>Role: {isAdmin ? 'Admin' : 'User'}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                plan === 'premium'
                  ? 'font-semibold text-slate-900'
                  : plan === 'basic'
                  ? 'font-semibold text-[#14532D]'
                  : 'text-slate-500'
              }
            >
              {plan === 'premium' ? 'Premium' : plan === 'basic' ? 'Basic' : 'Free'}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
        <p className="pt-2 border-t border-slate-100 text-center text-[11px] text-slate-500">
          Made by <span className="font-semibold text-[#14532D]">Abdullah Shahid</span>
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-20">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[82vw] bg-white h-full border-r border-slate-200 z-50">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-10 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate leading-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="hidden sm:block text-xs text-slate-500 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {actions}
            <Link
              to="/notifications"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0"
              aria-label={
                unreadUserNotifTotal > 0
                  ? `Notifications (${unreadUserNotifTotal} unread)`
                  : 'Notifications & Feedback'
              }
              title="Notifications & Feedback"
            >
              <Bell className="w-4 h-4" />
              {unreadUserNotifTotal > 0 && (
                <span className="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums shadow-sm">
                  {unreadUserNotifTotal > 99 ? '99+' : unreadUserNotifTotal}
                </span>
              )}
            </Link>
          </div>
        </header>

        {user && !user.emailVerified && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              Please verify your email address ({user.email}) to unlock full admin permissions.
              {verifyMessage && <span className="ml-2 font-medium">{verifyMessage}</span>}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleResend}
                className="underline font-medium hover:text-amber-950 whitespace-nowrap"
              >
                Resend link
              </button>
              <button
                type="button"
                onClick={() => void refreshUser()}
                className="underline font-medium hover:text-amber-950 whitespace-nowrap"
              >
                Refresh status
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 print-container">{children}</main>
        <footer className="no-print px-4 sm:px-6 lg:px-8 py-3 border-t border-slate-200/80 bg-white/60 text-center text-[11px] text-slate-500">
          Made by <span className="font-semibold text-[#14532D]">Abdullah Shahid</span>
        </footer>
      </div>
    </div>
  );
}
