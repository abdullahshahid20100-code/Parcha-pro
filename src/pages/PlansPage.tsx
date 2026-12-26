import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '../components/Layout.tsx';
import { PlansGrid } from '../components/PlansGrid.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { PLANS } from '../lib/plans.ts';

export function PlansPage() {
  const { user, plan, quota, schools, refreshUser } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  const activePlan = PLANS[plan];
  const schoolLimitLabel =
    activePlan.maxSchools === Infinity ? 'Unlimited' : String(activePlan.maxSchools);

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
      subtitle="Compare Free, Basic (Rs 300/month), and Premium (Rs 500/month) plans"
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
        <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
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
        </div>

        <PlansGrid currentPlan={plan} />

        <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-600 leading-relaxed space-y-1.5">
          <p className="font-semibold text-slate-900">How to upgrade your plan?</p>
          <p>
            Share your registered email (<strong className="text-slate-900">{user?.email}</strong>)
            with the admin to activate <strong>Basic (Rs 300/month)</strong> or{' '}
            <strong>Premium (Rs 500/month)</strong>. Once activated in the Admin Panel, click{' '}
            <strong>Refresh Plan</strong> above and all limits &amp; features update instantly.
          </p>
        </div>
      </div>
    </Layout>
  );
}
