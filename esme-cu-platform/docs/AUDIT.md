# ESME CU Platform — Baseline Audit (Part 1, Step A)

Generated before any Part 1 feature changes on `esme-cu-platform`.

---

## 1. Baseline Verification Outputs

All commands were executed inside `esme-cu-platform`:

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| Dependencies | `npm install` | **Exit 0** | Added 375 packages (audited 376). |
| Lint | `npm run lint` (`oxlint`) | **Exit 0** | **0 errors**, **26 warnings** across 204 files (e.g., `react(only-export-components)`, `react(set-state-in-effect)`, unused `fadeUp` in `src/motion/Reveal.tsx`). |
| Type-check | `npx tsc -b --noEmit` | **Exit 0** | Clean TypeScript pass. |
| Production build | `npm run build` (`tsc -b && vite build`) | **Exit 0** | Built in `5.07s` (`9,145` modules transformed). Emits Vite >500 kB chunk warning on 4 chunks. |
| Full test suite | `npm test` (`vitest run`) | **Exit 1** (cold contention) | 61/65 test files passed (996/1004 tests). 4 files hit 15s `testTimeout` under 65-worker cold module transform contention (`App.noApprovalFlow.test.tsx`, `App.reducedMotion.test.tsx`, `PublicWebsite.test.tsx`, `MessagesView.test.tsx`). |
| Isolated re-run of timed-out files | `npx vitest run src/components/dashboard/MessagesView.test.tsx` & `npx vitest run src/App.noApprovalFlow.test.tsx src/App.reducedMotion.test.tsx src/components/PublicWebsite.test.tsx --testTimeout=30000` | **Exit 0** | `MessagesView.test.tsx`: 6/6 passed (`9.10s`). The other 3 files: 15/15 passed (`36.46s`; first test in each file took ~17.8–20.0s due to cold transform of `PublicWebsite` + icon/motion dependencies). |

### Production Bundle Size Report (Top 15 Assets in `dist/assets`)

| Rank | Asset | Raw Size (KB) | Vite Reported Size | Gzip Size |
| --- | --- | ---: | ---: | ---: |
| 1 | `exceljs.min-HIhuZ-Tc.js` | 907.70 KB | 929.48 kB | 256.40 kB |
| 2 | `DashboardRoutes-DzSsPjr6.js` | 876.03 KB | 897.05 kB | 227.12 kB |
| 3 | `index-Dj1GvbVc.js` (main entry) | 733.44 KB | 751.04 kB | 232.34 kB |
| 4 | `three.module-CXp-ANOi.js` | 643.03 KB | 658.46 kB | 168.05 kB |
| 5 | `dist-DVeYUciA.js` | 214.05 KB | 219.18 kB | 56.66 kB |
| 6 | `index-ChCqGbwh.css` | 150.54 KB | 154.15 kB | 25.74 kB |
| 7 | `gsap-JY6H33Rc.js` | 67.56 KB | 69.18 kB | 27.16 kB |
| 8 | `ScrollTrigger-D3A3Tuk3.js` | 40.56 KB | 41.53 kB | 17.14 kB |
| 9 | `lenis-RofnyPNX.js` | 12.39 KB | 12.68 kB | 3.51 kB |
| 10 | `SunTimeline-CS2UKov7.js` | 12.14 KB | 12.43 kB | 5.46 kB |
| 11 | `DistillBelt-gKtpTKFg.js` | 8.75 KB | 8.95 kB | 3.75 kB |
| 12 | `FolioRow-C7tO6HBH.js` | 7.48 KB | 7.65 kB | 3.45 kB |
| 13 | `DistillBelt-BUgWw2pA.css` | 3.93 KB | 4.02 kB | 1.29 kB |
| 14 | `SunTimeline-DIpTP6KO.css` | 2.13 KB | 2.17 kB | 0.93 kB |
| 15 | `RoomEnvironment-ChXh64xT.js` | 1.91 KB | 1.96 kB | 0.91 kB |

---

## 2. Files Over 800 Lines

