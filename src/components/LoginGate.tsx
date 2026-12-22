import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Link2Off,
  Loader2,
  Lock,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import type { AppUser, AuthMode, BackupBundle } from '../types/index.ts';

declare const __FASTIGHET_BUILD__: {
  version: string;
  revision: string;
  channel: string;
  changedAt: string;
};
import {
  api,
  bootstrapStandaloneAdmin,
  getApiAuthToken,
  loginStandaloneUser,
  startDemoApiSession,
  startStandaloneApiSession,
} from '../services/api.ts';
import { buildInitialBundle } from '../utils/fastighetDomain.ts';
import {
  FileSystemFileHandleLike,
  localFileDb,
  LoginPickedFile,
} from '../utils/localFileDb.ts';
import { isDemoRuntime, isStandaloneHtmlRuntime, readEmbeddedDb } from '../utils/standaloneMode.ts';
import { deriveUsername, parseAnyDatabaseJson } from '../utils/vault.ts';
import { useAutoReconnect } from '../hooks/useAutoReconnect.ts';
import {
  COORDINATOR_START_PRESET,
  MODULE_REGISTRY,
  applyFirstRunSetup,
  type FirstRunSetupInput,
} from '../utils/setupConfig.ts';
import type { ModuleKey } from '../types/index.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { detectBrowserLanguage } from '../i18n/index.ts';
import { FastigheterPilot } from './FastigheterPilot.tsx';

const LocalCoordinator = React.lazy(() =>
  import('./LocalCoordinator.tsx').then(module => ({ default: module.LocalCoordinator }))
);

const STANDALONE_SESSION_KEY = 'omni_standalone_session';
const STANDALONE_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DB_FILE_BYTES = 25 * 1024 * 1024;

function bundleHasAdminCredential(bundle: BackupBundle | null | undefined): boolean {
  const users = Array.isArray(bundle?.data?.users) ? bundle.data.users : [];
  return users.some(
    (u) =>
      u &&
      u.active !== false &&
      (u.role === 'admin' || u.id === 'usr-admin' || deriveUsername(u) === 'admin') &&
      typeof u.passwordHash === 'string' &&
      u.passwordHash.trim().length > 0 &&
      typeof u.passwordSalt === 'string' &&
      u.passwordSalt.trim().length > 0
  );
}

export function saveStandaloneSession(user: AppUser): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      STANDALONE_SESSION_KEY,
      JSON.stringify({ user, expiresAt: Date.now() + STANDALONE_SESSION_TTL_MS })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearStandaloneSession(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STANDALONE_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

function loadStandaloneSession(): AppUser | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STANDALONE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: AppUser; expiresAt?: number };
    if (!parsed?.user?.id || !parsed.expiresAt || Date.now() > parsed.expiresAt) {
      window.localStorage.removeItem(STANDALONE_SESSION_KEY);
      return null;
    }
    return parsed.user;
  } catch {
    return null;
  }
}

export interface LoginGateAuthResult {
  mode: AuthMode;
  user: AppUser;
  token?: string;
  mustChangePassword: boolean;
  fileName?: string | null;
  restored?: boolean;
  fastigheterPilot?: boolean;
}

interface ConnectedDbInfo {
  fileName: string;
  properties: number;
  workorders: number;
  liveLinked: boolean;
}

interface LoginGateProps {
  initialMissingWarning?: string | null;
  onAuthenticated: (result: LoginGateAuthResult) => void | Promise<void>;
  onOpenFaultPortal: () => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({
  initialMissingWarning = null,
  onAuthenticated,
  onOpenFaultPortal,
}) => {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [expressReachable, setExpressReachable] = useState(false);
  const [fastigheterPilot, setFastigheterPilot] = useState(false);
  const [sqliteLocalCoordinator, setSqliteLocalCoordinator] = useState(false);
  const [localCoordinatorReady, setLocalCoordinatorReady] = useState(false);
  const adminOnly = fastigheterPilot;
  const [showPilotAdmin, setShowPilotAdmin] = useState(false);
  const [localSetupAllowed, setLocalSetupAllowed] = useState(false);
  const [serverFileExists, setServerFileExists] = useState(false);
  const [expressInitialized, setExpressInitialized] = useState(false);
  const [envAdminConfigured, setEnvAdminConfigured] = useState(false);
  const [standaloneInitialized, setStandaloneInitialized] = useState(false);
  const [savedFileName, setSavedFileName] = useState<string | null>(null);
  const [connectedDbInfo, setConnectedDbInfo] = useState<ConnectedDbInfo | null>(null);
  const [dbFooterInfo, setDbFooterInfo] = useState<{
    connected: boolean;
    detached: boolean;
    engine: 'sqlite' | 'json';
    fileName: string;
    fileExists: boolean;
  } | null>(null);
  const [dbActionBusy, setDbActionBusy] = useState(false);

  const [missingWarning] = useState<string | null>(initialMissingWarning);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connectingDb, setConnectingDb] = useState(false);

