import { useEffect, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import { CapabilityError, scopeFor, type Capability } from '../../../domain/roles';
import type {
  AuditLogItem,
  CourseCompletion,
  DevelopmentFeedback,
  DevelopmentGoal,
  SkillMatrixEntry,
  SkillRequirement,
  TrainingCourse,
  User,
} from '../../../types';
import {
  SKILLS_QUERY_KEY,
  fetchSkillMatrix,
  persistSkillCreate,
  persistSkillUpdate,
  syncSkillMatrixCache,
} from '../api/skillsApi';
import { assertEvidence, currentLevel, levelIndex } from '../domain/skillsHelpers';

export interface UseSkillsFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  currentUser: User | null;
  users: User[];
  readInitialMatrix: () => SkillMatrixEntry[];
  readInitialRequirements: () => SkillRequirement[];
  readInitialCourses: () => TrainingCourse[];
  readInitialCompletions: () => CourseCompletion[];
  readInitialGoals: () => DevelopmentGoal[];
  readInitialFeedback: () => DevelopmentFeedback[];
  persistLocalMatrix: (entries: SkillMatrixEntry[]) => void;
  persistLocalRequirements: (entries: SkillRequirement[]) => void;
  persistLocalCourses: (entries: TrainingCourse[]) => void;
  persistLocalCompletions: (entries: CourseCompletion[]) => void;
  persistLocalGoals: (entries: DevelopmentGoal[]) => void;
  persistLocalFeedback: (entries: DevelopmentFeedback[]) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;
  stamp: () => string;
}