| Lines | File | Notes |
| ---: | --- | --- |
| 3,083 | `src/context/AppContext.tsx` | Monolithic operational store (19+ collections, actions, audit, notifications, CMS, backups). |
| 1,722 | `src/components/PublicWebsite.tsx` | Full public site + historical showcase + CMS rendering. |
| 1,255 | `supabase/probes/authorization_probes.sql` | Manual staging RLS/security verification probes. |
| 1,224 | `src/components/dashboard/SkillMatrix.tsx` | Skill matrix + courses + goals + mentor feedback UI. |
| 1,172 | `src/components/dashboard/RewardsAndDiscipline.tsx` | Bonus/warning ledger, policy editor, and history UI. |
| 1,130 | `src/components/dashboard/TaskCommandCenter.tsx` | Kanban/table task management + submission modal. |
| 1,050 | `supabase/migrations/0002_functions_rls.sql` | Capability matrix seed, helper functions, and core RLS policies. |
| 1,039 | `src/components/dashboard/MemberManagement.tsx` | Directory, registration queue, role/status, and reward quick-actions. |
| 1,017 | `src/auth/supabaseAdapter.ts` | Supabase auth, directory, committees, registrations, and reward RPC adapter. |
| 990 | `supabase/migrations/0006_rewards_discipline.sql` | Rewards schema, triggers, and RPCs. |
| 947 | `src/auth/localDevAdapter.ts` | Browser-local development auth + simulated RPC adapter. |
| 938 | `supabase/README.md` | Database, Edge Function, and staging probe documentation. |
| 851 | `src/auth/auth.test.ts` | Auth adapter test suite. |
| 814 | `supabase/migrations/0005_email_notifications.sql` | Email preferences, outbox, triggers, and claim/record RPCs. |

---

## 3. Dead / Duplicated Logic Findings

1. **Dual Email Template Modules (Intentional Sync)**:
   - `src/domain/email.ts` and `supabase/functions/_shared/email.ts` duplicate all 13 bilingual template renderers because Deno Edge Functions cannot import from `src/`. Sync is enforced by `src/domain/emailTemplates.server.test.ts`.
2. **Duplicate Motion / Reveal Modules**:
   - Both `src/motion/Reveal.tsx` (imports unused `fadeUp`) and `src/lib/motion/components.tsx` (`Reveal` / `Split`) exist side-by-side (`PublicWebsite.tsx` imports `Reveal` from `../motion` and `Reveal as RevealBlock` from `../lib/motion`).
3. **Auth & Store Boundary Duplication**:
   - `AppContext.tsx` manages `committees` and `applications` and `users` via `AuthAdapter` *and* mirrors them into `ESME_CU_STATE_V2_*` `localStorage` keys on every render via `useEffect`, whereas `tasks`, `submissions`, `scoreLedger`, `seasons`, `objectives`, `keyResults`, `skillMatrix`, `websiteContent`, `publishedContent`, `mediaAssets`, `auditLogs`, and `notifications` live solely in `AppContext` + `localStorage`.
   - `AppContext.tsx` `resetLocalCache()` explicitly removes 18 `ESME_CU_STATE_V2_*` keys via `localStorage.removeItem(...)` while relying on React state resets + `useEffect` to overwrite the remaining keys (`userProfiles`, `tasks`, `submissions`, `scoreLedger`, `rewardEntries`, `rewardPolicy`, `scoreAppeals`, `applications`, `skillMatrix`, `auditLogs`, `theme`).
4. **Unused Imports / Lint Warnings**:
   - `fadeUp` in `src/motion/Reveal.tsx` is imported and unused (`eslint(no-unused-vars)`).
   - 25 additional `oxlint` warnings (`react(only-export-components)` and `react(set-state-in-effect)` in `App.tsx`, `AuthProvider.tsx`, `useEmailPipeline.ts`, `AppContext.tsx`).
5. **Dual Icon Libraries**:
   - Both `lucide-react` and `@hugeicons/react` + `@hugeicons/core-free-icons` are installed and bundled, contributing to the 9,145 transformed modules and cold test startup times.
6. **Legacy CSS Aliases**:
   - `src/styles/tokens.css` preserves legacy CSS variable aliases (noted at line 124) and external Google Fonts loading (`TODO` at line 404).

---

## 4. `localStorage` Keys Used for Operational & App Data

### Operational & Reference State (`src/storage/migrations.ts`, `src/context/AppContext.tsx`)
Prefix: `ESME_CU_STATE_V2_` (Target schema version `ESME_CU_SCHEMA_VERSION = 'v6'`; legacy prefix `ESME_CU_STATE_V1_` is swept on migration):

