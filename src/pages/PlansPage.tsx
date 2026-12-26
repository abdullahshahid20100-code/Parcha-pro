import { RefreshCw, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '../components/Layout.tsx';
import { PlansGrid } from '../components/PlansGrid.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { JAZZCASH_NUMBER, PLANS } from '../lib/plans.ts';

export function PlansPage() {
  const { user, plan, quota, schools, activeDevices, refreshUser } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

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
            <p className="font-semibold text-slate-900">How to upgrade your plan via JazzCash?</p>
            <p>
              Click <strong>Basic Plan (Rs 300/month)</strong> or{' '}
              <strong>Premium Plan (Rs 1,500/month)</strong> above to view payment details. Send
              your payment to JazzCash number <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong>{' '}
              and send the payment screenshot on WhatsApp to{' '}
              <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong> along with your
              registered email (<strong className="text-slate-900">{user?.email}</strong>). Once
              activated, click <strong>Refresh Plan</strong> above.
            </p>
          </div>
        </div>
      </div>
    </Layout>
  );
}
