import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  type CustomQuestionType,
  type SchoolBranding,
  type UserDevice,
  type UserPlan,
  type UserProfile,
  type UserUsage,
} from '../types/index.ts';
import {
  deleteUserDevice,
  getSchoolBranding,
  getUserUsage,
  incrementPaperUsage,
  listExtraSchools,
  listQuestionTypes,
  listUserDevices,
  registerOrTouchUserDevice,
} from '../lib/dataService.ts';
import { DEFAULT_QUESTION_TYPES, mergeQuestionTypes } from '../lib/questionTypes.ts';
import { detectDeviceLabel, getOrCreateDeviceId } from '../lib/deviceId.ts';
import { auth, db } from '../lib/firebase.ts';
import {
  evaluatePaperQuota,
  getPlanStatus,
  getTimestampMillis,
  PLANS,
  resolveUserPlan,
  type PaperQuotaStatus,
  type PlanExpiryStatus,
} from '../lib/plans.ts';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  branding: SchoolBranding | null;
  schools: SchoolBranding[];
  activeSchoolKey: string;
  setActiveSchoolKey: (key: string) => void;
  questionTypes: CustomQuestionType[];
  refreshQuestionTypes: () => Promise<void>;
  authReady: boolean;
  isAdmin: boolean;
  plan: UserPlan;
  planStatus: PlanExpiryStatus;
  isPro: boolean;
  usage: UserUsage | null;
  quota: PaperQuotaStatus;
  activeDevices: UserDevice[];
  deviceLimitBlocked: boolean;
  currentDeviceId: string;
  recheckDeviceAccess: () => Promise<void>;
  recordPaperGeneration: () => Promise<UserUsage | null>;
  refreshUsage: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshBranding: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function activeSchoolStorageKey(uid: string): string {
  return `parchapro_active_school_${uid}`;
}

