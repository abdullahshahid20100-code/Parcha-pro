import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../contexts/PWAContext.tsx';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

function getStandaloneTabUrl(): string {
  if (typeof window === 'undefined') return '/';
  const url = new URL(window.location.href);
  url.searchParams.set('install', '1');
  return url.toString();
}

/**
 * Shown on initial app launch when native 1-tap install is ready (or inside preview iframe to launch a full installable tab).
 * Never falls back to a blocking manual instruction modal on Chrome/Android.
 */
export function PWALaunchPrompt() {
  const {
    isInstalled,
    isInstallable,
    isInIframe,
    isIOS,
    isPrompting,
    launchPromptDismissed,
    triggerInstall,
    dismissLaunchPrompt,
  } = usePWAInstall();

  const shouldOfferLaunch = !isInstalled && !launchPromptDismissed && (isInstallable || isIOS || isInIframe);

  if (!shouldOfferLaunch) {
    return null;
  }

  // Inside cross-origin preview iframe, Chrome blocks beforeinstallprompt; open in full tab directly
  const openInFullTab = isInIframe && !isInstallable;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-launch-title"
    >
      <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#14532D] px-5 py-4 flex items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="ParchaPro App Icon"
              className="w-11 h-11 rounded-lg bg-white/10 border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <h2 id="pwa-launch-title" className="text-base font-bold leading-tight truncate">
                Download ParchaPro App
              </h2>
              <p className="text-xs text-emerald-100 mt-0.5 truncate">
                Auto Paper Maker · Mobile App
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissLaunchPrompt}
            className="p-1.5 rounded-md text-emerald-100 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            aria-label="Close download popup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            Install <strong className="text-slate-900">ParchaPro</strong> on your mobile home
            screen for fast 1-tap opening and full-screen app experience.
          </p>

          <ul className="space-y-1.5 text-xs text-slate-600">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
              <span>1-click direct download onto mobile home screen</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
              <span>Opens fast in full-screen app mode</span>
            </li>
          </ul>

          <div className="flex items-center gap-2.5 pt-1">
            {openInFullTab ? (
              <a
                href={getStandaloneTabUrl()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={dismissLaunchPrompt}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors shadow-sm"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Download App</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
              </a>
            ) : (
              <button
                type="button"
                disabled={isPrompting}
                onClick={() => void triggerInstall()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-70 transition-colors shadow-sm"
              >
                {isPrompting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>{isPrompting ? 'Installing...' : 'Download App'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissLaunchPrompt}
              className="px-3.5 py-2.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact install button placed inside the application sidebar (hidden when installed).
 */
export function PWAInstallSidebarButton({ onAction }: { onAction?: () => void }) {
  const { isInstalled, isInstallable, isInIframe, isPrompting, triggerInstall } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  if (isInIframe && !isInstallable) {
    return (
      <a
        href={getStandaloneTabUrl()}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onAction}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100/80 transition-colors"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Download className="w-4 h-4 shrink-0" />
          <span className="truncate">Download App</span>
        </span>
        <ExternalLink className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
      </a>
    );
  }

  const handleClick = async () => {
    onAction?.();
    await triggerInstall();
  };

  return (
    <button
      type="button"
      disabled={isPrompting}
      onClick={() => void handleClick()}
      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100/80 disabled:opacity-70 transition-colors"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        {isPrompting ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          <Download className="w-4 h-4 shrink-0" />
        )}
        <span className="truncate">
          {isPrompting ? 'Installing...' : 'Download App'}
        </span>
      </span>
      <Smartphone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
    </button>
  );
}

/**
 * Confirmation toast after installation finishes, compact browser hint fallback, and offline indicator banner.
 */
export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { installSuccessToast, installHintToast, clearInstallHintToast } = usePWAInstall();

  return (
    <>
      {!isOnline && (
        <div
          className="no-print fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg"
          role="status"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode — Cached data is being used.</span>
        </div>
      )}
      {installHintToast && (
        <div
          className="no-print fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-50 flex items-center justify-between gap-3 rounded-lg bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-xl"
          role="status"
        >
          <span>{installHintToast}</span>
          <button
            type="button"
            onClick={clearInstallHintToast}
            className="text-slate-300 hover:text-white shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {installSuccessToast && (
        <div
          className="no-print fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg bg-[#14532D] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg"
          role="status"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          <span>ParchaPro installed on your device!</span>
        </div>
      )}
    </>
  );
}
