import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../services/api.ts';
import { confirmsUpdatedVersion, isActiveUpdate, isCurrentAttempt } from '../utils/selfUpdatePresentation.ts';

declare const __FASTIGHET_BUILD__: { version?: string } | undefined;

type UpdateStatusRecord = {
  state: string;
  step: number;
  totalSteps: number;
  message: string;
  currentVersion: string | null;
  targetVersion: string | null;
  error: string | null;
  updatedAt: string | null;
};

type UpdateCheckResponse = Awaited<ReturnType<typeof api.checkSelfUpdate>>;

const UPDATE_STEPS: Array<{ step: number; label: string; detail: string }> = [
  { step: 1, label: 'Kontrollerar version', detail: 'Läser senaste publika release från GitHub — inget konto behövs' },
  { step: 2, label: 'Laddar ner paket', detail: 'Hämtar uppdateringen från GitHub' },
  { step: 3, label: 'Verifierar SHA-256', detail: 'Kontrollerar kontrollsumma och arkivinnehåll innan något ändras' },
  { step: 4, label: 'Säkerhetskopierar', detail: 'Stoppar servern säkert och tar backup av vald databas till backup/' },
  { step: 5, label: 'Byter applikationsfiler', detail: 'Ersätter enbart app/ — fastighet.db, data/ och backup/ lämnas orörda' },
  { step: 6, label: 'Startar om & verifierar', detail: 'Startar lokal server och laddar om webbläsaren vid /api/health' },
];

