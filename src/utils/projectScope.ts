import type { AppUser, Project } from '../types/index.ts';

export function isUserMatch(candidate: string | undefined, user: AppUser): boolean {
  if (!candidate) return false;
  const c = candidate.trim().toLowerCase();
  const full = (user.name || '').trim().toLowerCase();
  const first = full.split(/\s+/)[0] || '';
  const uname = (user.username || '').trim().toLowerCase();
  return c === full || (first.length > 2 && c.includes(first)) || (uname.length > 1 && c === uname);
}

/** Projektansvarig: användarkonto-id i första hand, äldre fritext som reserv. */
export function isProjectResponsible(project: Project, user: AppUser): boolean {
  if (project.responsibleUserId) return project.responsibleUserId === user.id;
  return isUserMatch(project.projectLeader, user) ||
    Boolean(user.email && project.projectLeaderEmail &&
      project.projectLeaderEmail.toLowerCase() === user.email.toLowerCase());
}

export function isProjectLeader(project: Project, user: AppUser): boolean {
  return isProjectResponsible(project, user);
}

/** Medverkande lokalsamordnare på projektet. */
export function isProjectMember(project: Project, user: AppUser): boolean {
  return (project.memberUserIds || []).includes(user.id);
}

/** Mina projekt: projektansvarig eller medverkande. */
export function isMyProject(project: Project, user: AppUser): boolean {
  return isProjectResponsible(project, user) || isProjectMember(project, user);
}
