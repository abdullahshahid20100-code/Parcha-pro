import type { UserPlan, UserProfile, UserUsage } from '../types/index.ts';

export interface PlanDefinition {
  id: UserPlan;
  name: string;
  badge?: string;
  priceRs: number;
  priceLabel: string;
  periodLabel: string;
  summary: string;
  maxSchools: number;
  maxDevices: number;
  totalTrialPapers?: number;
  trialDays?: number;
  dailyPaperLimit?: number;
  monthlyPaperLimit?: number;
  removesBranding: boolean;
  proTools: boolean;
  canDownloadNotes: boolean;
  features: string[];
}

export const FREE_TRIAL_DAYS = 30;
export const FREE_DAILY_PAPERS = 5;
export const FREE_MAX_PAPERS = FREE_DAILY_PAPERS;
export const BASIC_MONTHLY_PAPERS = 60;
export const PLAN_DURATION_DAYS = 30;
export const PLAN_DURATION_MS = PLAN_DURATION_DAYS * 24 * 60 * 60 * 1000;

export const FREE_MAX_DEVICES = 1;
export const BASIC_MAX_DEVICES = 3;
export const PREMIUM_MAX_DEVICES = Infinity;

export const JAZZCASH_NUMBER = '0336 4408173';
export const JAZZCASH_WHATSAPP_DIGITS = '923364408173';

export function buildJazzCashWhatsAppUrl(planDef: PlanDefinition, userEmail?: string | null): string {
  const emailLine = userEmail ? `\nRegistered Email: ${userEmail}` : '';
  const text = `Assalam-o-Alaikum, I have sent ${planDef.priceLabel} via JazzCash (${JAZZCASH_NUMBER}) to activate the ${planDef.name} (${planDef.priceLabel}/month) on ParchaPro.${emailLine}\nPlease find the payment screenshot attached.`;
  return `https://wa.me/${JAZZCASH_WHATSAPP_DIGITS}?text=${encodeURIComponent(text)}`;
}

export const PLANS: Record<UserPlan, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free Plan',
    priceRs: 0,
    priceLabel: 'Rs 0',
    periodLabel: '30 days only',
    summary: '5 papers daily for 30 days. After 30 days, buy a plan to continue.',
    maxSchools: 1,
    maxDevices: FREE_MAX_DEVICES,
    dailyPaperLimit: FREE_DAILY_PAPERS,
    trialDays: FREE_TRIAL_DAYS,
    removesBranding: false,
    proTools: false,
    canDownloadNotes: false,
    features: [
      '5 papers every day (for 30 days)',
      'After 30 days, buy a plan to continue',
      '1 School per email account',
      '1 device (teacher) login',
      'Read shared chapter notes online (no PDF download)',
      'ParchaPro watermark & footer included',
      'Direct browser A4 print',
    ],
  },
  basic: {
    id: 'basic',
    name: 'Basic Plan',
    badge: 'Popular',
    priceRs: 300,
    priceLabel: 'Rs 300',
    periodLabel: '/ month',
    summary: 'Ideal for teachers and growing academies creating monthly tests.',
    maxSchools: 3,
    maxDevices: BASIC_MAX_DEVICES,
    monthlyPaperLimit: BASIC_MONTHLY_PAPERS,
    removesBranding: true,
    proTools: true,
    canDownloadNotes: true,
    features: [
      '60 papers every month',
      'Up to 3 devices (3 teachers) on 1 email',
      'Up to 3 Schools on 1 email account',
      'ParchaPro watermark & footer removed (papers)',
      'Read & download ParchaPro Notes A4 PDFs',
      'Download Paper & Answer Key PDFs',
      'WhatsApp Answer Key share & Live A4 Edit',
      'AI Image-to-Paper question scanner',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium Plan',
    badge: 'All Unlimited',
    priceRs: 1500,
    priceLabel: 'Rs 1,500',
    periodLabel: '/ month',
    summary: 'Full unlimited power for schools, campuses, and academies.',
    maxSchools: Infinity,
    maxDevices: PREMIUM_MAX_DEVICES,
    monthlyPaperLimit: Infinity,
    removesBranding: true,
    proTools: true,
    canDownloadNotes: true,
    features: [
      'Unlimited papers every month',
      'Unlimited devices (teachers) on 1 email',
      'Unlimited Schools on 1 email account',
      'ParchaPro watermark & footer removed (papers)',
      'Read & download ParchaPro Notes A4 PDFs',
      'Download Paper & Answer Key PDFs',
      'WhatsApp Answer Key share & Live A4 Edit',
      'AI Image-to-Paper question scanner',
    ],
  },
};

export const PLAN_LIST: PlanDefinition[] = [PLANS.free, PLANS.basic, PLANS.premium];

export function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export interface PlanExpiryStatus {
  effectivePlan: UserPlan;
  rawPlan: UserPlan;
  isExpired: boolean;
  expiresAtMs: number | null;
  daysLeft: number | null;
  label: string;
}