export const SystemUpdatePanel: React.FC = () => {
  const [checkData, setCheckData] = useState<UpdateCheckResponse | null>(null);
  const [status, setStatus] = useState<UpdateStatusRecord | null>(null);
  const [checking, setChecking] = useState(false);
  const [startingAuth, setStartingAuth] = useState(false);
  const [authNotice, setAuthNotice] = useState<{
    message: string;
    userCode?: string;
    verificationUrl?: string;
  } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const initialVersionRef = useRef<string>('');
  const pollGeneration = useRef(0);

  const stopPolling = () => {
    pollGeneration.current += 1;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    void handleCheck();
    return () => stopPolling();
  }, []);

  const handleCheck = async () => {
    setChecking(true);
    setErrorMsg(null);
    try {
      const data = await api.checkSelfUpdate();
      setCheckData(data);
      setStatus(null);
      initialVersionRef.current = data.currentVersion;
      if (isActiveUpdate(data.status) && data.updateAvailable) {
        setStatus(data.status);
        setUpdating(true);
        beginPollingUpdate(data.status.targetVersion || data.latestTag, Date.parse(data.status.updatedAt || ''), true);
      }
      if (data.status?.state === 'error' && data.status.targetVersion === data.latestTag) {
        setErrorMsg(data.status.message || 'Senaste uppdateringsförsöket avbröts. Läs data/update-status.json lokalt.');
      }
      if (data.error) {
        setErrorMsg(data.error);
      }
    } catch (err: unknown) {
      setCheckData(null);
      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte söka efter uppdatering.');
    } finally {
      setChecking(false);
    }
  };

  const handleWebLogin = async () => {
    setStartingAuth(true);
    setErrorMsg(null);
    try {
      const res = await api.startSelfUpdateGhAuth();
      setAuthNotice({
        message: res.message,
        userCode: res.userCode,
        verificationUrl: res.verificationUrl,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Kunde inte starta GitHub webbinloggning.');
    } finally {
      setStartingAuth(false);
    }
  };

  const beginPollingUpdate = (expectedTargetVersion: string | null, startedAt: number, accepted: boolean) => {
    stopPolling();
    const generation = pollGeneration.current;
    const pollingSince = Date.now();
    let offline = false;
    let returnedAt = 0;
    const poll = async () => {
      if (generation !== pollGeneration.current) return;
      try {
        const res = await api.getSelfUpdateStatus();
        if (generation !== pollGeneration.current) return;
        const st = res.status;
        if (isCurrentAttempt(st, startedAt) && st.state !== 'idle') {
          accepted = true;
          setStatus(st);
          if (st.state === 'error') {
            stopPolling();
            setUpdating(false);
            setReconnecting(false);
            setErrorMsg(st.message || st.error || 'Uppdateringen misslyckades.');
            return;
          }
        }
        setReconnecting(false);
      } catch {
        if (generation !== pollGeneration.current) return;
        setReconnecting(true);
      }
      // A responding server alone is not evidence that the new app was installed.
      const health = await api.probeHealth().catch(() => ({ ok: false, version: undefined }));
      if (generation !== pollGeneration.current) return;
      if (health.ok && confirmsUpdatedVersion(health.version, expectedTargetVersion, initialVersionRef.current)) {
        stopPolling();
        window.location.reload();
        return;
      }
      if (!health.ok) offline = true;
      if (offline && health.ok && health.version === initialVersionRef.current) {
        returnedAt ||= Date.now();
        if (Date.now() - returnedAt > 8000) {
          stopPolling();
          setUpdating(false);
          setReconnecting(false);
          setErrorMsg('Föregående version svarar igen. Kontrollera data/update-status.json och data/last-start-error.log i den lokala mappen. Radera inga databasfiler.');
          return;
        }
      }
      const elapsed = Date.now() - pollingSince;
      if ((!accepted && elapsed > 20_000) || elapsed > 15 * 60_000) {
        stopPolling();
        setUpdating(false);
        setReconnecting(false);
        setStatus(null);
        setErrorMsg(accepted
          ? 'Uppdateringen kunde inte verifieras. Kontrollera versionen genom att ladda om sidan.'
          : 'Kunde inte bekräfta att uppdateringen startade. Ladda om sidan och kontrollera installerad version.');
        return;
      }
      pollTimerRef.current = window.setTimeout(poll, 1500);
    };
    void poll();
  };

  const handleApplyUpdate = async () => {
    if (!checkData?.canAutoUpdate || updating) return;
    if (!window.confirm('Spara ditt arbete. Meddela kollegorna via Teams att de ska spara, kontrollera synken och stänga Fastighetssystem. Fortsätt först när alla är klara. Programmet uppdateras på den här datorn. Starta uppdateringen nu?')) return;
    const targetTag = checkData.latestTag;
    const startedAt = Date.now();
    setErrorMsg(null);
    setUpdating(true);
    setReconnecting(false);
    setStatus(null);
    try {
      const res = await api.applySelfUpdate(targetTag);
      if (res.status) setStatus(res.status);
      beginPollingUpdate(targetTag, startedAt, true);
    } catch (err: unknown) {
      // The launcher may have stopped the server before the response reached us.
      // Poll before declaring failure, but never start a second update automatically.
      if (err instanceof Error && (err.message.includes('Kunde inte nå FASTIGHETSSYSTEM-servern') || err.message.includes('bekräfta att uppdateringen startade'))) {
        setReconnecting(true);
        beginPollingUpdate(targetTag, startedAt, false);
      } else {
        setUpdating(false);
        setErrorMsg(err instanceof Error ? err.message : 'Kunde inte starta uppdateringen.');
      }
    }
  };

  const currentVersion = checkData?.currentVersion || (typeof __FASTIGHET_BUILD__ !== 'undefined' ? __FASTIGHET_BUILD__.version : 'okänd');
  const latestTag = checkData?.latestTag || null;
  const updateAvailable = Boolean(checkData?.updateAvailable);
  const currentStep = Math.max(1, Math.min(status?.step || 1, UPDATE_STEPS.length));
  const checked = Boolean(checkData?.latestTag) && !checking && !checkData?.error;
  const updateReady = checked && updateAvailable && !updating;

  return (
    <div className="space-y-3">
      <section className="ds-card p-5 space-y-4" aria-label="Systemuppdatering">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold flex items-center gap-2"><ArrowUpCircle className="w-5 h-5" /> Systemuppdatering</h2>
          <IconActionButton action="refresh" type="button" onClick={handleCheck} disabled={checking || updating} className="ds-btn-secondary inline-flex items-center gap-2 text-sm">
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Söker…' : 'Sök efter uppdatering'}
          </IconActionButton>
        </div>

        {updating ? (
          <div className="rounded-xl border border-sky-300 bg-sky-50 text-sky-950 p-4 space-y-3" role="status" aria-live="polite">
            <div className="flex items-center gap-2 font-semibold"><Loader2 className="w-5 h-5 animate-spin shrink-0" /> Uppdaterar till {latestTag || 'senaste versionen'}…</div>
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span>{reconnecting ? 'Kontakt saknas under omstart. Senast bekräftade steg visas.' : UPDATE_STEPS[currentStep - 1].label}</span>
              <span>Steg {currentStep} av {UPDATE_STEPS.length}</span>
            </div>
            <progress className="block h-2 w-full accent-sky-600" max={UPDATE_STEPS.length} value={currentStep - 1} aria-label="Uppdateringsförlopp" />
            <p className="text-sm">{reconnecting ? 'Starta inte en ny uppdatering. Vid längre avbrott, läs state och message i data/update-status.json i den lokala appmappen.' : 'Låt systemet slutföra uppdateringen. Sidan laddas om automatiskt.'}</p>
          </div>
        ) : updateReady ? (
          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 text-amber-950 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4" role="status" aria-live="polite">
            <div className="flex items-start gap-3 min-w-0">
              <ArrowUpCircle className="w-8 h-8 shrink-0 text-amber-700" />
              <div>
                <h3 className="font-bold leading-tight" style={{ fontSize: 'clamp(1.35rem, 3vw, 1.65rem)', color: 'inherit', fontWeight: 700 }}>Ny uppdatering tillgänglig!</h3>
                <p className="mt-1 text-sm font-medium">Installerad: {currentVersion} · Ny version: {latestTag}</p>
              </div>
            </div>
            {!checkData?.canAutoUpdate && checkData?.releaseUrl ? (
              <a href={checkData.releaseUrl} className="ds-btn-secondary" target="_blank" rel="noopener noreferrer">Öppna releasen</a>
            ) : <button type="button" onClick={handleApplyUpdate} disabled={!checkData?.canAutoUpdate} className="ds-btn-primary inline-flex justify-center items-center gap-2 text-base font-semibold min-h-11 shrink-0 disabled:opacity-50">
              <Download className="w-5 h-5" /> Uppdatera nu
            </button>}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
            {checking ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : checked ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{checking ? 'Kontrollerar senaste version…' : checked ? 'Du har den senaste versionen.' : 'Senaste version kunde inte kontrolleras.'} <span className="ds-muted">Installerad: {currentVersion}</span></span>
          </div>
        )}

        {!updating && updateReady && !checkData?.canAutoUpdate && (
          <p className="text-sm" role="alert">{!checkData?.launcherFound ? 'Startfilen fastighet-start.cjs saknas. Starta från det portabla paketet.' : !checkData?.hasMatchingAsset ? 'Paket eller kontrollsumma saknas. Öppna releasen för manuell uppdatering.' : 'Kontrollera nätverket.'}</p>
        )}

        {/* GitHub CLI Web Login fallback */}
        {checkData && !checkData.ghAuthenticated && checkData.error && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <KeyRound className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">GitHub CLI (<code>gh</code>) är inte inloggat</div>
                <p className="mt-0.5 text-amber-800">
                  Releasen är publik och kräver normalt inget konto. Inloggning är bara en reservväg om den publika hämtningen misslyckas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleWebLogin}
              disabled={startingAuth || !checkData.ghAvailable}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs shrink-0"
            >
              {startingAuth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              <span>Logga in på GitHub (webb)</span>
            </button>
          </div>
        )}

        {authNotice && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900 space-y-1.5">
            <div className="font-semibold">{authNotice.message}</div>
            {authNotice.userCode && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="font-mono text-sm font-bold px-2.5 py-1 rounded bg-white border border-sky-200">
                  {authNotice.userCode}
                </span>
                {authNotice.verificationUrl && (
                  <a
                    href={authNotice.verificationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium underline"
                  >
                    <span>Öppna GitHub-verifiering</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && !updating && (
          <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 flex items-start gap-2 text-sm text-rose-950">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {checkData?.releaseUrl && (
            <a href={checkData.releaseUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline font-medium">
              Versionsnoteringar <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer">Tekniska detaljer</summary>
            <div className="mt-2 space-y-1">
              <p>Installerad: {currentVersion} · Senaste: {latestTag || 'Okänd'}</p>
              <p className="flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 shrink-0" /> SHA-256 och backup före uppdatering. Databasen och arbetsfilerna skrivs inte över.</p>
              {checkData && <p>Plattform: {checkData.platform}/{checkData.arch} · {checkData.launcherFound ? 'Startfil redo' : 'Startfil saknas'}</p>}
              {checkData?.assetName && <p>Paket: {checkData.assetName} ({checkData.hasMatchingAsset ? 'tillgängligt med kontrollsumma' : 'saknas'})</p>}
              {status?.message && updating && <p>{status.message}</p>}
            </div>
          </details>
        </div>
      </section>
    </div>
  );
};
