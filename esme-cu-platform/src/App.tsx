import React, { Suspense, lazy, useEffect } from 'react';
import {
  BrowserRouter,
  MemoryRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { createAppQueryClient } from './data/queryClient';
import { AppProvider } from './context/AppContext';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { RequireAuth } from './auth/guards';
import type { DashboardView } from './components/dashboard/DashboardShell';
import { NAV_BY_ID } from './components/dashboard/nav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { I18nProvider, useI18n } from './i18n/I18nProvider';
import { ToastProvider } from './motion';
import { PublicWebsite } from './components/PublicWebsite';
import { RegistrationPortal } from './components/RegistrationPortal';
import { LoginScreen } from './components/LoginScreen';
import { AuthPendingScreen } from './components/AuthPendingScreen';

const DashboardRoutes = lazy(() =>
  import('./components/dashboard/DashboardRoutes').then((m) => ({ default: m.DashboardRoutes })),
);

const RouteLoadingFallback: React.FC = () => {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen flex items-center justify-center bg-bg text-ink-muted text-sm font-medium"
    >
      {t('common.loading')}
    </div>
  );
};

const DashboardFallback: React.FC = () => (
  <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950">
    <div className="hidden lg:block w-64 shrink-0 border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
    <div className="flex-1 p-6 space-y-4">
      <div className="h-8 w-56 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ))}
      </div>
      <div className="h-72 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      <p className="text-[11px] text-slate-400 font-semibold">Loading your workspace…</p>
    </div>
  </div>
);

/**
 * The local development adapter declares what it is; this strip keeps that declaration
 * on screen for the whole session, so a browser-storage fallback can never be mistaken
 * for the configured provider.
 */
const DevAuthBanner: React.FC = () => {
  const { adapter } = useAuth();
  if (!adapter || adapter.warningBanner === '') return null;
  return (
    <div
      role="status"
      className="w-full bg-amber-400/95 text-brand px-4 py-2 text-[11px] font-bold tracking-wide text-center border-b-2 border-amber-600"
    >
      {adapter.warningBanner}
    </div>
  );
};

function isDashboardView(value: string | undefined): value is DashboardView {
  return Boolean(value && value in NAV_BY_ID);
}

const DashboardRouteOutlet: React.FC = () => {
  const { view } = useParams<{ view: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { status, signOut } = useAuth();

  // A lost session never stays on a protected surface; preserve destination for post-login return.
  useEffect(() => {
    if (status === 'signed_out') {
      navigate('/login', { replace: true, state: { from: location.pathname } });
    }
  }, [status, navigate, location.pathname]);

  if (!isDashboardView(view)) {
    return <Navigate to="/app/overview" replace />;
  }

  return (
    <RequireAuth onExit={() => navigate('/')}>
      <Suspense fallback={<DashboardFallback />}>
        <DashboardRoutes
          currentView={view}
          onViewChange={(nextView) => navigate(`/app/${nextView}`)}
          onExitToPublicWebsite={() => navigate('/')}
          onSignOut={async () => {
            await signOut();
            navigate('/');
          }}
        />
      </Suspense>
    </RequireAuth>
  );
};

const MainAppContent: React.FC = () => {
  const { status, configurationError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  }, [location.pathname]);

  const redirectState = location.state as { from?: string } | null;
  const postLoginTarget =
    redirectState?.from && redirectState.from.startsWith('/app/') ? redirectState.from : '/app/overview';

  if (status === 'unavailable' && configurationError) {
    return (
      <>
        <DevAuthBanner />
        <ErrorBoundary region="route:auth-pending" variant="route" onNavigateHome={() => navigate('/')}>
          <Suspense fallback={<RouteLoadingFallback />}>
            <AuthPendingScreen reason={configurationError} />
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  return (
    <>
      <DevAuthBanner />
      <Routes>
        <Route
          path="/"
          element={
            <ErrorBoundary region="route:public" variant="route" onNavigateHome={() => navigate('/')}>
              <Suspense fallback={<RouteLoadingFallback />}>
                <PublicWebsite
                  onNavigateToDashboard={() =>
                    navigate(status === 'signed_in' ? '/app/overview' : '/login')
                  }
                  onNavigateToJoin={() => navigate('/join')}
                />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route
          path="/join"
          element={
            <ErrorBoundary region="route:join" variant="route" onNavigateHome={() => navigate('/')}>
              <Suspense fallback={<RouteLoadingFallback />}>
                <RegistrationPortal
                  onBackToHome={() => navigate('/')}
                  onNavigateToLogin={() => navigate('/login')}
                  onEnterWorkspace={() => navigate('/app/overview')}
                />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route
          path="/login"
          element={
            <ErrorBoundary region="route:login" variant="route" onNavigateHome={() => navigate('/')}>
              <Suspense fallback={<RouteLoadingFallback />}>
                <LoginScreen
                  onBackToHome={() => navigate('/')}
                  onNavigateToJoin={() => navigate('/join')}
                  onLoginSuccess={() => navigate(postLoginTarget)}
                />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route path="/app" element={<Navigate to="/app/overview" replace />} />
        <Route path="/app/:view" element={<DashboardRouteOutlet />} />
        <Route path="/app/*" element={<Navigate to="/app/overview" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
};

const appQueryClient = createAppQueryClient();

export interface AppProps {
  /** Override initial route entries (used in Vitest / SSR). Defaults to `['/']` under `MemoryRouter` in test mode. */
  initialEntries?: string[];
  /** Force `BrowserRouter` even inside test mode (or `MemoryRouter` when false). */
  useBrowserRouter?: boolean;
}

export function App({ initialEntries, useBrowserRouter }: AppProps = {}) {
  const shouldUseBrowser =
    useBrowserRouter ?? (import.meta.env.MODE !== 'test' && !initialEntries);

  const routedTree = <MainAppContent />;

  return (
    <I18nProvider>
      <QueryClientProvider client={appQueryClient}>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <AppProvider>
              <ToastProvider>
                {shouldUseBrowser ? (
                  <BrowserRouter>{routedTree}</BrowserRouter>
                ) : (
                  <MemoryRouter initialEntries={initialEntries ?? ['/']}>{routedTree}</MemoryRouter>
                )}
              </ToastProvider>
            </AppProvider>
          </AuthProvider>
        </MotionConfig>
      </QueryClientProvider>
    </I18nProvider>
  );
}

export default App;