- **Operational collections**:
  - `ESME_CU_STATE_V2_userProfiles` — cached user profiles (`totalPoints`, `approvedTasksCount`, academic fields)
  - `ESME_CU_STATE_V2_tasks` — `Task[]`
  - `ESME_CU_STATE_V2_submissions` — `TaskSubmission[]`
  - `ESME_CU_STATE_V2_scoreLedger` — `ScoreLedgerEntry[]`
  - `ESME_CU_STATE_V2_rewardEntries` — `RewardEntry[]`
  - `ESME_CU_STATE_V2_rewardPolicy` — `RewardPolicy`
  - `ESME_CU_STATE_V2_scoreAppeals` — `ScoreAppeal[]`
  - `ESME_CU_STATE_V2_applications` — `RegistrationApplication[]`
  - `ESME_CU_STATE_V2_seasonEvents` — `SeasonEvent[]`
  - `ESME_CU_STATE_V2_skillMatrix` — `SkillMatrixEntry[]`
  - `ESME_CU_STATE_V2_skillRequirements` — `SkillRequirement[]`
  - `ESME_CU_STATE_V2_courses` — `TrainingCourse[]`
  - `ESME_CU_STATE_V2_courseCompletions` — `CourseCompletion[]`
  - `ESME_CU_STATE_V2_developmentGoals` — `DevelopmentGoal[]`
  - `ESME_CU_STATE_V2_developmentFeedback` — `DevelopmentFeedback[]`
  - `ESME_CU_STATE_V2_seasons` — `ChapterSeason[]`
  - `ESME_CU_STATE_V2_objectives` — `Objective[]`
  - `ESME_CU_STATE_V2_keyResults` — `KeyResult[]`
  - `ESME_CU_STATE_V2_notifications` — `NotificationItem[]`
  - `ESME_CU_STATE_V2_notificationKeys` — `EmittedKey[]` (action-sweep dedupe keys)
  - `ESME_CU_STATE_V2_actionPrefs` — `ActionPrefs`
  - `ESME_CU_STATE_V2_auditLogs` — `AuditLogItem[]`
- **Reference / CMS / UI state**:
  - `ESME_CU_STATE_V2_committees` — `Committee[]`
  - `ESME_CU_STATE_V2_formFields` — `RegistrationFieldConfig[]`
  - `ESME_CU_STATE_V2_websiteContent` — CMS draft `WebsiteContentConfig`
  - `ESME_CU_STATE_V2_publishedContent` — CMS live `WebsiteContentConfig`
  - `ESME_CU_STATE_V2_contentRevisions` — `ContentRevision[]`
  - `ESME_CU_STATE_V2_mediaAssets` — `MediaAsset[]` (device-local blob metadata)
  - `ESME_CU_STATE_V2_theme` — `'light' | 'dark' | 'system'`
- **Email Pipeline (`src/email/queue.ts`, `src/email/localOutboxSender.ts`)**:
  - `ESME_CU_STATE_V2_emailQueue` — queued outbound emails
  - `ESME_CU_STATE_V2_emailPreferences` — per-user email preferences
  - `ESME_CU_DEV_OUTBOX_V1` — local dev simulated outbox receipts
- **Auth & Device Keys (`src/auth/localDevAdapter.ts`, `src/components/LoginScreen.tsx`, `src/context/AppContext.tsx`)**:
  - `ESME_CU_DEV_AUTH_V1` — local dev accounts + audit journal
  - `ESME_CU_DEV_SESSION_V1` — local dev active session pointer
  - `ESME_CU_DEV_THROTTLE_V1` — local dev login rate-limit counters
  - `ESME_CU_DEVICE_TOKEN_V1` — per-browser device identifier
  - `ESME_CU_LOGIN_ALERT_V1:<userId>:<deviceToken>` — 12-hour login alert suppression timestamp
  - `ESME_CU_REMEMBER_ID_V1` — remembered login identifier on `LoginScreen`

---

## 5. Inventory of Task Points References

Every location referencing `Task.points`, `proposedPoints`, `awardedPoints`, `ScoreLedgerEntry`, or email `points` payloads:

### Types & Domain Rules
- `src/types/index.ts`:
  - `User.totalPoints` (L26)
  - `Task.points` (L91)
  - `TaskSubmission.proposedPoints` (L123), `TaskSubmission.awardedPoints` (L124)
  - `ScoreLedgerEntry.points` (L135)
- `src/domain/tasks.ts`:
  - `TASK_LIMITS.pointsMin` (10) / `pointsMax` (500) (L18–19)
  - `TaskDraft.points` (L48), `draftFromTask` (L64), `validateTaskDraft` (L107–114), `normalizeTaskDraft` (L166)
- `src/domain/metrics.ts` & `src/domain/seasons.ts`:
  - `netPoints(ledger, period, memberId)` (L220–225) summing `ScoreLedgerEntry.points`; consumed by `seasons.ts` OKR rollups.
