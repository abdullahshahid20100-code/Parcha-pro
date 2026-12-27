import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'parchapro_pwa_prompt_dismissed';

// Capture beforeinstallprompt as early as possible before React mounts
let earlyDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptSubscribers = new Set<(event: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    earlyDeferredPrompt = e as BeforeInstallPromptEvent;
    promptSubscribers.forEach((cb) => cb(earlyDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    earlyDeferredPrompt = null;
    promptSubscribers.forEach((cb) => cb(null));
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    nav.standalone === true
  );
}

function detectIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function detectPlatform() {
  if (typeof window === 'undefined') {
    return { isIOS: false, isAndroid: false };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(ua);
  return { isIOS, isAndroid };
}

function waitForDeferredPrompt(timeoutMs: number): Promise<BeforeInstallPromptEvent | null> {
  if (earlyDeferredPrompt) {
    return Promise.resolve(earlyDeferredPrompt);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (evt: BeforeInstallPromptEvent | null) => {
      if (settled) return;
      settled = true;
      promptSubscribers.delete(onEvent);
      window.clearTimeout(timer);
      resolve(evt);
    };
    const onEvent = (evt: BeforeInstallPromptEvent | null) => {
      if (evt) finish(evt);
    };
    promptSubscribers.add(onEvent);
    const timer = window.setTimeout(() => finish(earlyDeferredPrompt), timeoutMs);
  });
}

interface PWAContextValue {
  isInstallable: boolean;
  isInstalled: boolean;
  isInIframe: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isPrompting: boolean;
  launchPromptDismissed: boolean;
  installSuccessToast: boolean;
  installHintToast: string | null;
  triggerInstall: () => Promise<boolean>;
  dismissLaunchPrompt: () => void;
  clearInstallHintToast: () => void;
}

const PWAContext = createContext<PWAContextValue | null>(null);

export function PWAProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => earlyDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [isInIframe] = useState<boolean>(() => detectIframe());
  const [{ isIOS, isAndroid }] = useState(() => detectPlatform());
  const [isPrompting, setIsPrompting] = useState(false);
  const [launchPromptDismissed, setLaunchPromptDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [installSuccessToast, setInstallSuccessToast] = useState(false);
  const [installHintToast, setInstallHintToast] = useState<string | null>(null);

  useEffect(() => {
    const subscriber = (evt: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(evt);
    };
    promptSubscribers.add(subscriber);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => {
      setIsInstalled(detectStandalone());
    };

    const handleInstalled = () => {
      earlyDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      setInstallHintToast(null);
      setInstallSuccessToast(true);
      window.setTimeout(() => setInstallSuccessToast(false), 4500);
    };

    mediaQuery.addEventListener?.('change', handleDisplayChange);
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      promptSubscribers.delete(subscriber);
      mediaQuery.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const showHint = useCallback((msg: string) => {
    setInstallHintToast(msg);
    window.setTimeout(() => {
      setInstallHintToast((current) => (current === msg ? null : current));
    }, 5500);
  }, []);

  const dismissLaunchPrompt = useCallback(() => {
    setLaunchPromptDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore storage failure
    }
  }, []);

  const clearInstallHintToast = useCallback(() => setInstallHintToast(null), []);

  const triggerInstall = useCallback(async (): Promise<boolean> => {
    if (isPrompting) return false;
    setIsPrompting(true);
    try {
      let promptEvent = deferredPrompt || earlyDeferredPrompt;
      if (!promptEvent && !isIOS && !isInIframe) {
        promptEvent = await waitForDeferredPrompt(1400);
      }

      if (promptEvent) {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          earlyDeferredPrompt = null;
          setDeferredPrompt(null);
          setIsInstalled(true);
          dismissLaunchPrompt();
          return true;
        }
        return false;
      }

      if (isInIframe) {
        showHint('Preview window ke andar browser direct install block karta hai — live link Chrome mein open karke Download App click karein.');
      } else if (isIOS) {
        showHint('iPhone/iPad: Safari Share button (↑) → Add to Home Screen tap karein.');
      } else if (isAndroid) {
        showHint('Chrome menu (⋮) → Install app / Add to Home screen tap karein.');
      } else {
        showHint('Address bar ke Install icon ya Chrome menu (⋮) → Install ParchaPro click karein.');
      }
      return false;
    } catch {
      showHint('Browser menu (⋮) → Install app se install karein.');
      return false;
    } finally {
      setIsPrompting(false);
    }
  }, [deferredPrompt, dismissLaunchPrompt, isAndroid, isIOS, isInIframe, isPrompting, showHint]);

  return (
    <PWAContext.Provider
      value={{
        isInstallable: !!deferredPrompt,
        isInstalled,
        isInIframe,
        isIOS,
        isAndroid,
        isPrompting,
        launchPromptDismissed,
        installSuccessToast,
        installHintToast,
        triggerInstall,
        dismissLaunchPrompt,
        clearInstallHintToast,
      }}
    >
      {children}
    </PWAContext.Provider>
  );
}

export function usePWAInstall(): PWAContextValue {
  const ctx = useContext(PWAContext);
  if (!ctx) {
    throw new Error('usePWAInstall must be used inside PWAProvider');
  }
  return ctx;
}
