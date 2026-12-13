// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalRepositories } from '../data/repositories/local';
import { REFERENCE_WEBSITE_CONTENT } from '../data/referenceContent';
import { useSeasonPlannerFeature } from './season-planner/hooks/useSeasonPlannerFeature';
import { useCmsFeature } from './cms/hooks/useCmsFeature';
import { useSkillsFeature } from './skills/hooks/useSkillsFeature';
import { useKpiFeature } from './kpi/hooks/useKpiFeature';
import { computeKpiAttainmentPercent } from './kpi/domain/kpiHelpers';
import { useAuditFeature } from './audit/hooks/useAuditFeature';
import { useNotificationsFeature } from './notifications/hooks/useNotificationsFeature';
import { DEFAULT_ACTION_PREFS } from './notifications/domain/notificationsHelpers';
import { I18nProvider, useI18n } from '../i18n/I18nProvider';
import { LOCALE_STORAGE_KEY } from '../i18n/dictionaries';
import type { User } from '../types';

const ADMIN_USER: User = {
  id: 'usr_super',
  name: 'Kareem Admin',
  email: 'kareem@esme-cu.edu',
  username: 'temsah1',
  role: 'super_admin',
  status: 'active',
  committeeId: 'com_te',
  totalPoints: 50,
  approvedTasksCount: 2,
  joinedDate: '2026-01-01',
  lastActive: 'Now',
};

const upsertMock = vi.fn();

vi.mock('../context/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AppContext')>();
  return {
    ...actual,
    useActor: () => ADMIN_USER,
    useApp: () => ({
      currentUser: ADMIN_USER,
      users: [ADMIN_USER],
      committees: [
        {
          id: 'com_te',
          name: 'Technical & Engineering',
          shortCode: 'TE',
          description: '',
          assignments: [],
          objectives: [],
          subTeams: [],
          isPublic: true,
          status: 'active',
          category: 'technical',
        },
      ],
      tasks: [],
      submissions: [],
      seasonEvents: [],
      scoreLedger: [],
      kpiTargets: [
        {
          id: 'kpi_existing',
          season: '2026-2027',
          metric: 'Completed Labs',
          target: 10,
          actual: 8,
        },
      ],
      upsertKpiTarget: upsertMock,
      auditLogs: [],
      theme: 'light',
      resolvedTheme: 'light',
      setTheme: vi.fn(),
      can: () => true,
      resetLocalCache: vi.fn(),
      exportDataJSON: () => '{}',
      importDataJSON: () => ({ ok: true }),
      storageVersion: 'v2',
    }),
  };
});

import { KPIAnalytics } from '../components/dashboard/KPIAnalytics';
import { AuditTrailView } from '../components/dashboard/AuditTrailView';
import { SettingsAndBackups } from '../components/dashboard/SettingsAndBackups';

