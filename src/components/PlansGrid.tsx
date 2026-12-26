import { Check } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.tsx';
import { PLAN_LIST, type PlanDefinition } from '../lib/plans.ts';
import type { UserPlan } from '../types/index.ts';
import { PaymentModal } from './PaymentModal.tsx';

interface PlansGridProps {
  currentPlan?: UserPlan;
  showActions?: boolean;
  ctaTo?: string;
}

export function PlansGrid({ currentPlan, showActions = true, ctaTo }: PlansGridProps) {
  const { user } = useAuth();
  const [selectedPlan, setSelectedPlan] = useState<PlanDefinition | null>(null);

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
        {PLAN_LIST.map((planDef) => {
          const isCurrent = currentPlan === planDef.id;
          const isFeatured = planDef.id === 'basic';
          const isPremium = planDef.id === 'premium';
          const isPaid = planDef.priceRs > 0;

          return (
            <div
              key={planDef.id}
              onClick={() => {
                if (isPaid && !isCurrent) {
                  setSelectedPlan(planDef);
                }
              }}
              className={`relative flex flex-col rounded-lg p-6 border bg-white transition-shadow ${
                isPaid && !isCurrent ? 'cursor-pointer hover:shadow-md' : ''
              } ${
                isFeatured
                  ? 'border-[#14532D] ring-1 ring-[#14532D]/20'
                  : isPremium
                  ? 'border-slate-900'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{planDef.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">{planDef.summary}</p>
                </div>
                {isCurrent ? (
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-emerald-50 text-[#14532D] border border-emerald-200">
                    Active
                  </span>
                ) : planDef.badge ? (
                  <span
                    className={`shrink-0 text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded ${
                      isFeatured ? 'bg-[#14532D] text-white' : 'bg-slate-900 text-white'
                    }`}
                  >
                    {planDef.badge}
                  </span>
                ) : null}
              </div>

              <div className="mt-5 pb-5 border-b border-slate-200 flex items-baseline gap-1.5">
                <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {planDef.priceLabel}
                </span>
                <span className="text-xs font-medium text-slate-500">{planDef.periodLabel}</span>
              </div>

              <ul className="mt-5 space-y-2.5 text-xs text-slate-700 flex-1">
                {planDef.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        planDef.id === 'free' ? 'text-slate-500' : 'text-[#14532D]'
                      }`}
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              {showActions && (
                <div className="mt-6 pt-4 border-t border-slate-100">
                  {isCurrent ? (
                    <div className="w-full text-center px-4 py-2.5 text-xs font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md">
                      Current Plan
                    </div>
                  ) : isPaid ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPlan(planDef);
                      }}
                      className={`w-full text-center px-4 py-2.5 text-xs font-semibold rounded-md transition-colors ${
                        isFeatured
                          ? 'bg-[#14532D] text-white hover:bg-[#166534]'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      Get {planDef.name} — JazzCash
                    </button>
                  ) : ctaTo ? (
                    <Link
                      to={ctaTo}
                      onClick={(e) => e.stopPropagation()}
                      className="block w-full text-center px-4 py-2.5 text-xs font-semibold rounded-md transition-colors bg-slate-100 text-slate-800 hover:bg-slate-200"
                    >
                      Start Free Trial
                    </Link>
                  ) : (
                    <div className="w-full text-center px-4 py-2.5 text-xs font-medium rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                      Included by default
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <PaymentModal
        plan={selectedPlan}
        userEmail={user?.email}
        onClose={() => setSelectedPlan(null)}
      />
    </>
  );
}
