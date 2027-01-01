import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { DeviceLimitGate } from './components/DeviceLimitGate.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import {
  OfflineIndicator,
  PWALaunchPrompt,
} from './components/PWAInstallUI.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { PWAProvider } from './contexts/PWAContext.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { BrandingPage } from './pages/BrandingPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { NotesPage } from './pages/NotesPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { PlansPage } from './pages/PlansPage.tsx';
import { SavedPapersPage } from './pages/SavedPapersPage.tsx';
import { StudyChatPage } from './pages/StudyChatPage.tsx';

function FullPageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA]">
      <div className="flex items-center gap-2 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
        <span>Loading workspace...</span>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady, deviceLimitBlocked } = useAuth();
  if (!authReady) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (deviceLimitBlocked) return <DeviceLimitGate />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <PWAProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<AuthPage />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/saved-papers"
                element={
                  <ProtectedRoute>
                    <SavedPapersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notes"
                element={
                  <ProtectedRoute>
                    <NotesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/study-chat"
                element={
                  <ProtectedRoute>
                    <StudyChatPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/branding"
                element={
                  <ProtectedRoute>
                    <BrandingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/plans"
                element={
                  <ProtectedRoute>
                    <PlansPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <PWALaunchPrompt />
            <OfflineIndicator />
          </BrowserRouter>
        </AuthProvider>
      </PWAProvider>
    </ErrorBoundary>
  );
}
