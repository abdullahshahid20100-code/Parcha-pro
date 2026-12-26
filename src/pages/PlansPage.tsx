import { AlertTriangle, RefreshCw, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '../components/Layout.tsx';
import { PaymentModal } from '../components/PaymentModal.tsx';
import { PlansGrid } from '../components/PlansGrid.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatExpiryDate, JAZZCASH_NUMBER, PLANS, type PlanDefinition } from '../lib/plans.ts';

export function PlansPage() {
  const { user, plan, planStatus, quota, schools, activeDevices, refreshUser } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [renewPlan, setRenewPlan] = useState<PlanDefinition | null>(null);

  const activePlan = PLANS[plan];
  const schoolLimitLabel =
    activePlan.maxSchools === Infinity ? 'Unlimited' : String(activePlan.maxSchools);
  const deviceLimitLabel =
    activePlan.maxDevices === Infinity ? 'Unlimited' : String(activePlan.maxDevices);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshUser();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Layout
      title="Plans & Pricing"
      subtitle="Compare Free, Basic (Rs 300/month), and Premium (Rs 1,500/month) plans"
      actions={
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void handleRefresh()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Plan</span>
        </button>
      }
    >
      <div className="max-w-6xl space-y-6">
        {planStatus.isExpired && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <div>
                <p className="font-semibold text-red-900">
                  Your {PLANS[planStatus.rawPlan].name} has expired
                </p>
                <p className="mt-0.5">
                  Your 1-month plan expired on{' '}
                  <strong>
                    {planStatus.expiresAtMs ? formatExpiryDate(planStatus.expiresAtMs) : '—'}
                  </strong>{' '}
                  and was automatically downgraded to Free. Renew via JazzCash ({JAZZCASH_NUMBER})
                  to restore your limits and remove ParchaPro branding.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRenewPlan(PLANS[planStatus.rawPlan])}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap"
            >
              Renew {PLANS[planStatus.rawPlan].name}
            </button>
          </div>
        )}

        {/* Current Status Strip */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Active Plan
            </p>
            <p className="mt-1 text-lg font-bold text-[#14532D]">
              {activePlan.name} ({activePlan.priceLabel}
              {plan === 'free' ? '' : ' / mo'})
            </p>
            {plan !== 'free' && planStatus.expiresAtMs && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Expires {formatExpiryDate(planStatus.expiresAtMs)} ({planStatus.daysLeft}d left)
              </p>
            )}
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Paper Usage
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {quota.usedLabel}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Schools on Account
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {schools.length} / {schoolLimitLabel}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Active Devices
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {activeDevices.length} / {deviceLimitLabel}
            </p>
          </div>
        </div>

        <PlansGrid currentPlan={plan} />

        <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-600 leading-relaxed flex items-start gap-3">
          <div className="w-8 h-8 rounded-md bg-emerald-50 border border-emerald-200 text-[#14532D] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-900">How to upgrade or renew via JazzCash?</p>
            <p>
              Every paid plan is valid for <strong>30 days (1 month)</strong> and automatically
              deactivates after 1 month unless renewed. Click{' '}
              <strong>Basic Plan (Rs 300/month)</strong> or{' '}
              <strong>Premium Plan (Rs 1,500/month)</strong> above, send your payment to JazzCash{' '}
              <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong>, and send the
              screenshot on WhatsApp to <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong>{' '}
              with your registered email (<strong className="text-slate-900">{user?.email}</strong>).
            </p>
          </div>
        </div>
      </div>

      <PaymentModal
        plan={renewPlan}
        userEmail={user?.email}
        onClose={() => setRenewPlan(null)}
      />
    </Layout>
  );
}
