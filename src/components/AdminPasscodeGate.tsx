import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Lock, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { BOOTSTRAP_ADMIN_EMAIL } from '../types/index.ts';
import { Layout } from './Layout.tsx';

interface AdminPasscodeGateProps {
  children: (lockAdmin: () => void) => React.ReactNode;
}

interface StatusResponse {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  unlocked: boolean;
}

type GateMode = 'checking' | 'server' | 'firebase-admin';

export function AdminPasscodeGate({ children }: AdminPasscodeGateProps) {
  const { user, isAdmin, resendVerificationEmail, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [gateMode, setGateMode] = useState<GateMode>('checking');
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [verifyingAction, setVerifyingAction] = useState(false);

  const checkStatus = useCallback(async (currentToken: string | null) => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin-status', {
        headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : {},
      });

      const contentType = res.headers.get('content-type') || '';
      // Static hosts (e.g., Netlify) do not run server.ts and return 404 or index.html
      if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
        setGateMode('firebase-admin');
        setStatus(null);
        setError('');
        return;
      }

      if (!res.ok) {
        setGateMode('server');
        throw new Error('Could not verify admin panel status.');
      }

      const data = (await res.json()) as Partial<StatusResponse>;
      if (typeof data.configured !== 'boolean' || typeof data.unlocked !== 'boolean') {
        setGateMode('firebase-admin');
        setStatus(null);
        setError('');
        return;
      }

      setGateMode('server');
      const validStatus: StatusResponse = {
        configured: data.configured,
        source: data.source === 'env' || data.source === 'claimed' ? data.source : 'none',
        unlocked: data.unlocked,
      };
      setStatus(validStatus);
      if (!validStatus.unlocked && currentToken) {
        setToken(null);
      }
    } catch (err) {
      setGateMode('server');
      setError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus(token);
  }, [checkStatus, token]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (passcode.trim().length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setGateMode('firebase-admin');
        return;
      }
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Could not set admin password.');
      }
      setPasscode('');
      setConfirmPasscode('');
      setToken(data.token);
      setStatus({ configured: true, source: 'claimed', unlocked: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set admin password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!passcode.trim()) {
      setError('Please enter the admin password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin-unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setGateMode('firebase-admin');
        return;
      }
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Incorrect admin password.');
      }
      setPasscode('');
      setToken(data.token);
      setStatus((prev) => ({
        configured: true,
        source: prev?.source || 'env',
        unlocked: true,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect admin password.');
    } finally {
      setSubmitting(false);
    }
  };

  const lockAdmin = useCallback(() => {
    if (gateMode === 'firebase-admin') {
      navigate('/dashboard');
      return;
    }
    setToken(null);
    setPasscode('');
    setError('');
    setStatus((prev) => (prev ? { ...prev, unlocked: false } : prev));
  }, [gateMode, navigate]);

  const handleResendVerification = async () => {
    setError('');
    setInfoMessage('');
    setVerifyingAction(true);
    try {
      await resendVerificationEmail();
      setInfoMessage('Verification email sent. Please check your inbox and spam folder.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setVerifyingAction(false);
    }
  };

  const handleCheckVerification = async () => {
    setError('');
    setInfoMessage('');
    setVerifyingAction(true);
    try {
      await refreshUser();
      setInfoMessage('Account status refreshed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh account status.');
    } finally {
      setVerifyingAction(false);
    }
  };

  if (loading && gateMode === 'checking') {
    return (
      <Layout title="Admin Panel" subtitle="Protected area">
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
          <span>Checking admin access...</span>
        </div>
      </Layout>
    );
  }

  // Static hosting (e.g., Netlify): rely on verified Firebase Auth & Firestore admin rules
  if (gateMode === 'firebase-admin') {
    if (isAdmin) {
      return <>{children(lockAdmin)}</>;
    }

    const isUnverifiedAdminEmail =
      Boolean(user) &&
      !user?.emailVerified &&
      (user?.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

    if (isUnverifiedAdminEmail) {
      return (
        <Layout title="Admin Panel" subtitle="Email verification required">
          <div className="max-w-md mx-auto mt-8 bg-white border border-slate-200 rounded-lg p-7 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Verify Your Admin Email</h2>
                <p className="text-xs text-slate-500">
                  Signed in as {user?.email}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Your account matches the admin email, but please verify your email address once so
              secure admin database permissions can unlock automatically.
            </p>

            {error && (
              <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
                {error}
              </div>
            )}
            {infoMessage && (
              <div className="px-3.5 py-2.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
                {infoMessage}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={verifyingAction}
                onClick={() => void handleCheckVerification()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${verifyingAction ? 'animate-spin' : ''}`} />
                <span>I&apos;ve Verified — Open Admin Panel</span>
              </button>
              <button
                type="button"
                disabled={verifyingAction}
                onClick={() => void handleResendVerification()}
                className="w-full px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60"
              >
                Resend Verification Email
              </button>
            </div>
          </div>
        </Layout>
      );
    }

    return (
      <Layout title="Admin Panel" subtitle="Authorized admin accounts only">
        <div className="max-w-md mx-auto mt-8 bg-white border border-slate-200 rounded-lg p-7 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-red-50 text-red-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Admin Access Required</h2>
              <p className="text-xs text-slate-500">
                Signed in as {user?.email || 'unknown account'}
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            This live deployment uses verified account security to protect the Admin Panel. Please
            sign in with your verified Admin Google or email account to manage curriculum, questions,
            and users.
          </p>

          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534]"
          >
            Back to Paper Generator
          </button>
        </div>
      </Layout>
    );
  }

  if (status?.unlocked && token) {
    return <>{children(lockAdmin)}</>;
  }

  const needsSetup = status && !status.configured;

  return (
    <Layout
      title="Admin Panel"
      subtitle={
        needsSetup
          ? 'Set an admin panel password to protect curriculum and question bank management'
          : 'Enter the admin panel password to continue'
      }
    >
      <div className="max-w-md mx-auto mt-8 bg-white border border-slate-200 rounded-lg p-7 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-md bg-emerald-50 text-[#14532D] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {needsSetup ? 'Set Admin Password' : 'Admin Panel Locked'}
            </h2>
            <p className="text-xs text-slate-500">
              {needsSetup
                ? 'First-time setup — choose the password required to open the admin panel.'
                : 'This password is verified securely on the server.'}
            </p>
          </div>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}

        <form onSubmit={needsSetup ? handleSetup : handleUnlock} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="admin-pass">
              {needsSetup ? 'New Admin Password' : 'Admin Password'}
            </label>
            <input
              id="admin-pass"
              type="password"
              required
              autoFocus
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
            />
          </div>

          {needsSetup && (
            <div>
              <label
                className="block text-xs font-medium text-slate-700 mb-1.5"
                htmlFor="admin-pass-confirm"
              >
                Confirm Password
              </label>
              <input
                id="admin-pass-confirm"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-60"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{needsSetup ? 'Save & Open Admin Panel' : 'Unlock Admin Panel'}</span>
          </button>
        </form>
      </div>
    </Layout>
  );
}
