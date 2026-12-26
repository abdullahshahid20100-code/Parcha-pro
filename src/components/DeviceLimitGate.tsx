import { Laptop, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { PLANS, type PlanDefinition } from '../lib/plans.ts';
import { PaymentModal } from './PaymentModal.tsx';

export function DeviceLimitGate() {
  const { user, plan, activeDevices, recheckDeviceAccess, logout } = useAuth();
  const [checking, setChecking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [paymentPlan, setPaymentPlan] = useState<PlanDefinition | null>(null);

  const planDef = PLANS[plan];
  const maxDevices = planDef.maxDevices;

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await recheckDeviceAccess();
    } finally {
      setChecking(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Device Limit Reached</h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Your <strong>{planDef.name}</strong> allows up to{' '}
              <strong>
                {maxDevices} {maxDevices === 1 ? 'device (1 teacher)' : 'devices (3 teachers)'}
              </strong>{' '}
              logged in on one email account (<strong>{user?.email}</strong>).
            </p>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
          <div className="px-4 py-2 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Currently Active Devices ({activeDevices.length} / {maxDevices})
          </div>
          {activeDevices.map((dev) => (
            <div key={dev.deviceId} className="px-4 py-2.5 flex items-center gap-3 text-xs">
              <Laptop className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-800 truncate">{dev.label}</p>
                {dev.lastActiveAt && typeof dev.lastActiveAt.toDate === 'function' && (
                  <p className="text-[11px] text-slate-500">
                    Last active:{' '}
                    {dev.lastActiveAt.toDate().toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          Please ask a teacher to sign out from one of the active devices above, or upgrade to the{' '}
          <strong>Premium Plan (Rs 1,500/month)</strong> for unlimited devices and teachers on one
          email.
        </p>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => setPaymentPlan(PLANS.premium)}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md transition-colors"
          >
            <span>Upgrade to Premium (Rs 1,500/mo)</span>
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleRecheck()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Check Again</span>
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      <PaymentModal
        plan={paymentPlan}
        userEmail={user?.email}
        onClose={() => setPaymentPlan(null)}
      />
    </div>
  );
}
