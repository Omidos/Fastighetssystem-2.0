export type UpdatePresentationStatus = {
  state: string;
  targetVersion: string | null;
  updatedAt: string | null;
};

const normalize = (version: string | null | undefined) => (version || '').replace(/^v/i, '');
const valid = (version: string) => /^\d{4}\.\d{2}\.\d{2}-\d{4}$/.test(version);

export function isActiveUpdate(status: UpdatePresentationStatus | null | undefined, now = Date.now()): boolean {
  if (!status || !['checking', 'downloading', 'verifying', 'backing_up', 'stopping', 'replacing', 'restarting'].includes(status.state)) return false;
  const time = Date.parse(status.updatedAt || '');
  return Number.isFinite(time) && time <= now + 5000 && now - time < 15 * 60_000;
}

export function confirmsUpdatedVersion(version: string | null | undefined, target: string | null, initial: string): boolean {
  const actual = normalize(version), expected = normalize(target), previous = normalize(initial);
  return valid(actual) && valid(expected) && actual >= expected && actual !== previous;
}

export function isCurrentAttempt(status: UpdatePresentationStatus | null | undefined, startedAt: number): boolean {
  if (!status) return false;
  const at = Date.parse(status.updatedAt || '');
  return Number.isFinite(at) && at >= startedAt - 1000;
}