- `src/domain/reports.ts`:
  - Exports `t.points` (L231), `s.awardedPoints ?? s.proposedPoints` (L260), `l.points` (L287).
- `src/domain/rewards.ts`:
  - `RewardEntry.points` (L37), `RewardWrite` / `periodTotal` / reversal negation (L138, L238, L304–307).
- `src/domain/directory.ts`:
  - `mergeDirectory` preserves cached `totalPoints` (L67).
- `src/domain/email.ts` & `supabase/functions/_shared/email.ts`:
  - `task_assigned` (`points: number`), `bonus_awarded` (`points: number`), `submission_approved` (`points: number`).

### Context, Adapters & Components
- `src/context/AppContext.tsx`:
  - `notifyTaskAssigned` sends `points: task.points` (L764).
  - `addUser` initializes `totalPoints: 0` (L966); `updateUser` strips `totalPoints` from direct profile edits (L993).
  - `reviewSubmission` computes `points = decision === 'approved' ? (awardedPoints ?? sub.proposedPoints) : 0` (L1490), updates `awardedPoints`, writes `ScoreLedgerEntry` + `User.totalPoints`.
  - `addManualPointAdjustment`, `awardBonus`, `reverseRewardEntry` write `ScoreLedgerEntry` and update `User.totalPoints`.
- `src/auth/localDevAdapter.ts` & `src/auth/supabaseAdapter.ts`:
  - Reward RPC/local writes validate and return `points`.
- UI components:
  - `src/components/dashboard/TaskCommandCenter.tsx` (task form `points`, card/table display, submission `proposedPoints: task.points`)
  - `src/components/dashboard/SubmissionReviewCenter.tsx` (`proposedPoints`, `awardedPoints`, `pointsToAward`)
  - `src/components/dashboard/PointsAndLeaderboard.tsx` (`ScoreLedgerEntry.points`, member `totalPoints`)
  - `src/components/dashboard/RewardsAndDiscipline.tsx` (`RewardEntry.points`, `ScoreLedgerEntry`)
  - `src/components/dashboard/MemberManagement.tsx` (quick reward `points`)
  - `src/components/dashboard/DashboardHome.tsx`, `SuperAdminOverview.tsx`, `KPIAnalytics.tsx`, `ScoringTransparency.tsx` (ledger/task points summaries)

### SQL Migrations (`supabase/migrations/`)
- `0001_schema.sql`: `esme_tasks.points`, `esme_submissions.proposed_points`, `esme_submissions.awarded_points`, `esme_score_ledger.points`, `esme_member_scores` view (`total_points`).
- `0002_functions_rls.sql`: `esme_record_review` (awards `coalesce(p_awarded_points, v_submission.proposed_points, v_task.points)` into `esme_score_ledger`), `esme_adjust_score`.
- `0005_email_notifications.sql` & `0020_committee_assignment_membership.sql`: `esme_email_on_task_assignment` (`'points', v_task.points`), `esme_email_on_bonus` (`'points', new.points`).
- `0006_rewards_discipline.sql`: `esme_reward_entries.points`, `esme_award_bonus`, `esme_reverse_reward_entry`.

*(Note: `PublicWebsite.tsx` L983 and `CopyPanels.tsx` L122 reference `pillar.points`, which are `string[]` bullet lists in `vision2027`, not task points.)*

---

## 6. Verified Existing Migrations (`0001`–`0021`) & Edge Functions

