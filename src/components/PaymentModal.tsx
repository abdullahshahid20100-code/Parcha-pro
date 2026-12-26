import { Check, Copy, MessageCircle, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import {
  buildJazzCashWhatsAppUrl,
  JAZZCASH_NUMBER,
  type PlanDefinition,
} from '../lib/plans.ts';

interface PaymentModalProps {
  plan: PlanDefinition | null;
  userEmail?: string | null;
  onClose: () => void;
}

export function PaymentModal({ plan, userEmail, onClose }: PaymentModalProps) {
  const [copied, setCopied] = useState(false);

  if (!plan) return null;

  const whatsappUrl = buildJazzCashWhatsAppUrl(plan, userEmail);

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(JAZZCASH_NUMBER.replace(/\s+/g, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="jazzcash-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#14532D]">
              JazzCash Payment Instructions
            </p>
            <h2 id="jazzcash-modal-title" className="text-lg font-bold text-slate-900 mt-0.5">
              {plan.name} — {plan.priceLabel}
              <span className="text-xs font-medium text-slate-500 ml-1">{plan.periodLabel}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-md transition-colors"
            aria-label="Close payment modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-md bg-[#14532D] text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-600">
                  JazzCash / WhatsApp Number
                </p>
                <p className="text-xl font-bold tracking-wide text-slate-900 tabular-nums">
                  {JAZZCASH_NUMBER}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyNumber()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#14532D] bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 transition-colors shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
            <p className="font-medium text-slate-900">
              Please send <strong className="text-[#14532D]">{plan.priceLabel}</strong> to the
              JazzCash number above, and send your payment screenshot to the same number on
              WhatsApp (<strong>{JAZZCASH_NUMBER}</strong>) to activate your{' '}
              <strong>{plan.name}</strong>.
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600">
              <li>
                Open your JazzCash app and transfer <strong>{plan.priceLabel}</strong> to{' '}
                <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong>.
              </li>
              <li>Take a clear screenshot of the payment confirmation receipt.</li>
              <li>
                Send the screenshot on WhatsApp to{' '}
                <strong className="text-slate-900">{JAZZCASH_NUMBER}</strong> along with your
                registered email
                {userEmail ? (
                  <>
                    {' '}
                    (<strong className="text-slate-900 break-all">{userEmail}</strong>)
                  </>
                ) : (
                  ' address'
                )}
                .
              </li>
              <li>
                Once verified, your plan will be activated right away.
              </li>
            </ol>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Send Screenshot on WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