export function formatExpiryDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getPlanStatus(
  profile: Pick<UserProfile, 'plan' | 'isPro' | 'role' | 'planUpdatedAt' | 'planExpiresAt'> | null | undefined,
  isAdmin: boolean,
  nowMs: number = Date.now()
): PlanExpiryStatus {
  if (isAdmin || profile?.role === 'admin') {
    return {
      effectivePlan: 'premium',
      rawPlan: 'premium',
      isExpired: false,
      expiresAtMs: null,
      daysLeft: null,
      label: 'Admin (Unlimited)',
    };
  }

  const rawPlan: UserPlan =
    profile?.plan === 'premium'
      ? 'premium'
      : profile?.plan === 'basic'
      ? 'basic'
      : profile?.isPro
      ? 'basic'
      : 'free';

  if (rawPlan === 'free') {
    return {
      effectivePlan: 'free',
      rawPlan: 'free',
      isExpired: false,
      expiresAtMs: null,
      daysLeft: null,
      label: 'Free (30-Day Trial)',
    };
  }

  const explicitExpiryMs = getTimestampMillis(profile?.planExpiresAt);
  const activatedAtMs = getTimestampMillis(profile?.planUpdatedAt);
  const expiresAtMs =
    explicitExpiryMs !== null
      ? explicitExpiryMs
      : activatedAtMs !== null
      ? activatedAtMs + PLAN_DURATION_MS
      : null;

  if (expiresAtMs === null) {
    return {
      effectivePlan: rawPlan,
      rawPlan,
      isExpired: false,
      expiresAtMs: null,
      daysLeft: null,
      label: 'Active',
    };
  }

  const remainingMs = expiresAtMs - nowMs;
  if (remainingMs <= 0) {
    const expiredDays = Math.floor(Math.abs(remainingMs) / (24 * 60 * 60 * 1000));
    const dateStr = formatExpiryDate(expiresAtMs);
    return {
      effectivePlan: 'free',
      rawPlan,
      isExpired: true,
      expiresAtMs,
      daysLeft: 0,
      label: expiredDays === 0 ? `Expired today (${dateStr})` : `Expired ${expiredDays}d ago (${dateStr})`,
    };
  }

  const daysLeft = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  return {
    effectivePlan: rawPlan,
    rawPlan,
    isExpired: false,
    expiresAtMs,
    daysLeft,
    label: `${daysLeft}d left · ${formatExpiryDate(expiresAtMs)}`,
  };
}

export function resolveUserPlan(
  profile: Pick<UserProfile, 'plan' | 'isPro' | 'role' | 'planUpdatedAt' | 'planExpiresAt'> | null | undefined,
  isAdmin: boolean,
  nowMs: number = Date.now()
): UserPlan {
  return getPlanStatus(profile, isAdmin, nowMs).effectivePlan;
}

export interface PaperQuotaStatus {
  allowed: boolean;
  reason?: 'trial-expired' | 'daily-limit' | 'free-limit' | 'monthly-limit';
  message?: string;
  usedLabel: string;
  remaining: number;
  trialDaysLeft?: number;
  trialExpired?: boolean;
}

export function getTimestampMillis(value?: { toMillis?: () => number } | null): number | null {
  if (value && typeof value.toMillis === 'function') {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function evaluatePaperQuota(
  plan: UserPlan,
  profileCreatedAtMs: number | null,
  usage: UserUsage | null
): PaperQuotaStatus {
  const monthKey = currentMonthKey();
  const monthlyCount = usage?.monthlyKey === monthKey ? (usage.monthlyCount ?? 0) : 0;
  const todayKey = todayDateKey();
  const dailyCount = usage?.dailyDate === todayKey ? (usage.dailyCount ?? 0) : 0;

  if (plan === 'premium') {
    return {
      allowed: true,
      usedLabel: `${monthlyCount} this month · Unlimited`,
      remaining: Infinity,
    };
  }

  if (plan === 'basic') {
    const remaining = Math.max(0, BASIC_MONTHLY_PAPERS - monthlyCount);
    if (monthlyCount >= BASIC_MONTHLY_PAPERS) {
      return {
        allowed: false,
        reason: 'monthly-limit',
        message: `You have used all ${BASIC_MONTHLY_PAPERS} papers allowed this month on the Basic Plan (Rs 300/month). Upgrade to Premium (Rs 1,500/month) for unlimited monthly papers.`,
        usedLabel: `${monthlyCount} / ${BASIC_MONTHLY_PAPERS} this month`,
        remaining: 0,
      };
    }
    return {
      allowed: true,
      usedLabel: `${monthlyCount} / ${BASIC_MONTHLY_PAPERS} this month`,
      remaining,
    };
  }

  // Free plan: 30 days trial from account creation, max 5 papers daily
  const startMs = profileCreatedAtMs ?? Date.now();
  const elapsedDays = Math.floor(Math.max(0, Date.now() - startMs) / (24 * 60 * 60 * 1000));
  const trialDaysLeft = Math.max(0, FREE_TRIAL_DAYS - elapsedDays);
  const trialExpired = elapsedDays >= FREE_TRIAL_DAYS;

  if (trialExpired) {
    return {
      allowed: false,
      reason: 'trial-expired',
      trialExpired: true,
      trialDaysLeft: 0,
      usedLabel: `Trial ended (${FREE_TRIAL_DAYS}d over)`,
      remaining: 0,
      message:
        'Your 30-day Free trial has ended. Paper generation is now locked. Please buy a plan (Basic Rs 300/month or Premium Rs 1,500/month) to continue generating papers.',
    };
  }

  const remaining = Math.max(0, FREE_DAILY_PAPERS - dailyCount);
  if (dailyCount >= FREE_DAILY_PAPERS) {
    return {
      allowed: false,
      reason: 'daily-limit',
      trialExpired: false,
      trialDaysLeft,
      usedLabel: `${dailyCount} / ${FREE_DAILY_PAPERS} today (${trialDaysLeft}d left)`,
      remaining: 0,
      message:
        'Free plan daily limit reached (5 papers/day). You can generate 5 more papers tomorrow, or buy Basic (Rs 300/month for 60/month) or Premium (Rs 1,500/month unlimited).',
    };
  }

  return {
    allowed: true,
    trialExpired: false,
    trialDaysLeft,
    usedLabel: `${dailyCount} / ${FREE_DAILY_PAPERS} today (${trialDaysLeft}d left)`,
    remaining,
  };
}