async function syncUserProfile(firebaseUser: User): Promise<{ profile: UserProfile; isAdmin: boolean }> {
  const isBootstrapAdmin =
    firebaseUser.emailVerified &&
    (firebaseUser.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  let hasAdminRecord = false;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
    hasAdminRecord = adminSnap.exists();
  } catch {
    // Non-admins may not have an admin record
  }

  const effectiveAdmin = isBootstrapAdmin || hasAdminRecord;
  const profileRef = doc(db, 'profiles', firebaseUser.uid);

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      const displayName =
        firebaseUser.displayName?.trim() ||
        (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Teacher');
      const role = effectiveAdmin ? 'admin' : 'user';
      const initialPlan: UserPlan = effectiveAdmin ? 'premium' : 'free';
      await setDoc(profileRef, {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: displayName.slice(0, 120),
        role,
        plan: initialPlan,
        isPro: effectiveAdmin,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        profile: {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName,
          role,
          plan: initialPlan,
          isPro: effectiveAdmin,
        },
        isAdmin: effectiveAdmin,
      };
    }

    const data = snap.data() as UserProfile;
    const isRoleAdmin = effectiveAdmin || (data.role === 'admin' && firebaseUser.emailVerified);
    return {
      profile: {
        ...data,
        role: isRoleAdmin ? 'admin' : data.role,
      },
      isAdmin: isRoleAdmin,
    };
  } catch (error) {
    console.error('Profile sync warning:', error);
    return {
      profile: {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || 'Teacher',
        role: effectiveAdmin ? 'admin' : 'user',
        plan: effectiveAdmin ? 'premium' : 'free',
        isPro: effectiveAdmin,
      },
      isAdmin: effectiveAdmin,
    };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [primaryBranding, setPrimaryBranding] = useState<SchoolBranding | null>(null);
  const [extraSchools, setExtraSchools] = useState<SchoolBranding[]>([]);
  const [activeSchoolKey, setActiveSchoolKeyState] = useState<string>('primary');
  const [usage, setUsage] = useState<UserUsage | null>(null);
  const [questionTypes, setQuestionTypes] = useState<CustomQuestionType[]>(DEFAULT_QUESTION_TYPES);
  const [activeDevices, setActiveDevices] = useState<UserDevice[]>([]);
  const [deviceLimitBlocked, setDeviceLimitBlocked] = useState(false);
  const currentDeviceId = useMemo(() => getOrCreateDeviceId(), []);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [expiryTick, setExpiryTick] = useState(0);

  const planStatus = useMemo(() => {
    void expiryTick;
    return getPlanStatus(profile, isAdmin);
  }, [profile, isAdmin, expiryTick]);
  const plan = planStatus.effectivePlan;
  const isPro = plan !== 'free';

  useEffect(() => {
    if (planStatus.isExpired || planStatus.expiresAtMs === null) return;
    const msLeft = planStatus.expiresAtMs - Date.now();
    if (msLeft <= 0) {
      setExpiryTick((t) => t + 1);
      return;
    }
    // Schedule auto-deactivation if expiry is within the next 24 hours
    if (msLeft <= 24 * 60 * 60 * 1000) {
      const timer = window.setTimeout(() => {
        setExpiryTick((t) => t + 1);
      }, msLeft + 500);
      return () => window.clearTimeout(timer);
    }
  }, [planStatus.isExpired, planStatus.expiresAtMs]);

  const schools = useMemo(() => {
    const list: SchoolBranding[] = [];
    if (primaryBranding) {
      list.push({ ...primaryBranding, id: 'primary' });
    }
    extraSchools.forEach((s) => {
      if (s.id) list.push(s);
    });
    return list;
  }, [primaryBranding, extraSchools]);

  const branding = useMemo(() => {
    if (activeSchoolKey === 'primary') return primaryBranding;
    const match = extraSchools.find((s) => s.id === activeSchoolKey);
    return match || primaryBranding;
  }, [activeSchoolKey, primaryBranding, extraSchools]);

  const quota = useMemo(
    () => evaluatePaperQuota(plan, getTimestampMillis(profile?.createdAt), usage),
    [plan, profile?.createdAt, usage]
  );

  const setActiveSchoolKey = useCallback(
    (key: string) => {
      setActiveSchoolKeyState(key);
      if (user) {
        try {
          window.localStorage.setItem(activeSchoolStorageKey(user.uid), key);
        } catch {
          // ignore storage errors
        }
      }
    },
    [user]
  );

  const loadSchoolsForUser = useCallback(async (uid: string) => {
    try {
      const [primary, extras] = await Promise.all([
        getSchoolBranding(uid),
        listExtraSchools(uid).catch(() => [] as SchoolBranding[]),
      ]);
      setPrimaryBranding(primary);
      setExtraSchools(extras);
      try {
        const savedKey = window.localStorage.getItem(activeSchoolStorageKey(uid)) || 'primary';
        if (savedKey === 'primary' || extras.some((e) => e.id === savedKey)) {
          setActiveSchoolKeyState(savedKey);
        } else {
          setActiveSchoolKeyState('primary');
        }
      } catch {
        setActiveSchoolKeyState('primary');
      }
    } catch {
      setPrimaryBranding(null);
      setExtraSchools([]);
      setActiveSchoolKeyState('primary');
    }
  }, []);

  const loadUsageForUser = useCallback(async (uid: string) => {
    try {
      const u = await getUserUsage(uid);
      setUsage(u);
    } catch {
      setUsage(null);
    }
  }, []);

  const refreshQuestionTypes = useCallback(async () => {
    try {
      const docs = await listQuestionTypes(false);
      setQuestionTypes(mergeQuestionTypes(docs));
    } catch {
      setQuestionTypes(DEFAULT_QUESTION_TYPES);
    }
  }, []);

  const syncDeviceAccess = useCallback(
    async (uid: string, resolvedPlan: UserPlan, isAdminUser: boolean) => {
      try {
        const label = detectDeviceLabel();
        const existingDevices = await listUserDevices(uid).catch(() => [] as UserDevice[]);
        const alreadyRegistered = existingDevices.some((d) => d.deviceId === currentDeviceId);
        const maxDevices = isAdminUser ? Infinity : PLANS[resolvedPlan].maxDevices;

        if (!alreadyRegistered && maxDevices !== Infinity && existingDevices.length >= maxDevices) {
          setActiveDevices(existingDevices);
          setDeviceLimitBlocked(true);
          return;
        }

        await registerOrTouchUserDevice(uid, currentDeviceId, label);
        const refreshed = await listUserDevices(uid).catch(() => existingDevices);
        setActiveDevices(refreshed);
        setDeviceLimitBlocked(false);
      } catch (err) {
        console.warn('Device session sync skipped:', err);
        setDeviceLimitBlocked(false);
      }
    },
    [currentDeviceId]
  );

  const hydrateUser = useCallback(
    async (firebaseUser: User | null) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setProfile(null);
        setPrimaryBranding(null);
        setExtraSchools([]);
        setActiveSchoolKeyState('primary');
        setUsage(null);
        setQuestionTypes(DEFAULT_QUESTION_TYPES);
        setActiveDevices([]);
        setDeviceLimitBlocked(false);
        setIsAdmin(false);
        return;
      }

      const synced = await syncUserProfile(firebaseUser);
      setProfile(synced.profile);
      setIsAdmin(synced.isAdmin);
      const resolvedPlan = resolveUserPlan(synced.profile, synced.isAdmin);

      await Promise.all([
        loadSchoolsForUser(firebaseUser.uid),
        loadUsageForUser(firebaseUser.uid),
        refreshQuestionTypes(),
        syncDeviceAccess(firebaseUser.uid, resolvedPlan, synced.isAdmin),
      ]);
    },
    [loadSchoolsForUser, loadUsageForUser, refreshQuestionTypes, syncDeviceAccess]
  );

  const recheckDeviceAccess = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await hydrateUser(auth.currentUser);
  }, [hydrateUser]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        await hydrateUser(firebaseUser);
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [hydrateUser]);

  const recordPaperGeneration = useCallback(async (): Promise<UserUsage | null> => {
    if (!auth.currentUser) return null;
    try {
      const next = await incrementPaperUsage(auth.currentUser.uid);
      setUsage(next);
      return next;
    } catch (err) {
      console.warn('Could not update paper usage counter:', err);
      return null;
    }
  }, []);

  const refreshUsage = useCallback(async () => {
    if (auth.currentUser) {
      await loadUsageForUser(auth.currentUser.uid);
    }
  }, [loadUsageForUser]);

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email dispatch is best-effort if rate-limited
    }
    await hydrateUser(cred.user);
  };

  const signInWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshUser = async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await hydrateUser(auth.currentUser);
    }
  };

  const refreshBranding = async () => {
    if (auth.currentUser) {
      await loadSchoolsForUser(auth.currentUser.uid);
    }
  };

  const logout = async () => {
    const uid = auth.currentUser?.uid;
    if (uid) {
      try {
        await deleteUserDevice(uid, currentDeviceId);
      } catch {
        // Non-fatal: still allow user to sign out cleanly
      }
    }
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        branding,
        schools,
        activeSchoolKey,
        setActiveSchoolKey,
        questionTypes,
        refreshQuestionTypes,
        authReady,
        isAdmin,
        plan,
        planStatus,
        isPro,
        usage,
        quota,
        activeDevices,
        deviceLimitBlocked,
        currentDeviceId,
        recheckDeviceAccess,
        recordPaperGeneration,
        refreshUsage,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        resetPassword,
        resendVerificationEmail,
        refreshUser,
        refreshBranding,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