export function useSkillsFeature({
  repositories,
  queryClient,
  providerActive,
  currentUser,
  users,
  readInitialMatrix,
  readInitialRequirements,
  readInitialCourses,
  readInitialCompletions,
  readInitialGoals,
  readInitialFeedback,
  persistLocalMatrix,
  persistLocalRequirements,
  persistLocalCourses,
  persistLocalCompletions,
  persistLocalGoals,
  persistLocalFeedback,
  guard,
  logAction,
  stamp,
}: UseSkillsFeatureOptions) {
  const [skillMatrix, setSkillMatrix] = useState<SkillMatrixEntry[]>(readInitialMatrix);
  const [skillRequirements, setSkillRequirements] = useState<SkillRequirement[]>(readInitialRequirements);
  const [courses, setCourses] = useState<TrainingCourse[]>(readInitialCourses);
  const [courseCompletions, setCourseCompletions] = useState<CourseCompletion[]>(readInitialCompletions);
  const [developmentGoals, setDevelopmentGoals] = useState<DevelopmentGoal[]>(readInitialGoals);
  const [developmentFeedback, setDevelopmentFeedback] = useState<DevelopmentFeedback[]>(readInitialFeedback);

  useEffect(() => {
    if (repositories.mode === 'local') persistLocalMatrix(skillMatrix);
  }, [skillMatrix, repositories.mode, persistLocalMatrix]);
  useEffect(() => persistLocalRequirements(skillRequirements), [skillRequirements, persistLocalRequirements]);
  useEffect(() => persistLocalCourses(courses), [courses, persistLocalCourses]);
  useEffect(() => persistLocalCompletions(courseCompletions), [courseCompletions, persistLocalCompletions]);
  useEffect(() => persistLocalGoals(developmentGoals), [developmentGoals, persistLocalGoals]);
  useEffect(() => persistLocalFeedback(developmentFeedback), [developmentFeedback, persistLocalFeedback]);

  const skillsQuery = useQuery({
    queryKey: SKILLS_QUERY_KEY,
    queryFn: () => fetchSkillMatrix(repositories.skills),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && skillsQuery.data) {
      const enriched = skillsQuery.data.map((entry) => {
        const member = users.find((u) => u.id === entry.memberId);
        return {
          ...entry,
          memberName: member?.name ?? entry.memberName,
        };
      });
      setSkillMatrix(enriched);
    }
  }, [providerActive, skillsQuery.data, users]);

  const updateMemberSkill = (id: string, updates: Partial<SkillMatrixEntry>) => {
    const entry = skillMatrix.find((s) => s.id === id);
    if (!entry) throw new Error('That assessment is not in this workspace.');
    guard('skills.manage', { committeeId: entry.committeeId });
    if (updates.level !== undefined) assertEvidence(updates.level, updates.evidence ?? entry.evidence);
    setSkillMatrix((prev) => {
      const nextList = prev.map((s) => (s.id === id ? { ...s, ...updates } : s));
      syncSkillMatrixCache(queryClient, nextList);
      return nextList;
    });
    persistSkillUpdate(
      repositories.skills,
      queryClient,
      repositories.mode === 'provider',
      id,
      updates,
      currentUser?.id,
    );
    logAction(
      'Updated Member Skill',
      'user',
      id,
      `Set ${entry.memberName} to ${updates.level ?? entry.level} in ${updates.skillName ?? entry.skillName}`,
    );
  };

  const addMemberSkill = (entry: Omit<SkillMatrixEntry, 'id'>) => {
    guard('skills.manage', { committeeId: entry.committeeId });
    assertEvidence(entry.level, entry.evidence);
    if (!entry.evidence.trim()) throw new Error('Record what the assessment was based on.');
    const tempId = `sk_${Date.now()}`;
    const newEntry: SkillMatrixEntry = { ...entry, id: tempId };
    setSkillMatrix((prev) => {
      const nextList = [...prev, newEntry];
      syncSkillMatrixCache(queryClient, nextList);
      return nextList;
    });
    persistSkillCreate(
      repositories.skills,
      queryClient,
      repositories.mode === 'provider',
      entry,
      currentUser?.id,
      (saved) => setSkillMatrix((prev) => prev.map((item) => (item.id === tempId ? { ...saved, memberName: entry.memberName } : item))),
    );
    logAction('Added Skill Assessment', 'user', newEntry.id, `Assessed ${newEntry.memberName} in ${newEntry.skillName}`);
  };

  const scopeForSkills = (committeeId?: string) => {
    if (!currentUser) throw new CapabilityError('skills.manage');
    const scope = scopeFor(currentUser.role, 'skills.manage');
    if (!scope) throw new CapabilityError('skills.manage');
    return { scope, memberCommittee: currentUser.committeeId, committeeId };
  };

  const addSkillRequirement = (entry: Omit<SkillRequirement, 'id'>) => {
    const { scope, memberCommittee } = scopeForSkills(entry.committeeId);
    if (!entry.committeeId) {
      if (scope !== 'all') throw new CapabilityError('skills.manage');
    } else if (scope === 'committee' && entry.committeeId !== memberCommittee) {
      throw new CapabilityError('skills.manage');
    }
    if (!entry.rationale.trim()) throw new Error('Say why this level is required, not just that it is.');
    const newEntry: SkillRequirement = { ...entry, id: `req_${Date.now()}` };
    setSkillRequirements((prev) => [...prev, newEntry]);
    logAction(
      'Added Skill Requirement',
      'system',
      newEntry.id,
      `${newEntry.skillName} at ${newEntry.minLevel} for ${newEntry.committeeId ?? 'every committee'}${newEntry.role ? ` / ${newEntry.role}` : ''}`,
    );
  };

  const addCourse = (entry: Omit<TrainingCourse, 'id'>) => {
    const { scope } = scopeForSkills(undefined);
    if (scope !== 'all') throw new CapabilityError('skills.manage');
    if (!entry.title.trim() || !entry.provider.trim()) throw new Error('A course needs a title and who runs it.');
    if (!(entry.hours > 0)) throw new Error('Record the hours the course actually takes.');
    const newEntry: TrainingCourse = { ...entry, id: `crs_${Date.now()}` };
    setCourses((prev) => [...prev, newEntry]);
    logAction(
      'Added Training Course',
      'system',
      newEntry.id,
      `${newEntry.title} (${newEntry.hours}h, targets ${newEntry.levelTarget})`,
    );
  };

  const recordCourseCompletion = (entry: Omit<CourseCompletion, 'id' | 'recordedBy'>) => {
    const member = users.find((u) => u.id === entry.memberId);
    if (!member) throw new Error('That member is not in this workspace, so the completion cannot be filed.');
    guard('skills.manage', { committeeId: member.committeeId });
    const { scope, memberCommittee } = scopeForSkills(member.committeeId);
    if (scope === 'committee' && member.committeeId !== memberCommittee) throw new CapabilityError('skills.manage');
    const course = courses.find((c) => c.id === entry.courseId);
    if (!course) throw new Error('This course is not in the catalogue. Add it before recording a completion.');
    if (entry.evidence.trim().length < 12) throw new Error('Describe what was submitted or shown for this completion.');
    const duplicate = courseCompletions.some((c) => c.memberId === entry.memberId && c.courseId === entry.courseId);
    if (duplicate) throw new Error(`${member.name} already has this completion recorded.`);
    const newEntry: CourseCompletion = {
      ...entry,
      id: `cmp_${Date.now()}`,
      recordedBy: currentUser?.name ?? 'unknown',
    };
    setCourseCompletions((prev) => [...prev, newEntry]);
    logAction('Recorded Course Completion', 'user', newEntry.id, `${member.name} completed ${course.title}`);
  };

  const addDevelopmentGoal = (entry: Omit<DevelopmentGoal, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'ownerName'>) => {
    const member = users.find((u) => u.id === entry.memberId);
    if (!member) throw new Error('That member is not in this workspace.');
    guard('skills.read', { id: member.id, committeeId: member.committeeId });
    if (levelIndex(entry.toLevel) <= levelIndex(entry.fromLevel)) {
      throw new Error(`A goal moves upward: ${entry.fromLevel} → ${entry.toLevel} is not progress to plan for.`);
    }
    const assessed = currentLevel(skillMatrix, member.id, entry.skillName);
    if (assessed !== null && assessed !== entry.fromLevel) {
      throw new Error(
        `${member.name} is assessed at ${assessed} in ${entry.skillName}. Start the goal from that level, or have an assessor re-read the evidence first.`,
      );
    }
    if (!entry.dueDate) throw new Error('A goal without a date is a wish; record when it is due.');
    const at = new Date().toISOString();
    const newEntry: DevelopmentGoal = {
      ...entry,
      id: `goal_${Date.now()}`,
      status: 'open',
      ownerName: currentUser?.name ?? 'unknown',
      createdAt: at,
      updatedAt: at,
    };
    setDevelopmentGoals((prev) => [...prev, newEntry]);
    logAction(
      'Added Development Goal',
      'user',
      newEntry.id,
      `${member.name}: ${newEntry.skillName} ${newEntry.fromLevel} → ${newEntry.toLevel} by ${newEntry.dueDate}`,
    );
  };

  const updateDevelopmentGoal = (
    id: string,
    updates: Partial<Pick<DevelopmentGoal, 'status' | 'note' | 'dueDate' | 'toLevel'>>,
  ) => {
    const goal = developmentGoals.find((g) => g.id === id);
    if (!goal) throw new Error('That goal is not in this workspace.');
    const member = users.find((u) => u.id === goal.memberId);
    guard('skills.read', { id: goal.memberId, committeeId: member?.committeeId });
    if (updates.status === 'achieved') {
      const assessed = currentLevel(skillMatrix, goal.memberId, goal.skillName);
      if (assessed === null) {
        throw new Error(
          `Nothing has been assessed for ${member?.name ?? 'this member'} in ${goal.skillName}, so the goal cannot be marked achieved. Record an assessment first.`,
        );
      }
      if (levelIndex(assessed) < levelIndex(goal.toLevel)) {
        throw new Error(
          `The recorded level is ${assessed}, short of the ${goal.toLevel} this goal aims at. Keep it open until an assessor confirms ${goal.toLevel}.`,
        );
      }
    }
    setDevelopmentGoals((prev) =>
      prev.map((g) => (g.id === id ? { ...g, ...updates, updatedAt: new Date().toISOString() } : g)),
    );
    logAction(
      'Updated Development Goal',
      'user',
      id,
      `${goal.skillName} ${goal.fromLevel} → ${updates.toLevel ?? goal.toLevel}: ${updates.status ?? goal.status}`,
    );
  };

  const addDevelopmentFeedback = (
    entry: Omit<DevelopmentFeedback, 'id' | 'at' | 'authorId' | 'authorName' | 'authorRole'>,
  ) => {
    if (!currentUser) throw new CapabilityError('skills.read');
    const member = users.find((u) => u.id === entry.memberId);
    if (!member) throw new Error('That member is not in this workspace.');
    guard('skills.read', { id: member.id, committeeId: member.committeeId });
    if (entry.visibility === 'committee') {
      const readScope = scopeFor(currentUser.role, 'skills.read');
      if (readScope !== 'all' && readScope !== 'committee') throw new CapabilityError('skills.read');
      if (readScope === 'committee' && member.committeeId !== currentUser.committeeId) {
        throw new CapabilityError('skills.read');
      }
    }
    if (entry.body.trim().length < 15) throw new Error('Write something the member can act on, not a rating.');
    const newEntry: DevelopmentFeedback = {
      ...entry,
      id: `fb_${Date.now()}`,
      at: stamp(),
      committeeId: member.committeeId,
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorRole: currentUser.role,
    };
    setDevelopmentFeedback((prev) => [...prev, newEntry]);
    logAction(
      'Added Development Feedback',
      'user',
      newEntry.id,
      `${newEntry.kind} note for ${member.name} (${newEntry.visibility})`,
    );
  };

  return {
    skillMatrix,
    setSkillMatrix,
    updateMemberSkill,
    addMemberSkill,
    skillRequirements,
    setSkillRequirements,
    addSkillRequirement,
    courses,
    setCourses,
    addCourse,
    courseCompletions,
    setCourseCompletions,
    recordCourseCompletion,
    developmentGoals,
    setDevelopmentGoals,
    addDevelopmentGoal,
    updateDevelopmentGoal,
    developmentFeedback,
    setDevelopmentFeedback,
    addDevelopmentFeedback,
  };
}