describe('Part 3 extracted feature hooks, EN/AR RTL views, and hygiene checks', () => {
  beforeAll(() => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  beforeEach(() => {
    localStorage.clear();
    upsertMock.mockClear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  });

  afterEach(() => {
    cleanup();
  });

  it('exercises useSeasonPlannerFeature, useCmsFeature, useSkillsFeature, useKpiFeature, useAuditFeature, and useNotificationsFeature', () => {
    const queryClient = new QueryClient();
    const repositories = createLocalRepositories(null);
    const guard = vi.fn();
    const logAction = vi.fn();
    const stamp = () => '2026-12-01 12:00';
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    // 1. Season Planner
    const seasonHook = renderHook(
      () =>
        useSeasonPlannerFeature({
          repositories,
          queryClient,
          providerActive: false,
          readInitial: () => [],
          persistLocal: vi.fn(),
          guard,
          logAction,
        }),
      { wrapper },
    );
    act(() => {
      seasonHook.result.current.addSeasonEvent({
        title: 'Welding Workshop',
        category: 'Workshop',
        dateOrQuarter: 'Q2 2026',
        status: 'Planned',
        targetMetric: '30 members',
        responsibleCommittee: 'Technical & Engineering',
        description: 'Practical TIG demo',
        isPublic: true,
      });
    });
    expect(seasonHook.result.current.seasonEvents).toHaveLength(1);
    const evtId = seasonHook.result.current.seasonEvents[0].id;
    act(() => {
      seasonHook.result.current.updateSeasonEvent(evtId, { status: 'Confirmed' });
    });
    expect(seasonHook.result.current.seasonEvents[0].status).toBe('Confirmed');
    act(() => {
      seasonHook.result.current.deleteSeasonEvent(evtId);
    });
    expect(seasonHook.result.current.seasonEvents).toHaveLength(0);

    // 2. Website CMS & Media
    const cmsHook = renderHook(
      () =>
        useCmsFeature({
          repositories,
          queryClient,
          providerActive: false,
          currentUser: ADMIN_USER,
          readInitialDraft: () => REFERENCE_WEBSITE_CONTENT,
          readInitialPublished: () => REFERENCE_WEBSITE_CONTENT,
          readInitialRevisions: () => [],
          readInitialMedia: () => [],
          persistLocalDraft: vi.fn(),
          persistLocalPublished: vi.fn(),
          persistLocalRevisions: vi.fn(),
          persistLocalMedia: vi.fn(),
          guard,
          logAction,
        }),
      { wrapper },
    );
    act(() => {
      cmsHook.result.current.updateWebsiteContent({
        hero: { ...REFERENCE_WEBSITE_CONTENT.hero, badge: 'Updated Hero Badge' },
      });
    });
    expect(cmsHook.result.current.unpublishedChanges.length).toBeGreaterThan(0);
    act(() => {
      cmsHook.result.current.publishWebsiteContent('Hero headline update');
    });
    expect(cmsHook.result.current.unpublishedChanges).toEqual([]);
    expect(cmsHook.result.current.contentRevisions).toHaveLength(1);

    // 3. Skills Matrix
    const skillsHook = renderHook(
      () =>
        useSkillsFeature({
          repositories,
          queryClient,
          providerActive: false,
          currentUser: ADMIN_USER,
          users: [ADMIN_USER],
          readInitialMatrix: () => [],
          readInitialRequirements: () => [],
          readInitialCourses: () => [],
          readInitialCompletions: () => [],
          readInitialGoals: () => [],
          readInitialFeedback: () => [],
          persistLocalMatrix: vi.fn(),
          persistLocalRequirements: vi.fn(),
          persistLocalCourses: vi.fn(),
          persistLocalCompletions: vi.fn(),
          persistLocalGoals: vi.fn(),
          persistLocalFeedback: vi.fn(),
          guard,
          logAction,
          stamp,
        }),
      { wrapper },
    );
    act(() => {
      skillsHook.result.current.addMemberSkill({
        memberId: ADMIN_USER.id,
        memberName: ADMIN_USER.name,
        committeeId: 'com_te',
        skillName: 'Materials Science',
        level: 'L2',
        lastAssessment: '2026-12-01',
        assessorName: ADMIN_USER.name,
        evidence: 'Passed metallography practical test',
        improvementGoal: 'Reach L3',
      });
    });
    expect(skillsHook.result.current.skillMatrix).toHaveLength(1);

    // 4. KPI Targets
    const kpiHook = renderHook(
      () =>
        useKpiFeature({
          repositories,
          queryClient,
          providerActive: false,
          currentUser: ADMIN_USER,
          readInitial: () => [],
          persistLocal: vi.fn(),
          guard,
          logAction,
        }),
      { wrapper },
    );
    expect(() =>
      kpiHook.result.current.upsertKpiTarget({ season: '2026-2027', metric: 'Invalid', target: 0 }),
    ).toThrow();
    act(() => {
      kpiHook.result.current.upsertKpiTarget({
        season: '2026-2027',
        metric: 'Lab Sessions',
        target: 20,
        actual: 15,
      });
    });
    expect(kpiHook.result.current.kpiTargets).toHaveLength(1);
    expect(computeKpiAttainmentPercent(kpiHook.result.current.kpiTargets[0])).toBe(75);

    // 5. Audit & Notifications
    const auditHook = renderHook(
      () =>
        useAuditFeature({
          repositories,
          providerActive: false,
          currentUser: ADMIN_USER,
          readInitial: () => [],
          persistLocal: vi.fn(),
          stamp,
        }),
      { wrapper },
    );
    act(() => {
      auditHook.result.current.logRefusal('Assign Role', 'usr_2', 'Cannot assign higher role', {
        previousRole: 'member',
        newRole: 'super_admin',
      });
    });
    expect(auditHook.result.current.auditLogs[0].outcome).toBe('denied');

    const notifHook = renderHook(
      () =>
        useNotificationsFeature({
          repositories,
          queryClient,
          providerActive: false,
          currentUser: ADMIN_USER,
          tasks: [],
          submissions: [],
          seasonEvents: [],
          users: [ADMIN_USER],
          readInitialNotifications: () => [
            {
              id: 'n1',
              title: 'Welcome',
              message: 'Board notice',
              type: 'info',
              timestamp: '2026-12-01 12:00',
              read: false,
            },
          ],
          readInitialEmittedKeys: () => [],
          readInitialActionPrefs: () => DEFAULT_ACTION_PREFS,
          persistLocalNotifications: vi.fn(),
          persistLocalEmittedKeys: vi.fn(),
          persistLocalActionPrefs: vi.fn(),
          guard,
          logAction,
          announceOverdueMember: vi.fn(),
          stamp,
        }),
      { wrapper },
    );
    act(() => {
      notifHook.result.current.markNotificationRead('n1');
    });
    expect(notifHook.result.current.notifications[0].read).toBe(true);
  });

  it('renders KPIAnalytics, AuditTrailView, and SettingsAndBackups with i18n EN/AR, RTL dir, and Season KPI Targets form', () => {
    const Switcher = () => {
      const { toggleLocale } = useI18n();
      return (
        <button type="button" onClick={toggleLocale}>
          switch-locale
        </button>
      );
    };

    render(
      <I18nProvider>
        <Switcher />
        <KPIAnalytics />
        <AuditTrailView />
        <SettingsAndBackups />
      </I18nProvider>,
    );

    expect(screen.getByText('Organization KPI & Analytics')).toBeTruthy();
    expect(screen.getByText('Chapter Governance & Audit Trail')).toBeTruthy();
    expect(screen.getByText('Platform Settings & Data Backups')).toBeTruthy();
    expect(screen.getByText('Completed Labs')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Metric'), { target: { value: 'Symposium Attendees' } });
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Actual (optional)'), { target: { value: '125' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save KPI Target' }));
    expect(upsertMock).toHaveBeenCalledWith({
      season: '2025-2026',
      metric: 'Symposium Attendees',
      target: 250,
      actual: 125,
      source: 'dashboard',
    });

    fireEvent.click(screen.getByRole('button', { name: 'switch-locale' }));
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ar');
    expect(screen.getByText('مؤشرات الأداء والتحليلات التنظيمية')).toBeTruthy();
    expect(screen.getByText('حوكمة الفرع وسجل التدقيق')).toBeTruthy();
    expect(screen.getByText('إعدادات المنصة والنسخ الاحتياطي')).toBeTruthy();
    expect(document.querySelectorAll('[dir="rtl"]').length).toBeGreaterThanOrEqual(3);
  });

  it('keeps dashboard UI free of physical directional utility regressions and client secrets', () => {
    const rootDir = path.resolve(__dirname, '..');
    const dashboardDir = path.join(rootDir, 'components', 'dashboard');

    const collectFiles = (dir: string, ignoreTests: boolean): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...collectFiles(full, ignoreTests));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          if (ignoreTests && /\.test\.(ts|tsx)$/.test(entry.name)) continue;
          results.push(full);
        }
      }
      return results;
    };

    const physicalClassRe =
      /(?:^|[\s"'`:])(?:pl|pr|ml|mr|left|right|text-left|text-right|border-l|border-r)-[0-9a-zA-Z[]/;
    for (const filePath of collectFiles(dashboardDir, true)) {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      const offending = lines.filter(
        (line) => physicalClassRe.test(line) && !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*'),
      );
      expect(offending, `${path.relative(rootDir, filePath)} has physical directional utility class`).toEqual([]);
    }

    const clientSecretRe = /VITE_[A-Z0-9_]*(SERVICE_ROLE|SECRET|RESEND_API_KEY|META_GRAPH_TOKEN|DB_URL)/;
    for (const filePath of collectFiles(rootDir, true)) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(clientSecretRe.test(content), `${path.relative(rootDir, filePath)} must never expose secret env vars`).toBe(
        false,
      );
    }
  });
});