### Migrations (`supabase/migrations/`)
Verified statically by `supabase/migrations/migrationIntegrity.test.ts` (27/27 passing):
- `0001_schema.sql`: Core enums (`esme_role`, `esme_account_status`, `esme_task_status`, `esme_priority`, `esme_score_action`, `esme_decision`), 19 tables (`esme_profiles`, `esme_committees`, `esme_committee_memberships`, `esme_registration_requests`, `esme_content_pages`, `esme_content_revisions`, `esme_settings`, `esme_media`, `esme_season_events`, `esme_tasks`, `esme_task_assignments`, `esme_submissions`, `esme_score_ledger`, `esme_skill_matrix`, `esme_kpi_targets`, `esme_notifications`, `esme_audit_log`, `esme_registration_fields`, `esme_role_capabilities`), and views (`esme_member_scores`, `esme_committee_rosters`).
- `0002_functions_rls.sql`: Capability matrix seed, identity/scope helpers (`esme_current_*`, `esme_has_capability`, `esme_reaches_profile`, `esme_reaches_committee`), triggers, RPCs (`esme_identity`, `esme_decide_registration`, `esme_set_account_status`, `esme_assign_role`, `esme_record_review`, `esme_adjust_score`), and RLS policies.
- `0003_bootstrap_admin.sql`: One-time `service_role` primary admin bootstrap (`esme_arm_bootstrap`, `esme_bootstrap_primary_admin`, `esme_needs_primary_admin`).
- `0004_committee_leadership.sql`: `esme_leadership_seats`, committee normalization & seat channel guards.
- `0005_email_notifications.sql`: `esme_email_preferences`, `esme_email_outbox`, `esme_email_log`, notification triggers, and claim/record RPCs.
- `0006_rewards_discipline.sql`: Adds `high_board` role, `esme_reward_entries`, `esme_reward_policy`, `esme_member_reward_records`, and reward RPCs (`esme_award_bonus`, `esme_issue_warning`, `esme_reverse_reward_entry`, `esme_acknowledge_warning`, `esme_update_reward_policy`).
- `0007_remove_email_verification.sql`: Retires email-verification gate; registration queue tracks placement.
- `0008_seed_test_accounts.sql`: Development/staging-only `service_role` test-account seeding/removal RPCs.
- `0009_security_hardening.sql`: Privilege channel trigger (`esme_assert_privilege_channel`), `security_invoker = true` on aggregate views, revokes `anon`/`public` access.
- `0010_privilege_hardening.sql`: Self-role-change guard (`ESME_SELF_ROLE_CHANGE`) and before/after role/status audit details.
- `0011_registration_academic_fields.sql`: Adds academic questionnaire columns, `esme_committee_reference()`, High Board committee row.
- `0012_self_service_registration.sql`: New signups enter as `'active'` members immediately; updates signup trigger.
- `0013_season_planner_management.sql`: Grants `events.write` (`all`) to `high_board` and `moderator`.
- `0014_task_management.sql`: Adds `archived_at`/`archived_by` to `esme_tasks`, committee-scoped delete policy, and `esme_guard_task_delete()` trigger.
- `0015_high_board_content.sql`: Grants CMS capabilities (`cms.settings.global`, `cms.content.write`, `cms.content.publish`, `cms.media.manage`) to `high_board`.
- `0016_high_board_bonus_guard.sql`: Refuses bonus awards to `high_board` (`ESME_HIGH_BOARD_TARGET`).
- `0017_social_insights.sql`: `esme_social_sync_runs`, `esme_social_posts` (read-only for authorized dashboard roles; written by `service_role`).
- `0018_chat.sql`: `esme_chat_conversations`, `esme_chat_members`, `esme_chat_messages`, membership-scoped RLS, RPCs (`esme_chat_contacts`, `esme_chat_conversations_for_me`, `esme_chat_messages_page`, `esme_ensure_committee_channels`, `esme_start_direct_conversation`, `esme_send_chat_message`, `esme_mark_chat_read`), and `supabase_realtime` publication for `esme_chat_messages`.
- `0019_status_grants_access.sql`: `esme_status_grants_access()` (admits `active` + `pending_approval`, blocks `rejected`/`suspended`) and `esme_ensure_own_profile()`.
- `0020_committee_assignment_membership.sql`: Multi-holder `esme_leadership_seats`, drops `esme_committees.director_id`/`head_id`, adds `esme_add_committee_assignments()` and `esme_remove_committee_assignment()`.
- `0021_hr_manager_role.sql`: Adds `hr_manager` role (`ROLE_RANK = 60`) and people-operations capability rows.

### Edge Functions (`supabase/functions/`)
- `supabase/functions/send-email/index.ts` (+ `_shared/email.ts`):
  - Cron-authenticated (`EMAIL_CRON_SECRET`) outbox drainer calling `esme_claim_next_email`, `esme_email_recipient`, and `esme_record_email_result` via `SUPABASE_SERVICE_ROLE_KEY`, sending via Resend (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APP_PUBLIC_URL`). Fails closed if unconfigured.
- `supabase/functions/sync-meta-insights/index.ts` (+ `_shared/metaGraph.ts`):
  - Invoked by cron (`META_SYNC_CRON_SECRET`) or an authenticated user passing `esme_has_capability('integrations.manage')`. Reads `META_PAGE_ID`, `META_GRAPH_TOKEN`, `META_GRAPH_VERSION` from server env; records run state in `esme_social_sync_runs` and posts in `esme_social_posts`.
