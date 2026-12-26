import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
import { BOOTSTRAP_ADMIN_EMAIL, type SchoolBranding, type UserProfile } from '../types/index.ts';
import { getSchoolBranding } from '../lib/dataService.ts';
import { auth, db } from '../lib/firebase.ts';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  branding: SchoolBranding | null;
  authReady: boolean;
  isAdmin: boolean;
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
      await setDoc(profileRef, {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: displayName.slice(0, 120),
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        profile: {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName,
          role,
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
      },
      isAdmin: effectiveAdmin,
    };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [branding, setBranding] = useState<SchoolBranding | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);

  const hydrateUser = useCallback(async (firebaseUser: User | null) => {
    setUser(firebaseUser);
    if (!firebaseUser) {
      setProfile(null);
      setBranding(null);
      setIsAdmin(false);
      return;
    }

    const synced = await syncUserProfile(firebaseUser);
    setProfile(synced.profile);
    setIsAdmin(synced.isAdmin);

    try {
      const b = await getSchoolBranding(firebaseUser.uid);
      setBranding(b);
    } catch {
      setBranding(null);
    }
  }, []);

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
      try {
        const b = await getSchoolBranding(auth.currentUser.uid);
        setBranding(b);
      } catch {
        setBranding(null);
      }
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        branding,
        authReady,
        isAdmin,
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
