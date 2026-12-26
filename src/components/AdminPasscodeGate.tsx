import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Layout } from './Layout.tsx';

interface AdminPasscodeGateProps {
  children: (lockAdmin: () => void) => React.ReactNode;
}

interface StatusResponse {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  unlocked: boolean;
}

export function AdminPasscodeGate({ children }: AdminPasscodeGateProps) {
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const checkStatus = useCallback(async (currentToken: string | null) => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin-status', {
        headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : {},
      });
      if (!res.ok) throw new Error('Could not verify admin panel status.');
      const data = (await res.json()) as StatusResponse;
      setStatus(data);
      if (!data.unlocked && currentToken) {
        setToken(null);
      }
    } catch (err) {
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
    setToken(null);
    setPasscode('');
    setError('');
    setStatus((prev) => (prev ? { ...prev, unlocked: false } : prev));
  }, []);

  if (loading && !status) {
    return (
      <Layout title="Admin Panel" subtitle="Protected area">
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
          <span>Checking admin access...</span>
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
