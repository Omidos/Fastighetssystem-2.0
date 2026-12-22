import type { AppUser, Project } from '../types/index.ts';

export function isUserMatch(candidate: string | undefined, user: AppUser): boolean {
  if (!candidate) return false;
  const c = candidate.trim().toLowerCase();
  const full = (user.name || '').trim().toLowerCase();
  const first = full.split(/\s+/)[0] || '';
  const uname = (user.username || '').trim().toLowerCase();
  return c === full || (first.length > 2 && c.includes(first)) || (uname.length > 1 && c === uname);
}

export function isProjectLeader(project: Project, user: AppUser): boolean {
  return isUserMatch(project.projectLeader, user) ||
    Boolean(user.email && project.projectLeaderEmail &&
      project.projectLeaderEmail.toLowerCase() === user.email.toLowerCase());
}
