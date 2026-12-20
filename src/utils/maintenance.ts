/**
 * Underhållsläge och självläkning — ren logik, testbar utan server.
 *
 * Admin kan slå på "Underhåll pågår" direkt eller schemalägga det.
 * Icke-admin möts av en vänlig underhållssida; admin kan alltid logga in
 * och arbeta. Kommande underhåll visas som notis i förväg.
 */

export interface MaintenanceConfig {
  /** Underhåll pågår just nu (manuellt påslaget av admin). */
  active?: boolean;
  /** Meddelande till kollegorna, enkelt språk utan tekniska ord. */
  message?: string;
  /** När systemet beräknas vara tillbaka (ISO), visas för kollegorna. */
  expectedBackAt?: string;
  /** Schemalagt underhåll: start (ISO). Notis visas i förväg. */
  scheduledStartAt?: string;
  /** Schemalagt underhåll: slut (ISO). Auto-aktiveras vid start. */
  scheduledEndAt?: string;
  scheduledMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MaintenanceStatus {
  /** Underhåll pågår nu — icke-admin spärras. */
  active: boolean;
  /** Kommande underhåll finns schemalagt (notis i förväg). */
  scheduled: boolean;
  message: string;
  expectedBackAt: string | null;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  source: 'manual' | 'scheduled' | 'none';
}

const DEFAULT_MESSAGE =
  'Underhåll pågår. Systemet är snart tillbaka — försök igen om en stund.';

function validIso(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export function sanitizeMaintenanceConfig(input: unknown): MaintenanceConfig | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
  return {
    active: raw.active === true,
    message: text(raw.message, 500),
    expectedBackAt: validIso(raw.expectedBackAt) || undefined,
    scheduledStartAt: validIso(raw.scheduledStartAt) || undefined,
    scheduledEndAt: validIso(raw.scheduledEndAt) || undefined,
    scheduledMessage: text(raw.scheduledMessage, 500),
    updatedAt: validIso(raw.updatedAt) || undefined,
    updatedBy: text(raw.updatedBy, 80),
  };
}

export function evaluateMaintenance(
  config: MaintenanceConfig | undefined,
  now: Date = new Date()
): MaintenanceStatus {
  const cfg = sanitizeMaintenanceConfig(config) || {};
  const nowMs = now.getTime();
  const start = cfg.scheduledStartAt ? Date.parse(cfg.scheduledStartAt) : NaN;
  const end = cfg.scheduledEndAt ? Date.parse(cfg.scheduledEndAt) : NaN;
  const inScheduledWindow =
    !Number.isNaN(start) && nowMs >= start && (Number.isNaN(end) || nowMs < end);
  const scheduledUpcoming = !Number.isNaN(start) && nowMs < start;

  if (cfg.active) {
    return {
      active: true,
      scheduled: scheduledUpcoming,
      message: cfg.message || DEFAULT_MESSAGE,
      expectedBackAt: cfg.expectedBackAt || null,
      scheduledStartAt: cfg.scheduledStartAt || null,
      scheduledEndAt: cfg.scheduledEndAt || null,
      source: 'manual',
    };
  }
  if (inScheduledWindow) {
    return {
      active: true,
      scheduled: false,
      message: cfg.scheduledMessage || cfg.message || DEFAULT_MESSAGE,
      expectedBackAt: cfg.scheduledEndAt || cfg.expectedBackAt || null,
      scheduledStartAt: cfg.scheduledStartAt || null,
      scheduledEndAt: cfg.scheduledEndAt || null,
      source: 'scheduled',
    };
  }
  return {
    active: false,
    scheduled: scheduledUpcoming,
    message: scheduledUpcoming
      ? cfg.scheduledMessage || cfg.message || DEFAULT_MESSAGE
      : cfg.message || DEFAULT_MESSAGE,
    expectedBackAt: cfg.expectedBackAt || null,
    scheduledStartAt: cfg.scheduledStartAt || null,
    scheduledEndAt: cfg.scheduledEndAt || null,
    source: 'none',
  };
}

/** Får rollen använda systemet under pågående underhåll? Admin alltid. */
export function maintenanceAllowsRole(status: MaintenanceStatus, role?: string): boolean {
  return !status.active || role === 'admin';
}

/** Watchdog: väntetid före omstart, växer med varje försök (backoff). */
export function watchdogBackoffMs(attempt: number, baseMs = 2000, maxMs = 60000): number {
  const safeAttempt = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(maxMs, baseMs * 2 ** safeAttempt);
}

/** Watchdog: ge upp efter för många omstarter inom tidsfönstret. */
export function watchdogShouldGiveUp(
  restartTimestamps: number[],
  now: number,
  maxRestarts = 5,
  windowMs = 10 * 60 * 1000
): boolean {
  const recent = restartTimestamps.filter((t) => now - t < windowMs);
  return recent.length >= maxRestarts;
}

export type PortDecision =
  | { action: 'start'; port: number }
  | { action: 'already-running'; port: number }
  | { action: 'use-next-port'; port: number; reason: string }
  | { action: 'fail'; reason: string };

/**
 * Portval utan tekniskt kunnande: körs systemet redan öppnas bara
 * webbläsaren; är porten upptagen av annat program väljs nästa lediga.
 */
export function decidePort(input: {
  preferredPort: number;
  /** 'free' | 'fastighet' (vår server svarar) | 'other' (annat program) | 'unknown' */
  probe: (port: number) => 'free' | 'fastighet' | 'other' | 'unknown';
  maxTries?: number;
}): PortDecision {
  const maxTries = input.maxTries ?? 6;
  for (let i = 0; i < maxTries; i++) {
    const port = input.preferredPort + i;
    const kind = input.probe(port);
    if (kind === 'fastighet') return { action: 'already-running', port };
    if (kind === 'free') {
      return i === 0
        ? { action: 'start', port }
        : {
            action: 'use-next-port',
            port,
            reason: `Port ${input.preferredPort} används av ett annat program. Systemet startar på port ${port} i stället — du behöver inte göra något.`,
          };
    }
    // 'other' eller 'unknown': prova nästa port, stoppa aldrig andras program.
  }
  return {
    action: 'fail',
    reason:
      'Systemet kunde inte starta eftersom flera portar är upptagna. Stäng andra program och dubbelklicka på ikonen igen, eller kontakta admin.',
  };
}