  const [showSetupForm, setShowSetupForm] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupPasswordConfirm, setSetupPasswordConfirm] = useState('');
  const [setupStep, setSetupStep] = useState(1);
  const [setupOrgName, setSetupOrgName] = useState('');
  const [setupOrgCity, setSetupOrgCity] = useState('');
  const [setupContactName, setSetupContactName] = useState('');
  const [setupContactEmail, setSetupContactEmail] = useState('');
  const [setupPasswordless, setSetupPasswordless] = useState(false);
  const [setupVisibleModules, setSetupVisibleModules] = useState<ModuleKey[]>([...COORDINATOR_START_PRESET]);
  const [setupDisabledModules, setSetupDisabledModules] = useState<ModuleKey[]>([]);
  const [coordinatorPasswordless, setCoordinatorPasswordless] = useState(false);
  const [setupLanguage, setSetupLanguage] = useState<string>(() => detectBrowserLanguage());
  const [pendingBundle, setPendingBundle] = useState<BackupBundle | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [pendingHandle, setPendingHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [pendingLastModified, setPendingLastModified] = useState<number>(Date.now());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);

  const localSnap = localFileDb.getSnapshot();
  const canUseDirectFilePicker = localSnap.supported && !localSnap.inIframe;

  const tryRestoreStandaloneSession = async (): Promise<boolean> => {
    const savedUser = loadStandaloneSession();
    if (!savedUser) return false;
    try {
      const cached = await localFileDb.loadLocalCache();
      const embedded = cached ? null : readEmbeddedDb();
      const initialBundle = cached || embedded || buildInitialBundle({ includeBaseData: false });
      const startedUser = startStandaloneApiSession(initialBundle, savedUser.id);
      const resolvedUser = startedUser?.id === savedUser.id ? startedUser : savedUser;
      if (!resolvedUser?.id) return false;
      await onAuthenticated({
        mode: 'standalone',
        user: resolvedUser,
        mustChangePassword: false,
        fileName: null,
        restored: true,
      });
      return true;
    } catch {
      return false;
    }
  };

  const inspectStandaloneState = async () => {
    try {
      const cached = await localFileDb.loadLocalCache();
      const embedded = cached ? null : readEmbeddedDb();
      const bundle = cached || embedded;
      setStandaloneInitialized(bundleHasAdminCredential(bundle));
    } catch {
      setStandaloneInitialized(false);
    }
  };

  const probeServerStatus = async () => {
    if (isDemoRuntime()) {
      // Publik demo: gå direkt in med påhittade exempeldata, utan inloggning
      // eller server. Ändringar lever bara i webbläsarens minne.
      const demoUser = startDemoApiSession('usr-demo-coord');
      await onAuthenticated({
        mode: 'demo',
        user: demoUser,
        mustChangePassword: false,
        fileName: null,
      });
      setLoadingStatus(false);
      return;
    }
    const savedHandle = await localFileDb.peekSavedHandle().catch(() => null);
    setSavedFileName(savedHandle?.fileName || null);

    if (isStandaloneHtmlRuntime()) {
      setExpressReachable(false);
      if (!adminOnly && !sqliteLocalCoordinator && await tryRestoreStandaloneSession()) return;
      if (!adminOnly && !sqliteLocalCoordinator) await inspectStandaloneState();
      setLoadingStatus(false);
      return;
    }
    try {
      const status = await api.getAuthStatus();
      setFastigheterPilot(Boolean(status.fastigheterPilot));
      setSqliteLocalCoordinator(Boolean(status.sqliteLocalCoordinator));
      setLocalCoordinatorReady(Boolean(status.localCoordinatorReady));
      setExpressReachable(true);
      setLocalSetupAllowed(Boolean(status.localSetupAllowed));
      setServerFileExists(Boolean(status.serverFileExists));
      setExpressInitialized(Boolean(status.expressInitialized));
      setEnvAdminConfigured(Boolean(status.envAdminConfigured));
      setCoordinatorPasswordless(Boolean(status.coordinatorPasswordless));
      setDbFooterInfo({
        connected: Boolean(status.dbConnected && !status.dbDetached),
        detached: Boolean(status.dbDetached),
        engine: status.dbEngine || (status.sqliteLocalCoordinator ? 'sqlite' : 'json'),
        fileName: status.dbFileName || (status.sqliteLocalCoordinator ? 'fastighet.db' : 'fastighet-databas.json'),
        fileExists: Boolean(status.dbFileExists),
      });
      const session = await api.getCurrentSession().catch(() => ({ authenticated: false as const }));
      if (session.authenticated && session.user?.id) {
        await onAuthenticated({
          mode: 'express',
          user: session.user,
          token: session.token || getApiAuthToken() || undefined,
          mustChangePassword: Boolean(session.mustChangePassword),
          fileName: null,
          fastigheterPilot: Boolean(status.fastigheterPilot || status.sqliteLocalCoordinator),
          restored: true,
        });
        return;
      }
    } catch {
      setExpressReachable(false);
      if (!adminOnly && !sqliteLocalCoordinator && await tryRestoreStandaloneSession()) return;
      if (!adminOnly && !sqliteLocalCoordinator) await inspectStandaloneState();
    } finally {
      setLoadingStatus(false);
    }
  };

  useAutoReconnect({
    hasPendingReconnect: !expressReachable && !isStandaloneHtmlRuntime(),
    onReconnect: async () => {
      await probeServerStatus();
    },
  });

  useEffect(() => {
    void probeServerStatus();
  }, []);

  const applyPickedDatabaseFile = async (picked: LoginPickedFile) => {
    setErrorMsg(null);
    setConnectingDb(true);
    try {
      if (!picked.rawText.trim()) {
        throw new Error('Den valda databasfilen är tom.');
      }
      const parsed = parseAnyDatabaseJson(picked.rawText);
      const bundle = parsed.bundle;
      const hasCreds = bundleHasAdminCredential(bundle);

      if (expressReachable && !isStandaloneHtmlRuntime()) {
        if (!hasCreds) {
          setPendingBundle(bundle);
          setPendingFileName(picked.fileName);
          setPendingHandle(picked.handle || null);
          setPendingLastModified(picked.lastModified);
          setShowSetupForm(true);
          return;
        }
        try {
          const res = await api.connectDbExpress(bundle);
          setExpressInitialized(true);
          setPendingBundle(null);
          setPendingFileName(null);
          setPendingHandle(null);
          setShowSetupForm(false);
          setConnectedDbInfo({
            fileName: picked.fileName,
            properties: res.counts.properties,
            workorders: res.counts.workorders,
            liveLinked: false,
          });
          setTimeout(() => usernameInputRef.current?.focus(), 0);
        } catch (err) {
          const typedErr = err as Error & { needsAdminPassword?: boolean };
          if (typedErr.needsAdminPassword) {
            setPendingBundle(bundle);
            setPendingFileName(picked.fileName);
            setPendingHandle(picked.handle || null);
            setPendingLastModified(picked.lastModified);
            setShowSetupForm(true);
            return;
          }
          throw err;
        }
        return;
      }

      // Fristående / offline-läge
      startStandaloneApiSession(bundle);
      if (picked.handle) {
        await localFileDb.stageLinkedHandle(picked.handle, bundle, picked.lastModified);
        setSavedFileName(picked.fileName);
      } else {
        await localFileDb.saveLocalCache(bundle);
      }
      if (!hasCreds) {
        setPendingBundle(bundle);
        setPendingFileName(picked.fileName);
        setPendingHandle(picked.handle || null);
        setPendingLastModified(picked.lastModified);
        setShowSetupForm(true);
        return;
      }
      setStandaloneInitialized(true);
      setPendingBundle(null);
      setPendingFileName(null);
      setPendingHandle(null);
      setShowSetupForm(false);
      setConnectedDbInfo({
        fileName: picked.fileName,
        properties: Array.isArray(bundle.data?.properties) ? bundle.data.properties.length : 0,
        workorders: Array.isArray(bundle.data?.workorders) ? bundle.data.workorders.length : 0,
        liveLinked: Boolean(picked.handle),
      });
      setTimeout(() => usernameInputRef.current?.focus(), 0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && !(err instanceof SyntaxError)
          ? err.message
          : 'Kunde inte läsa filen. Kontrollera att den är en giltig FASTIGHETSSYSTEM-databas (.json).'
      );
    } finally {
      setConnectingDb(false);
    }
  };

  const handleConnectDatabaseClick = async () => {
    setErrorMsg(null);
    if (canUseDirectFilePicker) {
      try {
        const picked = await localFileDb.pickFileForLogin();
        if (picked) {
          await applyPickedDatabaseFile(picked);
        }
        return;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        const msg = err instanceof Error ? err.message : '';
        if (
          msg === 'FILE_PICKER_UNAVAILABLE' ||
          name === 'SecurityError' ||
          /cross origin|sub frame/i.test(msg)
        ) {
          fileInputRef.current?.click();
          return;
        }
        setErrorMsg(msg || 'Kunde inte öppna filväljaren.');
        return;
      }
    }
    fileInputRef.current?.click();
  };

  const handleReconnectSavedClick = async () => {
    setErrorMsg(null);
    setConnectingDb(true);
    try {
      const picked = await localFileDb.readSavedHandleForLogin();
      if (!picked) {
        setSavedFileName(null);
        setConnectingDb(false);
        await handleConnectDatabaseClick();
        return;
      }
      await applyPickedDatabaseFile(picked);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte återkoppla sparad databasfil.');
      setConnectingDb(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (file.size > MAX_DB_FILE_BYTES) {
      setErrorMsg('Databasfilen är större än 25 MB.');
      return;
    }
    try {
      const rawText = await file.text();
      await applyPickedDatabaseFile({
        fileName: file.name,
        rawText,
        lastModified: file.lastModified,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte läsa vald fil.');
    }
  };

  const handleSetupAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (setupPassword.length < 8) {
      setErrorMsg('Lösenordet måste vara minst 8 tecken.');
      return;
    }
    if (setupPassword !== setupPasswordConfirm) {
      setErrorMsg('Lösenorden stämmer inte överens.');
      return;
    }

    const setupInput: FirstRunSetupInput = {
      orgName: setupOrgName,
      orgCity: setupOrgCity,
      contactName: setupContactName,
      contactEmail: setupContactEmail,
      coordinatorPasswordless: setupPasswordless,
      coordinatorVisibleModules: setupVisibleModules,
      disabledModules: setupDisabledModules,
      enabledModules: MODULE_REGISTRY.filter((m) => !setupDisabledModules.includes(m.key)).map((m) => m.key),
      language: setupLanguage,
    };
    setSubmitting(true);
    try {
      if (expressReachable && !isStandaloneHtmlRuntime()) {
        const res = await api.bootstrapExpress({
          password: setupPassword,
          includeBaseData: false,
          migrateBundle: pendingBundle,
          setup: setupInput,
        });
        if (!res?.user?.id) {
          throw new Error('Ogiltigt svar från servern vid aktivering. Ladda om sidan och försök igen.');
        }
        await onAuthenticated({
          mode: 'express',
          user: res.user,
          token: res.token,
          mustChangePassword: false,
          fileName: pendingFileName,
          fastigheterPilot: adminOnly || sqliteLocalCoordinator,
        });
        return;
      }

      if (adminOnly) throw new Error('Lokalt Admin-konto kräver kontakt med servern.');
      const initialBundle =
        pendingBundle ||
        (await localFileDb.loadLocalCache()) ||
        readEmbeddedDb() ||
        buildInitialBundle({ includeBaseData: false });
      startStandaloneApiSession(initialBundle);
      const user = await bootstrapStandaloneAdmin(setupPassword);
      const currentConfig = await api.getModuleConfig().catch(() => ({ modules: {}, labels: {} }));
      await api.updateModuleConfig(applyFirstRunSetup(currentConfig, setupInput)).catch(() => undefined);
      if (!user?.id) {
        throw new Error('Kunde inte skapa administratörskontot. Försök igen.');
      }
      if (pendingHandle && pendingBundle) {
        const updatedBundle = await api.getBackup().catch(() => pendingBundle);
        await localFileDb.stageLinkedHandle(pendingHandle, updatedBundle, pendingLastModified);
        localFileDb.scheduleAutoSave();
      }
      saveStandaloneSession(user);
      await onAuthenticated({
        mode: 'standalone',
        user,
        mustChangePassword: false,
        fileName: pendingFileName,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte aktivera Admin-kontot.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setErrorMsg('Ange användarnamn och lösenord.');
      return;
    }

    setSubmitting(true);
    try {
      if (expressReachable && !isStandaloneHtmlRuntime()) {
        const res = await api.loginExpress(cleanUser, password);
        if (!res?.user?.id) {
          throw new Error('Ogiltigt inloggningssvar från servern. Ladda om sidan och försök igen.');
        }
        await onAuthenticated({
          mode: 'express',
          user: res.user,
          token: res.token,
          mustChangePassword: Boolean(res.mustChangePassword),
          fastigheterPilot: adminOnly || sqliteLocalCoordinator,
          fileName: connectedDbInfo?.fileName || null,
        });
        return;
      }

      if (adminOnly || sqliteLocalCoordinator) throw new Error('Inloggning kräver kontakt med den lokala servern.');
      const cached = await localFileDb.loadLocalCache();
      const embedded = cached ? null : readEmbeddedDb();
      const initialBundle = cached || embedded || buildInitialBundle({ includeBaseData: false });
      startStandaloneApiSession(initialBundle);
      const user = await loginStandaloneUser(cleanUser, password);
      if (!user?.id) {
        throw new Error('Kunde inte läsa användarkontot. Försök igen.');
      }
      saveStandaloneSession(user);
      await onAuthenticated({
        mode: 'standalone',
        user,
        mustChangePassword: false,
        fileName: connectedDbInfo?.fileName || null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Fel användarnamn eller lösenord.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!loadingStatus && sqliteLocalCoordinator && !showPilotAdmin) {
    return (
      <React.Suspense fallback={<div role="status">Laddar lokaler…</div>}>
        <LocalCoordinator
          ready={localCoordinatorReady}
          onAdmin={() => { setErrorMsg(null); setShowPilotAdmin(true); }}
        />
      </React.Suspense>
    );
  }
  if (!loadingStatus && fastigheterPilot && !showPilotAdmin) {
    return <FastigheterPilot onAdmin={() => { setErrorMsg(null); setShowPilotAdmin(true); }} />;
  }
  const isExpressMode = expressReachable && !isStandaloneHtmlRuntime();
  const isInitialized = isExpressMode
    ? expressInitialized || envAdminConfigured
    : standaloneInitialized;
  const canConnectAtLogin = !isExpressMode || (localSetupAllowed && !isInitialized && !serverFileExists);
  const showFirstSetup = !isInitialized && (!isExpressMode || localSetupAllowed);

  return (
    <div
      className="ds-shell min-h-dvh flex flex-col justify-between"
      style={{ backgroundColor: 'var(--ds-canvas)', color: 'var(--ds-ink)' }}
    >
      <header className="ds-topbar px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }}
          >
            <Building2 className="w-4 h-4" />
          </span>
          <span className="font-semibold text-sm text-[var(--ds-ink-strong)] truncate">
            Fastigheter
          </span>
        </div>

        {(adminOnly || sqliteLocalCoordinator) ? <button type="button" className="ds-btn-secondary" onClick={() => { setPassword(''); setShowPilotAdmin(false); if (sqliteLocalCoordinator) void probeServerStatus(); }}>Tillbaka till Fastigheter</button> : <button
          type="button"
          onClick={onOpenFaultPortal}
          className="ds-btn-secondary shrink-0"
        >
          <Wrench className="w-4 h-4 text-[var(--ds-accent)]" />
          <span>Felanmälan</span>
        </button>}
      </header>


      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => void handleFileInputChange(e)}
      />

      <main className="flex-1 flex items-center justify-center p-4">
        <div className={`w-full space-y-3 ${showSetupForm ? 'max-w-2xl' : 'max-w-sm'}`}>
          {missingWarning && (
            <div
              role="alert"
              className="p-3 rounded-[10px] border flex items-start gap-2.5 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-warn) 12%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ds-warn)]" />
              <span className="font-medium">{missingWarning}</span>
            </div>
          )}

          {loadingStatus ? (
            <div className="ds-card p-8 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--ds-accent)]" />
            </div>
          ) : showSetupForm ? (
            <form onSubmit={(e) => void handleSetupAdminSubmit(e)} className="ds-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserPlus className="w-4 h-4 text-[var(--ds-accent)] shrink-0" />
                  <h1 className="text-base font-semibold text-[var(--ds-ink-strong)] truncate">
                    Första gången — sätt upp Fastighetssystem
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSetupForm(false);
                    setErrorMsg(null);
                    setPendingBundle(null);
                    setPendingFileName(null);
                    setPendingHandle(null);
                  }}
                  aria-label="Tillbaka"
                  className="ds-raw p-1 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[var(--ds-muted)]">
                {pendingFileName
                  ? `Filen ${pendingFileName} saknar sparat Admin-lösenord. Guiden aktiverar kontot och sparar dina val i databasen.`
                  : 'Tre steg: Admin-lösenord, förvaltning och stad, sedan vilka moduler som ska vara aktiva och synliga för lokalsamordnare. Admin ser alltid alla moduler och kan öppna fler efter hand.'}
              </p>
              <ol className="flex flex-wrap gap-2 text-xs" aria-label="Uppsättningens steg">
                {['1 · Admin', '2 · Förvaltning', '3 · Moduler & inloggning'].map((label, idx) => (
                  <li
                    key={label}
                    aria-current={setupStep === idx + 1 ? 'step' : undefined}
                    className={`px-2 py-1 rounded-full border ${setupStep === idx + 1 ? 'font-bold' : 'opacity-70'}`}
                  >
                    {label}
                  </li>
                ))}
              </ol>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[10px] border flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    aria-label="Stäng"
                    className="ds-raw p-1 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {setupStep === 1 && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="setup-admin-password" className="block text-xs font-medium mb-1">
                    Nytt Admin-lösenord (minst 8 tecken, användarnamn: admin)
                  </label>
                  <input
                    id="setup-admin-password"
                    type="password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    minLength={8}
                    required
                    autoFocus
                    autoComplete="new-password"
                    className="ds-input w-full rounded-lg border"
                    style={{ borderColor: 'var(--ds-border, #94a3b8)' }}
                  />
                </div>
                <div>
                  <label htmlFor="setup-admin-confirm" className="block text-xs font-medium mb-1">
                    Upprepa lösenord
                  </label>
                  <input
                    id="setup-admin-confirm"
                    type="password"
                    value={setupPasswordConfirm}
                    onChange={(e) => setSetupPasswordConfirm(e.target.value)}
                    minLength={8}
                    required
                    autoComplete="new-password"
                    className="ds-input w-full rounded-lg border"
                    style={{ borderColor: 'var(--ds-border, #94a3b8)' }}
                  />
                </div>
              </div>
              )}

              {setupStep === 2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-medium">Förvaltning / organisation
                    <input value={setupOrgName} onChange={(e) => setSetupOrgName(e.target.value)} placeholder="T.ex. Fastighetsförvaltningen" className="ds-input w-full mt-1" />
                  </label>
                  <label className="block text-xs font-medium">Stad / kommun
                    <input value={setupOrgCity} onChange={(e) => setSetupOrgCity(e.target.value)} placeholder="T.ex. Exempelstad" className="ds-input w-full mt-1" />
                  </label>
                  <label className="block text-xs font-medium">Kontaktperson
                    <input value={setupContactName} onChange={(e) => setSetupContactName(e.target.value)} className="ds-input w-full mt-1" />
                  </label>
                  <label className="block text-xs font-medium">Kontakt-e-post
                    <input type="email" value={setupContactEmail} onChange={(e) => setSetupContactEmail(e.target.value)} placeholder="namn@exempel.se" className="ds-input w-full mt-1" />
                  </label>
                  <label className="block text-xs font-medium">Standardspråk / Default language
                    <select value={setupLanguage} onChange={(e) => setSetupLanguage(e.target.value)} className="ds-input w-full mt-1">
                      <option value="sv">Svenska (standard i Sverige)</option>
                      <option value="en">English</option>
                    </select>
                    <span className="block text-[11px] text-[var(--ds-muted)] mt-1">
                      Systemet känner av språket automatiskt: svenska i Sverige, engelska för alla andra tillsvidare. Varje användare kan byta själv.
                    </span>
                  </label>
                  <p className="text-xs text-[var(--ds-muted)] sm:col-span-2">
                    Uppgifterna sparas i databasen och följer med synk, export och migrering. Inga riktiga personuppgifter behövs för att testa.
                  </p>
                </div>
              )}

              {setupStep === 3 && (
                <div className="space-y-3">
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={setupPasswordless} onChange={(e) => setSetupPasswordless(e.target.checked)} className="mt-1" />
                    <span>
                      <strong>Lokalsamordnare loggar in utan lösenord</strong>
                      <span className="block text-xs text-[var(--ds-muted)]">
                        Bekvämt vid start, men bara på betrott lokalt nätverk. Exponera aldrig servern
                        (HOST=0.0.0.0 eller internet) med detta påslaget — då kan vem som når sidan
                        agera lokalsamordnare i de öppnade modulerna.
                      </span>
                    </span>
                  </label>
                  <p className="text-xs text-[var(--ds-muted)]">
                    Välj vilka moduler lokalsamordnaren ser från början. Exempelstarten är bara
                    sökning på fastigheter och verksamheter — där kan lokalsamordnaren ändra,
                    arkivera och lägga till. Admin ser alltid alla moduler och öppnar fler efter
                    hand under Inställningar → Moduler. Stäng av moduler ni inte behöver alls.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
                    {MODULE_REGISTRY.filter((m) => m.key !== 'settings').map((mod) => {
                      const visible = setupVisibleModules.includes(mod.key);
                      const disabled = setupDisabledModules.includes(mod.key);
                      return (
                        <div key={mod.key} className="border rounded-lg p-2 space-y-1">
                          <p className="text-xs font-bold">{mod.label}</p>
                          <p className="text-[11px] text-[var(--ds-muted)]">{mod.description}</p>
                          <label className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={visible}
                              disabled={disabled}
                              onChange={(e) => setSetupVisibleModules((prev) => e.target.checked ? [...new Set([...prev, mod.key])] : prev.filter((k) => k !== mod.key))}
                            />
                            Synlig för lokalsamordnare
                          </label>
                          <label className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={disabled}
                              onChange={(e) => {
                                setSetupDisabledModules((prev) => e.target.checked ? [...new Set([...prev, mod.key])] : prev.filter((k) => k !== mod.key));
                                if (e.target.checked) setSetupVisibleModules((prev) => prev.filter((k) => k !== mod.key));
                              }}
                            />
                            Stäng av modulen helt
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                {setupStep > 1 && (
                  <button type="button" disabled={submitting} onClick={() => setSetupStep((s) => s - 1)} className="ds-btn-secondary flex-1">
                    Föregående
                  </button>
                )}
                {setupStep < 3 ? (
                  <button
                    type="button"
                    className="ds-btn-primary flex-1"
                    onClick={() => {
                      if (setupStep === 1 && (setupPassword.length < 8 || setupPassword !== setupPasswordConfirm)) {
                        setErrorMsg('Lösenordet måste vara minst 8 tecken och stämma överens.');
                        return;
                      }
                      setErrorMsg(null);
                      setSetupStep((s) => s + 1);
                    }}
                  >
                    Nästa
                  </button>
                ) : (
                  <button type="submit" disabled={submitting} className="ds-btn-primary flex-1">
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                    <span>Aktivera och logga in som Admin</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => { setShowSetupForm(false); setSetupStep(1); setErrorMsg(null); }}
                  className="ds-btn-secondary flex-1"
                >
                  Avbryt
                </button>
              </div>
            </form>
          ) : showFirstSetup ? (
            <div className="ds-card p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-[var(--ds-accent)] shrink-0" />
                <h1 className="text-base font-semibold text-[var(--ds-ink-strong)]">
                  Koppla databas
                </h1>
              </div>

              <p className="text-xs text-[var(--ds-muted)]">
                {serverFileExists ? 'En arbetsfil är redan vald. Aktivera Admin för den filen.' : <>Ingen databas med konton är laddad ännu. Koppla din befintliga{' '}
                <span className="font-mono text-[11px] text-[var(--ds-ink)]">fastighet-databas.json</span>{' '}
                för att logga in med ditt befintliga lösenord, eller skapa ett nytt Admin-lösenord.</>}
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[10px] border flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    aria-label="Stäng"
                    className="ds-raw p-1 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {canConnectAtLogin && savedFileName && canUseDirectFilePicker && (
                  <button
                    type="button"
                    disabled={connectingDb}
                    onClick={() => void handleReconnectSavedClick()}
                    className="ds-btn-primary w-full"
                  >
                    {connectingDb ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Database className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">Återkoppla {savedFileName}</span>
                  </button>
                )}

                {canConnectAtLogin && (
                <button
                  type="button"
                  disabled={connectingDb}
                  onClick={() => void handleConnectDatabaseClick()}
                  className={
                    savedFileName && canUseDirectFilePicker
                      ? 'ds-btn-secondary w-full'
                      : 'ds-btn-primary w-full'
                  }
                >
                  {connectingDb ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FolderOpen className="w-4 h-4 shrink-0" />
                  )}
                  <span>Koppla databasfil (.json)</span>
                </button>
                )}

                <button
                  type="button"
                  disabled={connectingDb}
                  onClick={() => {
                    setErrorMsg(null);
                    setPendingBundle(null);
                    setPendingFileName(null);
                    setPendingHandle(null);
                    setShowSetupForm(true);
                  }}
                  className="ds-btn-secondary w-full"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Aktivera nytt Admin-konto</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="ds-card p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-[var(--ds-accent)] shrink-0" />
                <h1 className="text-base font-semibold text-[var(--ds-ink-strong)]">{adminOnly ? 'Logga in som admin' : 'Logga in'}</h1>
              </div>

              {connectedDbInfo && (
                <div
                  className="p-2.5 rounded-[10px] border flex items-start gap-2 text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-ok) 10%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-ok) 32%, transparent)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ds-ok)]" />
                  <div className="min-w-0">
                    <div className="font-medium truncate">Kopplad: {connectedDbInfo.fileName}</div>
                    <div className="text-[11px] text-[var(--ds-muted)]">
                      {connectedDbInfo.properties} lokaler · {connectedDbInfo.workorders} ärenden
                      {connectedDbInfo.liveLinked ? ' · Direktkopplad' : ''}
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[10px] border flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    aria-label="Stäng"
                    className="ds-raw p-1 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-medium mb-1">
                    Användarnamn eller e-post
                  </label>
                  <input
                    ref={usernameInputRef}
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    autoFocus
                    autoComplete="username"
                    className="ds-input w-full rounded-lg border"
                    style={{ borderColor: 'var(--ds-border, #94a3b8)' }}
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium mb-1">
                    Lösenord
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      className="ds-input w-full rounded-lg border"
                      style={{ borderColor: 'var(--ds-border, #94a3b8)', paddingRight: 40 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Dölj lösenord' : 'Visa lösenord'}
                      className="ds-raw absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button type="submit" disabled={submitting} className="ds-btn-primary w-full">
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                <span>Logga in</span>
              </button>

              {coordinatorPasswordless && expressReachable && (
                <button
                  type="button"
                  disabled={submitting}
                  className="ds-btn-secondary w-full"
                  onClick={async () => {
                    setSubmitting(true);
                    setErrorMsg(null);
                    try {
                      const res = await api.coordinatorLoginExpress();
                      await onAuthenticated({
                        mode: 'express',
                        user: res.user,
                        token: res.token,
                        mustChangePassword: false,
                        fileName: null,
                      });
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte logga in som lokalsamordnare.');
                    } finally { setSubmitting(false); }
                  }}
                >
                  Logga in som Lokalsamordnare (utan lösenord)
                </button>
              )}

              {canConnectAtLogin && (
                <div
                  className="pt-3 border-t flex flex-col gap-2"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <button
                    type="button"
                    disabled={connectingDb || submitting}
                    onClick={() => void handleConnectDatabaseClick()}
                    className="ds-btn-secondary w-full"
                  >
                    {connectingDb ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FolderOpen className="w-4 h-4 shrink-0" />
                    )}
                    <span>Byt databasfil (.json)</span>
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </main>

      <footer className="border-t border-[var(--ds-border)] bg-[var(--ds-surface-solid)] px-3 py-2 text-xs text-[var(--ds-muted)] sm:px-6">
        <div className="ds-main-container mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <LanguageSwitcher />
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-medium text-[var(--ds-ink)]">
              Version {typeof __FASTIGHET_BUILD__ !== 'undefined' ? __FASTIGHET_BUILD__.version : 'okänd'}
              {typeof __FASTIGHET_BUILD__ !== 'undefined' && __FASTIGHET_BUILD__.revision ? ` · ${__FASTIGHET_BUILD__.revision}` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5" aria-label="Databasstatus">
              <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {isExpressMode ? (
                dbFooterInfo?.connected ? (
                  <span className="text-[var(--ds-ink-strong)]">
                    {dbFooterInfo.fileName} ({dbFooterInfo.engine === 'sqlite' ? 'SQLite' : 'JSON'})
                  </span>
                ) : (
                  <span className="font-medium text-[var(--ds-danger)]">
                    Ingen databas ansluten (tomt läge)
                  </span>
                )
              ) : connectedDbInfo ? (
                <span className="text-[var(--ds-ink-strong)]">{connectedDbInfo.fileName}</span>
              ) : savedFileName ? (
                <span>{savedFileName} (ej kopplad)</span>
              ) : (
                <span className="font-medium text-[var(--ds-danger)]">Ingen databas ansluten</span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={dbActionBusy || connectingDb || submitting}
              onClick={() => {
                void (async () => {
                  setErrorMsg(null);
                  if (isExpressMode && dbFooterInfo?.fileExists && dbFooterInfo.detached) {
                    setDbActionBusy(true);
                    try {
                      await api.connectDatabaseExpress();
                      await probeServerStatus();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte koppla databasen.');
                    } finally {
                      setDbActionBusy(false);
                    }
                    return;
                  }
                  await handleConnectDatabaseClick();
                })();
              }}
              className="ds-btn-secondary !px-2.5 !py-1 text-xs inline-flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Koppla DB</span>
            </button>

            <button
              type="button"
              disabled={
                dbActionBusy ||
                connectingDb ||
                submitting ||
                (isExpressMode ? !dbFooterInfo?.connected : !connectedDbInfo && !savedFileName)
              }
              onClick={() => {
                void (async () => {
                  setErrorMsg(null);
                  setDbActionBusy(true);
                  try {
                    if (isExpressMode) {
                      await api.disconnectDatabaseExpress();
                      setConnectedDbInfo(null);
                      await probeServerStatus();
                    } else {
                      await localFileDb.unlinkFile();
                      setConnectedDbInfo(null);
                      setSavedFileName(null);
                      await inspectStandaloneState();
                    }
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Kunde inte koppla bort databasen.');
                  } finally {
                    setDbActionBusy(false);
                  }
                })();
              }}
              className="ds-btn-secondary !px-2.5 !py-1 text-xs inline-flex items-center gap-1.5"
            >
              <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Koppla bort</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export const PasswordChangeModal: React.FC<{
  isOpen: boolean;
  forced?: boolean;
  userName: string;
  onClose?: () => void;
  onSavePassword: (newPassword: string) => Promise<void>;
}> = ({ isOpen, forced = false, userName, onClose, onSavePassword }) => {
  const [pw, setPw] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pw.length < 8) {
      setErr('Lösenordet måste vara minst 8 tecken.');
      return;
    }
    if (pw !== pwConfirm) {
      setErr('Lösenorden stämmer inte överens.');
      return;
    }
    setSaving(true);
    try {
      await onSavePassword(pw);
      setPw('');
      setPwConfirm('');
      onClose?.();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Kunde inte spara nytt lösenord.');
    } finally {
      setSaving(false);
    }
  };

  return typeof document !== 'undefined' ? createPortal(
    <div
      className="ds-modal-backdrop"
      onClick={() => {
        if (!forced) onClose?.();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="ds-modal-panel max-w-sm"
      >
        <div className="px-4 py-3 border-b border-[var(--ds-border)] flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
            {forced ? `Nytt lösenord (${userName})` : 'Byt lösenord'}
          </h2>
          {!forced && onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Stäng" aria-label="Stäng"
              className="ds-icon-btn ds-btn-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-[var(--ds-ink-muted)] mb-1">Nytt lösenord (minst 8 tecken)</label>
            <input
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              minLength={8}
              required
              autoFocus
              autoComplete="new-password"
              className="ds-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--ds-ink-muted)] mb-1">Upprepa lösenord</label>
            <input
              type="password"
              value={pwConfirm}
              onChange={(e) => setPwConfirm(e.target.value)}
              minLength={8}
              required
              autoComplete="new-password"
              className="ds-input"
            />
          </div>
          {err && <p className="text-xs font-medium text-[var(--ds-danger)]">{err}</p>}
        </div>

        <div className="px-4 py-3 border-t border-[var(--ds-border)] flex justify-end">
          <button type="submit" disabled={saving} className="ds-btn-primary">
            {saving ? 'Sparar...' : 'Spara'}
          </button>
        </div>
      </form>
    </div>
    , document.body
  ) : null;
};
