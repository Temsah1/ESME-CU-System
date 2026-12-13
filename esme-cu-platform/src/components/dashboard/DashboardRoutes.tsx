import React, { Suspense, lazy } from 'react';
import { DashboardShell } from './DashboardShell';
import type { DashboardView } from './DashboardShell';
import { RequireCapability } from '../../auth/guards';
import { ErrorBoundary } from '../ErrorBoundary';
import { NAV_BY_ID } from './nav';
import { useI18n } from '../../i18n/I18nProvider';

interface DashboardRoutesProps {
  currentView: DashboardView;
  onViewChange: (view: DashboardView) => void;
  onExitToPublicWebsite: () => void;
  onSignOut: () => void;
}

type ViewProps = { onNavigate: (view: DashboardView) => void };

/**
 * Every dashboard surface is code-split via React.lazy so neither the public landing page nor any
 * inactive dashboard view pulls in charts, XLSX builders, CMS editors, or feature screens upfront.
 */
const lazyView = <T extends React.ComponentType<ViewProps>>(
  loader: () => Promise<T>,
): React.LazyExoticComponent<T> => lazy(() => loader().then((Component) => ({ default: Component })));

const views: Record<DashboardView, React.LazyExoticComponent<React.ComponentType<ViewProps>>> = {
  overview: lazyView(() => import('./DashboardHome').then((m) => m.DashboardHome)),
  decision_center: lazyView(() => import('./ExecutiveDecisionCenter').then((m) => m.ExecutiveDecisionCenter)),
  action_center: lazyView(() => import('./ActionCenter').then((m) => m.ActionCenter)),
  messages: lazyView(() => import('./MessagesView').then((m) => m.MessagesView)),
  members: lazyView(() => import('./MemberManagement').then((m) => m.MemberManagement)),
  committees: lazyView(() => import('./CommitteeManagement').then((m) => m.CommitteeManagement)),
  tasks: lazyView(() => import('./TaskCommandCenter').then((m) => m.TaskCommandCenter)),
  submissions: lazyView(() => import('./SubmissionReviewCenter').then((m) => m.SubmissionReviewCenter)),
  scoring: lazyView(() => import('./PointsAndLeaderboard').then((m) => m.PointsAndLeaderboard)),
  rewards: lazyView(() => import('./RewardsAndDiscipline').then((m) => m.RewardsAndDiscipline)),
  website_cms: lazyView(() => import('./WebsiteCMS').then((m) => m.WebsiteCMS)),
  media_library: lazyView(() => import('./MediaLibrary').then((m) => m.MediaLibrary)),
  season_planner: lazyView(() => import('./SeasonPlanner').then((m) => m.SeasonPlanner)),
  seasons_objectives: lazyView(() => import('./SeasonsAndObjectives').then((m) => m.SeasonsAndObjectives)),
  skill_matrix: lazyView(() => import('./SkillMatrix').then((m) => m.SkillMatrix)),
  kpi_analytics: lazyView(() => import('./KPIAnalytics').then((m) => m.KPIAnalytics)),
  social_media: lazyView(() => import('./SocialMediaInsightsView').then((m) => m.SocialMediaInsightsView)),
  moderator: lazyView(() => import('./ModeratorTools').then((m) => m.ModeratorTools)),
  audit_log: lazyView(() => import('./AuditTrailView').then((m) => m.AuditTrailView)),
  notifications: lazyView(() => import('./NotificationsAndEmail').then((m) => m.NotificationsAndEmail)),
  report_builder: lazyView(() => import('./ReportBuilder').then((m) => m.ReportBuilder)),
  settings: lazyView(() => import('./SettingsAndBackups').then((m) => m.SettingsAndBackups)),
};

const ViewLoadingFallback: React.FC = () => {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[45vh] items-center justify-center rounded-2xl border border-border bg-surface p-8 text-sm text-ink-muted"
    >
      {t('shell.fallback.loadingView')}
    </div>
  );
};

export const DashboardRoutes: React.FC<DashboardRoutesProps> = ({
  currentView,
  onViewChange,
  onExitToPublicWebsite,
  onSignOut,
}) => {
  const ActiveView = views[currentView];
  const requirement = NAV_BY_ID[currentView]?.capability ?? null;
  const viewBody = (
    <ErrorBoundary
      key={currentView}
      region={`dashboard-view:${currentView}`}
      variant="route"
      resetKey={currentView}
      onNavigateHome={() => onViewChange('overview')}
    >
      <Suspense fallback={<ViewLoadingFallback />}>
        <ActiveView onNavigate={onViewChange} />
      </Suspense>
    </ErrorBoundary>
  );

  return (
    <DashboardShell
      currentView={currentView}
      onViewChange={onViewChange}
      onExitToPublicWebsite={onExitToPublicWebsite}
      onSignOut={onSignOut}
    >
      {requirement === null ? viewBody : <RequireCapability capability={requirement}>{viewBody}</RequireCapability>}
    </DashboardShell>
  );
};
