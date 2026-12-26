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
  totalTrialPapers?: number;
  trialDays?: number;
  dailyPaperLimit?: number;
  removesBranding: boolean;
  proTools: boolean;
  features: string[];
}

export const FREE_TRIAL_DAYS = 30;
export const FREE_MAX_PAPERS = 5;
export const BASIC_DAILY_PAPERS = 30;

export const PLANS: Record<UserPlan, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free Plan',
    priceRs: 0,
    priceLabel: 'Rs 0',
    periodLabel: '30 days only',
    summary: 'Try ParchaPro with basic limits for your first 30 days.',
    maxSchools: 1,
    totalTrialPapers: FREE_MAX_PAPERS,
    trialDays: FREE_TRIAL_DAYS,
    removesBranding: false,
    proTools: false,
    features: [
      'Up to 5 papers total (30 days only)',
      'After 30 days, upgrade required',
      '1 School per email account',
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
    summary: 'Ideal for teachers and growing academies printing daily tests.',
    maxSchools: 3,
    dailyPaperLimit: BASIC_DAILY_PAPERS,
    removesBranding: true,
    proTools: true,
    features: [
      '30 papers every day',
      'Up to 3 Schools on 1 email account',
      'ParchaPro watermark & footer removed',
      'Download Paper & Answer Key PDFs',
      'WhatsApp Answer Key share & Live A4 Edit',
      'AI Image-to-Paper question scanner',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium Plan',
    badge: 'All Unlimited',
    priceRs: 500,
    priceLabel: 'Rs 500',
    periodLabel: '/ month',
    summary: 'Full unlimited power for schools, campuses, and academies.',
    maxSchools: Infinity,
    dailyPaperLimit: Infinity,
    removesBranding: true,
    proTools: true,
    features: [
      'Unlimited papers every day',
      'Unlimited Schools on 1 email account',
      'ParchaPro watermark & footer removed',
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

export function resolveUserPlan(
  profile: Pick<UserProfile, 'plan' | 'isPro' | 'role'> | null | undefined,
  isAdmin: boolean
): UserPlan {
  if (isAdmin || profile?.role === 'admin') return 'premium';
  if (profile?.plan === 'premium') return 'premium';
  if (profile?.plan === 'basic') return 'basic';
  if (profile?.isPro) return 'basic';
  return 'free';
}

export interface PaperQuotaStatus {
  allowed: boolean;
  reason?: 'trial-expired' | 'free-limit' | 'daily-limit';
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
  const totalGenerated = usage?.totalGenerated ?? 0;
  const todayKey = todayDateKey();
  const dailyCount = usage?.dailyDate === todayKey ? usage.dailyCount : 0;

  if (plan === 'premium') {
    return {
      allowed: true,
      usedLabel: `${dailyCount} today · Unlimited`,
      remaining: Infinity,
    };
  }

  if (plan === 'basic') {
    const remaining = Math.max(0, BASIC_DAILY_PAPERS - dailyCount);
    if (dailyCount >= BASIC_DAILY_PAPERS) {
      return {
        allowed: false,
        reason: 'daily-limit',
        message: `You have used all ${BASIC_DAILY_PAPERS} papers allowed today on the Basic plan (Rs 300/month). Upgrade to Premium (Rs 500/month) for unlimited daily papers.`,
        usedLabel: `${dailyCount} / ${BASIC_DAILY_PAPERS} today`,
        remaining: 0,
      };
    }
    return {
      allowed: true,
      usedLabel: `${dailyCount} / ${BASIC_DAILY_PAPERS} today`,
      remaining,
    };
  }

  // Free plan: 30 days trial from account creation, max 5 papers total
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
      usedLabel: `Trial ended (${totalGenerated}/${FREE_MAX_PAPERS})`,
      remaining: 0,
      message:
        'Your 30-day Free plan has expired. Upgrade to Basic (Rs 300/month) or Premium (Rs 500/month) to generate papers again.',
    };
  }

  const remaining = Math.max(0, FREE_MAX_PAPERS - totalGenerated);
  if (totalGenerated >= FREE_MAX_PAPERS) {
    return {
      allowed: false,
      reason: 'free-limit',
      trialExpired: false,
      trialDaysLeft,
      usedLabel: `${totalGenerated} / ${FREE_MAX_PAPERS} (${trialDaysLeft}d left)`,
      remaining: 0,
      message:
        'Free plan limit reached (5 papers max). Upgrade to Basic (Rs 300/month for 30/day) or Premium (Rs 500/month unlimited).',
    };
  }

  return {
    allowed: true,
    trialExpired: false,
    trialDaysLeft,
    usedLabel: `${totalGenerated} / ${FREE_MAX_PAPERS} (${trialDaysLeft}d left)`,
    remaining,
  };
}
