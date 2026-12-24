import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import { FastighetshjalpenFolderImportPanel } from './FastighetshjalpenPanels.tsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AuthMode,
  Installation,
  KeyRecord,
  Occupancy,
  PassageAlarmInventoryItem,
  PlannedAction,
  Project,
  Property,
  PurchaseItem,
  Supplier,
  WorkOrder,
} from '../types/index.ts';
import { VaultSnapshotState } from '../utils/vault.ts';
import {
  FULL_SYSTEM_TARGET,
  ImportExportTarget,
  SYSTEM_MODULES,
  SYSTEM_MODULE_LIST,
  SystemModuleDefinition,
  SystemModuleKey,
} from '../config/systemModules.ts';
import {
  ColumnMappingValue,
  DAILY_BACKUP_RETENTION_DAYS,
  LocalDailyBackupEntry,
  LocalFileFormat,
  ParsedLocalImportFile,
  buildMappedImportPreview,
  clearAllRecordLocks,
  createManualBackup,
  deleteLocalBackup,
  downloadLocalBackup,
  exportEmptyDatabaseTemplate,
  exportLocalRecords,
  listLocalBackups,
  mergeOccupanciesWithDefaults,
  mergePropertiesWithDefaults,
  parseLocalImportFile,
  purgeTemporaryImportStorage,
  readAllModuleTables,
  seedEmptyIndexedDbTables,
  suggestColumnMappings,
  writeAllModuleTables,
  writeModuleTable,
} from '../utils/omniIndexedDb.ts';
import { StandardExportButton, StandardExportFormat } from './StandardExportButton.tsx';
import { migrateLokalModel } from '../utils/lokalModel.ts';
import { mergeWorkOrdersByCaseNo } from '../utils/workorderImport.ts';
import { mergePurchases } from '../utils/purchaseImport.ts';
import {
  buildNormalizedRelationalJson,
  generateSqlMigration,
  generateSqlSchema,
  RELATIONAL_TABLES,
  SQL_DIALECTS,
  SqlDialect,
} from '../utils/sqlMigration.ts';
import { bundleToCsvFiles } from '../utils/portability.ts';
import { api } from '../services/api.ts';
import { M365IntegrationsPanel } from './M365IntegrationsPanel.tsx';

const EXTRA_COLLECTION_LABELS: Record<string, string> = {
  installations: 'Installationer',
  templates: 'Projektmallar',
  budgets: 'Budget',
  propertyLogs: 'Fastighetsloggar',
  keys: 'Nycklar',
  suppliers: 'Leverantörer',
  propertyOwners: 'Fastighetsägare',
  propertyManagers: 'Fastighetsförvaltare',
  checklistTemplates: 'Checklistemallar',
  documents: 'Dokument',
  meetings: 'Möten',
  tasks: 'Uppgifter',
  propDocs: 'Fastighetsdokument',
  equipment: 'Utrustning',
  boundaries: 'Gränsdragning',
  plannedActions: 'Årshjul',
  attachments: 'Bilagor',
  todos: 'Att göra',
  news: 'Nyheter',
  absences: 'Planerad ledighet (ej historik)',
};

interface ImportExportHubProps {
  properties: Property[];
  occupancies?: Occupancy[];
  workorders: WorkOrder[];
  projects: Project[];
  installations: Installation[];
  purchases: PurchaseItem[];
  suppliers: Supplier[];
  plannedActions: PlannedAction[];
  keys: KeyRecord[];
  onDataChanged: () => Promise<void>;
  authMode?: AuthMode;
  vaultState?: VaultSnapshotState;
  canViewM365?: boolean;
  initialMigrationTab?: 'sql' | 'm365';
}

type ActivePage = 'import' | 'export';
type ImportStep = 1 | 2 | 3;

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCellValue(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'boolean') return val ? 'Ja' : 'Nej';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

const EMPTY_OCCUPANCIES: Occupancy[] = [];

export const ImportExportHub: React.FC<ImportExportHubProps> = ({
  properties,
  occupancies = EMPTY_OCCUPANCIES,
  workorders,
  projects,
  purchases,
  onDataChanged,
  canViewM365 = false,
  initialMigrationTab,
}) => {
  const [activePage, setActivePage] = useState<ActivePage>('import');
  const [migrationTab, setMigrationTab] = useState<'sql' | 'm365'>(initialMigrationTab || 'sql');

  // Lokal IndexedDB-ögonblicksbild (huvuddatabas i webbläsaren, aldrig localStorage)
  const [dbTables, setDbTables] = useState<Record<string, Record<string, unknown>[]>>({});
  const [dbLoading, setDbLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  // ---------------- SIDA 1: IMPORT (TEMPORÄRT ARBETSMINNE — TÖMS VID SPARNING) ----------------
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<ImportStep>(1);
  const [parsedFile, setParsedFile] = useState<ParsedLocalImportFile | null>(null);
  const [sheetIndex, setSheetIndex] = useState<number>(0);
  const [importTarget, setImportTarget] = useState<'' | ImportExportTarget>('');
  const [mappings, setMappings] = useState<ColumnMappingValue[]>([]);
  const [previewRowIdx, setPreviewRowIdx] = useState<number>(0);
  const [previewTableKey, setPreviewTableKey] = useState<string>('');
  const [saveMode, setSaveMode] = useState<'merge' | 'replace'>('merge');
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importReceipt, setImportReceipt] = useState<string | null>(null);

  // ---------------- SIDA 2: EXPORT ----------------
  const [exportTarget, setExportTarget] = useState<ImportExportTarget>('properties');
  const [selectedExportFields, setSelectedExportFields] = useState<string[]>(() =>
    SYSTEM_MODULES.properties.fields.map((f) => f.key)
  );
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // ---------------- MANUELL & DAGLIG SÄKERHETSKOPIA (100 DAGAR) ----------------
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [backups, setBackups] = useState<LocalDailyBackupEntry[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  // SQL & Databasmigrering modal
  const [migrationModalOpen, setMigrationModalOpen] = useState(Boolean(initialMigrationTab));
  const [sqlDialect, setSqlDialect] = useState<SqlDialect>('postgresql');
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);

  const downloadTextFile = (content: string, fileName: string, mime = 'text/sql;charset=utf-8;') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  useEffect(() => {
    if (!migrationModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMigrationModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [migrationModalOpen]);

  const refreshBackups = useCallback(async () => {
    try {
      setBackups(await listLocalBackups());
    } catch {
      // Ignore read errors
    }
  }, []);

  useEffect(() => {
    if (!backupModalOpen) return;
    void refreshBackups();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBackupModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backupModalOpen, refreshBackups]);

  const handleCreateManualBackup = async () => {
    setBackupBusy(true);
    setBackupNotice(null);
    try {
      const entry = await createManualBackup(dbTables);
      await refreshBackups();
      setBackupNotice(`Säkerhetskopia sparad (${entry.dateKey}).`);
    } catch (err) {
      setBackupNotice(err instanceof Error ? err.message : 'Kunde inte skapa säkerhetskopia.');
    } finally {
      setBackupBusy(false);
    }
  };

  // Ladda lokal IndexedDB vid montering och håll tabellerna synkade med aktuell appdata
  const refreshIndexedDb = useCallback(async () => {
    setDbLoading(true);
    setDbError(null);
    try {
      const liveTables: Record<string, Record<string, unknown>[]> = {
        properties: properties as unknown as Record<string, unknown>[],
        occupancies: occupancies as unknown as Record<string, unknown>[],
        workorders: workorders as unknown as Record<string, unknown>[],
        projects: projects as unknown as Record<string, unknown>[],
        purchases: purchases as unknown as Record<string, unknown>[],
      };
      const hasLiveData = Object.values(liveTables).some((rows) => rows.length > 0);
      if (hasLiveData) {
        await writeAllModuleTables(liveTables, 'replace');
        setDbTables(await readAllModuleTables());
      } else {
        const seeded = await seedEmptyIndexedDbTables(liveTables);
        setDbTables(seeded);
      }
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Kunde inte läsa lokal IndexedDB.');
    } finally {
      setDbLoading(false);
    }
  }, [properties, occupancies, workorders, projects, purchases]);

  useEffect(() => {
    void refreshIndexedDb();
  }, [refreshIndexedDb]);

  // Uppdatera valda exportfält när användaren byter modul i Export-dropdown
  useEffect(() => {
    if (exportTarget === FULL_SYSTEM_TARGET) {
      setSelectedExportFields([]);
    } else {
      const mod = SYSTEM_MODULES[exportTarget];
      setSelectedExportFields(mod.fields.map((f) => f.key));
    }
  }, [exportTarget]);

  const activeSheet = parsedFile?.sheets[sheetIndex] || null;

  // Föreslå automatisk mappning när modul eller blad ändras
  const applySuggestedMappings = useCallback(
    (target: '' | ImportExportTarget, sheet: ParsedLocalImportFile['sheets'][number] | null) => {
      if (!sheet || !target || target === FULL_SYSTEM_TARGET) {
        setMappings([]);
        return;
      }
      setMappings(suggestColumnMappings(sheet.headers, target));
      setPreviewRowIdx(0);
    },
    []
  );

  // Läs in fil 100 % lokalt i webbläsaren
  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportReceipt(null);
    setIsParsing(true);
    try {
      const parsed = await parseLocalImportFile(file);
      setParsedFile(parsed);
      setSheetIndex(0);
      setStep(1);
      setPreviewRowIdx(0);
      if (parsed.fullSystemJson) {
        setImportTarget(FULL_SYSTEM_TARGET);
        setSaveMode('merge');
        setMappings([]);
      } else {
        setImportTarget('');
        setSaveMode('merge');
        setMappings([]);
      }
    } catch (err) {
      setParsedFile(null);
      setImportTarget('');
      setMappings([]);
      setImportError(err instanceof Error ? err.message : 'Kunde inte läsa filen lokalt.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleTargetChange = (nextTarget: '' | ImportExportTarget) => {
    setImportTarget(nextTarget);
    setImportError(null);
    if (nextTarget === FULL_SYSTEM_TARGET) {
      setSaveMode('merge');
      setMappings([]);
    } else {
      setSaveMode('merge');
      applySuggestedMappings(nextTarget, activeSheet);
    }
  };

  const handleSheetChange = (nextIndex: number) => {
    setSheetIndex(nextIndex);
    const nextSheet = parsedFile?.sheets[nextIndex] || null;
    applySuggestedMappings(importTarget, nextSheet);
  };

  // Bygg förhandsvisning för Steg 3
  const previewResult = useMemo(() => {
    if (!parsedFile || !importTarget) {
      return { tables: {} as Record<string, Record<string, unknown>[]>, warnings: [] as string[], totalRows: 0 };
    }
    if (importTarget === FULL_SYSTEM_TARGET) {
      if (parsedFile.fullSystemJson) {
        const tables: Record<string, Record<string, unknown>[]> = {};
        let totalRows = 0;
        for (const mod of SYSTEM_MODULE_LIST) {
          const list = parsedFile.fullSystemJson[mod.key] || [];
          tables[mod.key] = list;
          totalRows += list.length;
        }
        for (const [k, list] of Object.entries(parsedFile.fullSystemJson)) {
          if (k in tables) continue;
          if (Array.isArray(list) && list.length > 0) {
            tables[k] = list;
            totalRows += list.length;
          }
        }
        return { tables, warnings: [], totalRows };
      }
      return {
        tables: {},
        warnings: [
          'Vald fil saknar helsystemstruktur (JSON). Välj en specifik modul i dropdown-listan ovan eller välj en system-JSON.',
        ],
        totalRows: 0,
      };
    }

    if (!activeSheet) {
      return { tables: {}, warnings: ['Inget kalkylblad hittades i filen.'], totalRows: 0 };
    }

    return buildMappedImportPreview(
      activeSheet.headers,
      activeSheet.rows,
      importTarget,
      mappings,
      { properties, occupancies }
    );
  }, [parsedFile, importTarget, activeSheet, mappings, properties, occupancies]);

  const previewTableKeys = useMemo(
    () =>
      Object.entries(previewResult.tables)
        .filter(([, rows]) => rows.length > 0)
        .map(([k]) => k),
    [previewResult.tables]
  );

  useEffect(() => {
    if (previewTableKeys.length > 0 && !previewTableKeys.includes(previewTableKey)) {
      setPreviewTableKey(previewTableKeys[0]);
    }
  }, [previewTableKeys, previewTableKey]);

  // Ordna måltabeller i Snipe-IT-mappningen: vald tabell först, sedan prioriterade relaterade, sedan övriga
  const orderedMappingModules = useMemo<SystemModuleDefinition[]>(() => {
    if (!importTarget || importTarget === FULL_SYSTEM_TARGET) return [];
    const primary = SYSTEM_MODULES[importTarget];
    const priorityOrder = [primary.key, ...primary.relatedModules];
    const seen = new Set<string>();
    const out: SystemModuleDefinition[] = [];
    for (const k of priorityOrder) {
      const m = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[k];
      if (m && !seen.has(m.key)) {
        seen.add(m.key);
        out.push(m);
      }
    }
    for (const m of SYSTEM_MODULE_LIST) {
      if (!seen.has(m.key)) {
        seen.add(m.key);
        out.push(m);
      }
    }
    return out;
  }, [importTarget]);

  const mappedColumnCount = useMemo(
    () => mappings.filter((m) => m !== '').length,
    [mappings]
  );

  // Rensa och nollställ ALL temporär importdata omedelbart
  const clearAllTemporaryImportData = useCallback(() => {
    setParsedFile(null);
    setSheetIndex(0);
    setImportTarget('');
    setMappings([]);
    setPreviewRowIdx(0);
    setPreviewTableKey('');
    setSaveMode('merge');
    setStep(1);
    setImportError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    purgeTemporaryImportStorage();
  }, []);

  // Slutför och spara import till lokal IndexedDB + töm temporär data direkt
  const handleConfirmImport = async () => {
    if (!importTarget) return;
    setIsSaving(true);
    setImportError(null);
    try {
      let summaryParts: string[] = [];

      if (importTarget === FULL_SYSTEM_TARGET) {
        if (!parsedFile?.fullSystemJson) {
          throw new Error('Filen innehåller ingen giltig systemstruktur för att återställa hela systemet.');
        }
        const tablesToSave: Record<string, Record<string, unknown>[]> = {};
        for (const mod of SYSTEM_MODULE_LIST) {
          tablesToSave[mod.key] = previewResult.tables[mod.key] || [];
        }
        for (const extraKey of [
          'suppliers',
          'propertyOwners',
          'propertyManagers',
          'checklistTemplates',
          'keys',
          'todos',
        ] as const) {
          if (Array.isArray(previewResult.tables[extraKey])) {
            tablesToSave[extraKey] = previewResult.tables[extraKey];
          }
        }
        const migrated = migrateLokalModel(
          (tablesToSave.properties || []) as unknown as Property[],
          (tablesToSave.occupancies || []) as unknown as Occupancy[]
        );
        tablesToSave.properties = migrated.properties as unknown as Record<string, unknown>[];
        tablesToSave.occupancies = migrated.occupancies as unknown as Record<string, unknown>[];
        const currentBundle = await api.getBackup();
        const incomingBundle = parsedFile.fullSystemBundle;
        const incomingData = incomingBundle?.data || {};
        const isReplace = saveMode === 'replace';

        // System-wide safe merge helper: never drop existing items, never overwrite with empty fields, union logs/history
        const mergeListByIdSafe = <T extends { id: string }>(
          prevList: T[] = [],
          incList: T[] = []
        ): T[] => {
          if (isReplace) return incList;
          const out = [...prevList];
          const idxById = new Map(out.map((x, i) => [x.id, i]));
          for (const item of incList) {
            const idx = idxById.get(item.id);
            if (idx === undefined) {
              idxById.set(item.id, out.length);
              out.push(item);
            } else {
              const prev = out[idx] as unknown as Record<string, unknown>;
              const inc = item as unknown as Record<string, unknown>;
              const next: Record<string, unknown> = { ...prev };
              for (const [k, v] of Object.entries(inc)) {
                if (v === undefined || v === null) continue;
                if (typeof v === 'string' && v.trim() === '') continue;
                if (Array.isArray(v) && v.length === 0) continue;
                if ((k === 'logs' || k === 'history') && Array.isArray(prev[k]) && Array.isArray(v)) {
                  const seen = new Set<string>();
                  const combined: unknown[] = [];
                  for (const entry of [...v, ...(prev[k] as unknown[])]) {
                    const sig = JSON.stringify(entry);
                    if (!seen.has(sig)) {
                      seen.add(sig);
                      combined.push(entry);
                    }
                  }
                  next[k] = combined;
                } else {
                  next[k] = v;
                }
              }
              if (prev.archived) {
                next.archived = true;
                if (prev.archivedAt && !next.archivedAt) next.archivedAt = prev.archivedAt;
              }
              out[idx] = next as unknown as T;
            }
          }
          return out;
        };

        const mergedGuides = mergeListByIdSafe(
          currentBundle.data.moduleConfig?.guides || [],
          incomingData.moduleConfig?.guides || []
        );

        const mergedModuleConfig = incomingData.moduleConfig
          ? {
              ...currentBundle.data.moduleConfig,
              ...incomingData.moduleConfig,
              modules: {
                ...(currentBundle.data.moduleConfig?.modules || {}),
                ...(incomingData.moduleConfig.modules || {}),
              },
              labels: {
                ...(currentBundle.data.moduleConfig?.labels || {}),
                ...(incomingData.moduleConfig.labels || {}),
              },
              ...(mergedGuides.length > 0 ? { guides: mergedGuides } : {}),
            }
          : currentBundle.data.moduleConfig;

        const incWorkorders = (tablesToSave.workorders || incomingData.workorders || []) as unknown as WorkOrder[];
        const incProjects = (tablesToSave.projects || incomingData.projects || []) as unknown as Project[];
        const incPurchases = (tablesToSave.purchases || incomingData.purchases || []) as unknown as PurchaseItem[];
        const incPassage = (tablesToSave.passageInventory || incomingData.passageInventory || []) as unknown as PassageAlarmInventoryItem[];

        const mergedData: Record<string, unknown> = isReplace
          ? {
              ...currentBundle.data,
              ...incomingData,
            }
          : { ...currentBundle.data };

        if (!isReplace) {
          for (const [key, val] of Object.entries(incomingData)) {
            const curVal = (currentBundle.data as Record<string, unknown>)[key];
            if (Array.isArray(val) && Array.isArray(curVal)) {
              const allHaveId =
                val.every((x) => x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string') &&
                curVal.every((x) => x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string');
              mergedData[key] = allHaveId
                ? mergeListByIdSafe(curVal as { id: string }[], val as { id: string }[])
                : val.length > 0
                ? val
                : curVal;
            } else if (val !== undefined && val !== null) {
              mergedData[key] = val;
            }
          }
        }

        const bundleToRestore = {
          ...currentBundle,
          version: incomingBundle?.version ?? currentBundle.version,
          exportedAt: incomingBundle?.exportedAt ?? new Date().toISOString(),
          data: {
            ...mergedData,
            properties: isReplace
              ? migrated.properties
              : mergeListByIdSafe(currentBundle.data.properties || [], migrated.properties),
            occupancies: isReplace
              ? migrated.occupancies
              : mergeListByIdSafe(currentBundle.data.occupancies || [], migrated.occupancies),
            workorders: isReplace
              ? incWorkorders
              : mergeWorkOrdersByCaseNo(currentBundle.data.workorders || [], incWorkorders),
            projects: mergeListByIdSafe(currentBundle.data.projects || [], incProjects),
            purchases: isReplace
              ? incPurchases
              : mergePurchases(currentBundle.data.purchases || [], incPurchases),
            passageInventory: mergeListByIdSafe(currentBundle.data.passageInventory || [], incPassage),
            moduleConfig: mergedModuleConfig,
          },
        };

        // Uppdatera inte den lokala importvyn före godkänd återställning.
        // Läs tillbaka den accepterade versionen; rå importdata kan innehålla andra konton.
        await api.restoreBackup(bundleToRestore, ['all'], true);
        let refreshWarning = '';
        let saved: Record<string, Record<string, unknown>[]> = {};
        try {
          const accepted = await api.getBackup();
          const acceptedData = accepted.data as unknown as Record<string, unknown>;
          const acceptedTables: Record<string, Record<string, unknown>[]> = {};
          for (const key of Object.keys(tablesToSave)) {
            if (Array.isArray(acceptedData[key])) acceptedTables[key] = acceptedData[key] as Record<string, unknown>[];
          }
          saved = await writeAllModuleTables(acceptedTables, 'replace');
          setDbTables(saved);
        } catch {
          refreshWarning = 'Importen sparades, men den lokala tabellvyn kunde inte uppdateras. Ladda om innan du fortsätter.';
        }
        try { await onDataChanged(); }
        catch { refreshWarning ||= 'Importen sparades, men vyn kunde inte uppdateras. Ladda om innan du fortsätter.'; }

        summaryParts = Object.entries(previewResult.tables)
          .filter(([, rows]) => rows.length > 0)
          .map(([k, rows]) => {
            const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[k];
            return `${mod?.label || EXTRA_COLLECTION_LABELS[k] || k}: ${rows.length} st`;
          });
        if (summaryParts.length === 0) {
          summaryParts = SYSTEM_MODULE_LIST.map(
            (m) => `${m.label}: ${(saved[m.key] || []).length} st`
          );
        }
        if (refreshWarning) summaryParts.push(refreshWarning);
      } else {
        const tablesToSave = { ...previewResult.tables };
        const currentBundle = await api.getBackup();
        const includePublicDefaults = false;

        let mergedPropsForLive: Property[] | null = null;
        let mergedOccsForLive: Occupancy[] | null = null;

        if (tablesToSave.properties?.length || tablesToSave.occupancies?.length) {
          const baseProps: Property[] =
            saveMode === 'replace' && importTarget === 'properties'
              ? []
              : currentBundle.data.properties?.length
                ? currentBundle.data.properties
                : properties;
          const baseOccs: Occupancy[] =
            saveMode === 'replace' && importTarget === 'occupancies'
              ? []
              : currentBundle.data.occupancies?.length
                ? currentBundle.data.occupancies
                : occupancies;

          const incomingProps = (tablesToSave.properties || []) as unknown as Property[];
          const incomingOccs = (tablesToSave.occupancies || []) as unknown as Occupancy[];

          const combinedProps = mergePropertiesWithDefaults(
            baseProps,
            incomingProps,
            includePublicDefaults
          );
          const combinedOccs = mergeOccupanciesWithDefaults(
            baseOccs,
            incomingOccs,
            combinedProps,
            includePublicDefaults
          );

          const migrated = migrateLokalModel(combinedProps, combinedOccs);
          mergedPropsForLive = migrated.properties;
          mergedOccsForLive = migrated.occupancies;

          tablesToSave.properties = migrated.properties as unknown as Record<string, unknown>[];
          if (migrated.occupancies.length > 0) {
            tablesToSave.occupancies = migrated.occupancies as unknown as Record<string, unknown>[];
          }
        }

        for (const [mKey, rows] of Object.entries(tablesToSave)) {
          if (rows.length === 0) continue;
          // Fastigheter/Verksamheter är redan sammanslagna med offentlig grunddata & befintliga poster ovan
          const modeForTable =
            mKey === 'properties' || mKey === 'occupancies'
              ? 'replace'
              : mKey === importTarget
                ? saveMode
                : 'merge';
          await writeModuleTable(mKey, rows, modeForTable);
          const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[mKey];
          const incomingCount = previewResult.tables[mKey]?.length || 0;
          if (incomingCount > 0) {
            summaryParts.push(
              mKey === 'properties' || mKey === 'occupancies'
                ? `${mod?.label || mKey}: ${incomingCount} importerad(e) → ${rows.length} totalt`
                : `${mod?.label || mKey}: ${rows.length} rad(er)`
            );
          }
        }
        const fresh = await readAllModuleTables();
        setDbTables(fresh);

        // Synka alla importerade & sammanslagna moduler direkt till den aktiva databasen
        const liveSections: Array<'properties' | 'occupancies' | 'projects' | 'workorders' | 'purchases'> = [];
        const nextData = { ...currentBundle.data };

        if (mergedPropsForLive && (tablesToSave.properties?.length || tablesToSave.occupancies?.length)) {
          nextData.properties = mergedPropsForLive;
          liveSections.push('properties');
        }
        if (mergedOccsForLive && (tablesToSave.properties?.length || tablesToSave.occupancies?.length)) {
          nextData.occupancies = mergedOccsForLive;
          liveSections.push('occupancies');
        }
        if (tablesToSave.projects?.length) {
          nextData.projects = (fresh.projects || tablesToSave.projects) as unknown as Project[];
          liveSections.push('projects');
        }
        if (tablesToSave.workorders?.length) {
          const incomingWos = tablesToSave.workorders as unknown as WorkOrder[];
          const baseWos = currentBundle.data.workorders?.length
            ? currentBundle.data.workorders
            : workorders;
          nextData.workorders =
            saveMode === 'replace' && importTarget === 'workorders'
              ? incomingWos
              : mergeWorkOrdersByCaseNo(baseWos, incomingWos);
          liveSections.push('workorders');
        }
        if (tablesToSave.purchases?.length) {
          const incomingPurchases = tablesToSave.purchases as unknown as PurchaseItem[];
          const basePurchases = currentBundle.data.purchases?.length
            ? currentBundle.data.purchases
            : purchases;
          nextData.purchases =
            saveMode === 'replace' && importTarget === 'purchases'
              ? incomingPurchases
              : mergePurchases(basePurchases, incomingPurchases);
          liveSections.push('purchases');
        }

        if (liveSections.length > 0) {
          await api.restoreBackup(
            {
              ...currentBundle,
              data: nextData,
            },
            liveSections,
            true
          );
          await onDataChanged();
        }
      }

      // OBLIGATORISKT: töm all temporär importdata direkt vid sparning
      clearAllTemporaryImportData();
      setImportReceipt(
        `Importen sparades och tillfälliga importdata rensades (${summaryParts.join(' · ')}).`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Kunde inte spara importen i IndexedDB.');
    } finally {
      setIsSaving(false);
    }
  };

  // ---------------- EXPORT-LOGIK ----------------
  const activeExportModule =
    exportTarget === FULL_SYSTEM_TARGET ? null : SYSTEM_MODULES[exportTarget];

  const exportPreviewColumns = useMemo(() => {
    if (!activeExportModule) return [];
    const selected = activeExportModule.fields.filter((f) =>
      selectedExportFields.includes(f.key)
    );
    return selected.length > 0 ? selected : activeExportModule.fields;
  }, [activeExportModule, selectedExportFields]);

  const exportPreviewRows = useMemo(() => {
    if (!activeExportModule) return [];
    return dbTables[activeExportModule.key] || [];
  }, [activeExportModule, dbTables]);

  const totalDbRecords = useMemo(
    () =>
      SYSTEM_MODULE_LIST.reduce(
        (sum, mod) => sum + (dbTables[mod.key]?.length || 0),
        0
      ),
    [dbTables]
  );

  const handleDownloadExport = (format: StandardExportFormat) => {
    setExportNotice(null);
    void clearAllRecordLocks().catch(() => {});
    const fileName = exportLocalRecords({
      target: exportTarget,
      format: format as LocalFileFormat,
      selectedFieldKeys: selectedExportFields,
      tables: dbTables,
    });
    setExportNotice(fileName);
  };

  const handleDownloadEmptyDb = (format: StandardExportFormat) => {
    setExportNotice(null);
    const fileName = exportEmptyDatabaseTemplate(format as LocalFileFormat);
    setExportNotice(fileName);
  };

  const toggleExportField = (fieldKey: string) => {
    setSelectedExportFields((prev) =>
      prev.includes(fieldKey)
        ? prev.filter((k) => k !== fieldKey)
        : [...prev, fieldKey]
    );
  };

  return (
    <div className="space-y-5">
      {/* Låst tvåsidig växling: Sida 1 (Import) / Sida 2 (Export) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="ds-btn-group" role="tablist" aria-label="Import och Export">
            <button
              type="button"
              role="tab"
              aria-selected={activePage === 'import'}
              onClick={() => setActivePage('import')}
              className={`inline-flex items-center gap-2 text-xs font-semibold cursor-pointer ${
                activePage === 'import' ? 'ds-btn-accent' : 'ds-btn-secondary'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePage === 'export'}
              onClick={() => setActivePage('export')}
              className={`inline-flex items-center gap-2 text-xs font-semibold cursor-pointer ${
                activePage === 'export' ? 'ds-btn-accent' : 'ds-btn-secondary'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
          <FastighetshjalpenFolderImportPanel properties={properties} />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <span
            className="text-xs font-mono tabular-nums whitespace-nowrap w-full sm:w-auto"
            style={{ color: 'var(--ds-muted)' }}
          >
            Lokal IndexedDB · {dbLoading ? 'Laddar...' : `${totalDbRecords} poster`}
          </span>
          <button
            type="button"
            onClick={() => {
              setMigrationNotice(null);
              setMigrationTab('sql');
              setMigrationModalOpen(true);
            }}
            data-tooltip="Migrera till SQL-databas eller konfigurera Office 365"
            aria-label="Migrering och Office 365"
            className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span>Migrera DB / SQL</span>
          </button>
          <IconActionButton action="archive"
            type="button"
            onClick={() => {
              setBackupNotice(null);
              setBackupModalOpen(true);
            }}
            data-tooltip="Säkerhetskopior (100 dgr)"
            data-tooltip-align="right"
            aria-label="Säkerhetskopior"
            className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span>Backup</span>
          </IconActionButton>
        </div>
      </div>

      {dbError && (
        <div className="ds-card p-3.5 border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{dbError}</span>
        </div>
      )}

      {/* ==================== SIDA 1: IMPORT (FAST TRESTEGSFLÖDE) ==================== */}
      {activePage === 'import' && (
        <div className="space-y-4">
          {step === 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xls,.xlsx,.csv,.json"
                onChange={handleFileSelected}
                className="hidden"
                id="omni-local-import-file"
              />
              <IconActionButton action="import" type="button"
                onClick={() => fileInputRef.current?.click()}
                className="ds-btn-primary inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{isParsing ? 'Läser fil...' : parsedFile ? 'Byt fil' : 'Välj fil'}</span>
              </IconActionButton>

              {parsedFile && (
                <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--ds-ink)' }}>
                  <FileSpreadsheet className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                  <span className="font-semibold">{parsedFile.fileName}</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                    ({formatFileSize(parsedFile.fileSize)} · {activeSheet?.headers.length ?? 0} kolumner ·{' '}
                    {activeSheet?.rows.length ?? 0} rader)
                  </span>
                </div>
              )}
            </div>
          )}
          {/* Fast 3-stegs-indikator */}
          <div className="ds-card p-3">
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { n: 1, title: '1. Fil och mål' },
                  { n: 2, title: '2. Fältmappning' },
                  { n: 3, title: '3. Förhandsvisning och sparning' },
                ] as const
              ).map((item) => {
                const isCurrent = step === item.n;
                const isDone = step > item.n;
                return (
                  <li
                    key={item.n}
                    className="flex items-center gap-2 px-3 py-2 rounded-[var(--ds-btn-r)] border text-xs font-semibold"
                    style={
                      isCurrent
                        ? {
                            backgroundColor: 'var(--ds-accent-soft)',
                            borderColor: 'var(--ds-accent-border)',
                            color: 'var(--ds-accent)',
                          }
                        : isDone
                        ? {
                            backgroundColor: 'var(--ds-surface)',
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-ink)',
                          }
                        : {
                            backgroundColor: 'transparent',
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-muted)',
                          }
                    }
                  >
                    {isDone ? (
                      <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                    )}
                    <span className="truncate">{item.title}</span>
                  </li>
                );
              })}
            </ol>
          </div>

          {importReceipt && (
            <div className="ds-card p-3.5 border-emerald-300 bg-emerald-50 text-emerald-900 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              <span>{importReceipt}</span>
            </div>
          )}

          {importError && (
            <div className="ds-card p-3.5 border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <span>{importError}</span>
            </div>
          )}

          {/* STEG 1: FIL OCH MÅL */}
          {step === 1 && parsedFile && (
            <div className="ds-card p-5 space-y-5">
              {/* När filen är vald: visa dropdown-lista med vad som ska importeras (styrd av SYSTEM_MODULES) */}
              {parsedFile && (
                <div
                  className="space-y-4"
                  style={{ borderColor: 'var(--ds-border)' }}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="omni-import-target"
                        className="block text-xs font-semibold mb-1.5"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        Vad ska importeras?
                      </label>
                      <select
                        id="omni-import-target"
                        value={importTarget}
                        onChange={(e) =>
                          handleTargetChange(e.target.value as '' | ImportExportTarget)
                        }
                        className="w-full h-9 px-3 text-xs font-medium border rounded-[var(--ds-btn-r)] cursor-pointer"
                        style={{
                          backgroundColor: 'var(--ds-surface-solid)',
                          borderColor: 'var(--ds-border)',
                          color: 'var(--ds-ink)',
                        }}
                      >
                        <option value="">Välj mål för import...</option>
                        <option value={FULL_SYSTEM_TARGET}>
                          Hela systemet (återställ allt)
                        </option>
                        {SYSTEM_MODULE_LIST.map((mod) => (
                          <option key={mod.key} value={mod.key}>
                            {mod.importLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    {parsedFile.sheets.length > 1 && importTarget !== FULL_SYSTEM_TARGET && (
                      <div>
                        <label
                          htmlFor="omni-import-sheet"
                          className="block text-xs font-semibold mb-1.5"
                          style={{ color: 'var(--ds-ink)' }}
                        >
                          Blad i filen
                        </label>
                        <select
                          id="omni-import-sheet"
                          value={sheetIndex}
                          onChange={(e) => handleSheetChange(Number(e.target.value))}
                          className="w-full h-9 px-3 text-xs font-medium border rounded-[var(--ds-btn-r)] cursor-pointer"
                          style={{
                            backgroundColor: 'var(--ds-surface-solid)',
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-ink)',
                          }}
                        >
                          {parsedFile.sheets.map((s, idx) => (
                            <option key={s.name + idx} value={idx}>
                              {s.name} ({s.rows.length} rader)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Snabb kolumnkontroll av rad 1 */}
                  {activeSheet && importTarget !== FULL_SYSTEM_TARGET && (
                    <div
                      className="p-3 rounded-[var(--ds-btn-r)] border text-xs space-y-1"
                      style={{
                        backgroundColor: 'var(--ds-canvas)',
                        borderColor: 'var(--ds-border)',
                      }}
                    >
                      <p className="font-semibold" style={{ color: 'var(--ds-ink)' }}>
                        Kolumnrubriker (rad 1):
                      </p>
                      <p className="font-mono text-[11px] leading-relaxed" style={{ color: 'var(--ds-muted)' }}>
                        {activeSheet.headers.join(' · ')}
                      </p>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={!importTarget}
                      onClick={() => {
                        if (importTarget === FULL_SYSTEM_TARGET) {
                          setStep(3);
                        } else {
                          setStep(2);
                        }
                      }}
                      className="ds-btn-primary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <span>
                        {importTarget === FULL_SYSTEM_TARGET
                          ? 'Gå till förhandsvisning'
                          : 'Gå till fältmappning'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEG 2: FÄLTMAPPNING (SNIPE-IT-STIL) */}
          {step === 2 && activeSheet && importTarget && importTarget !== FULL_SYSTEM_TARGET && (
            <div className="ds-card overflow-hidden">
              <div
                className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--ds-border)' }}
              >
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink)' }}>
                  {SYSTEM_MODULES[importTarget].label}
                </h2>

                {/* Radbläddrare för förhandsvisning per rad/fält */}
                {activeSheet.rows.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <IconActionButton
                      type="button"
                      disabled={previewRowIdx <= 0}
                      onClick={() => setPreviewRowIdx((i) => Math.max(0, i - 1))}
                      data-tooltip="Föregående exempelrad"
                      aria-label="Föregående exempelrad"
                      className="ds-btn-secondary ds-icon-btn cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </IconActionButton>
                    <span
                      className="px-2 text-xs font-mono tabular-nums"
                      style={{ color: 'var(--ds-ink)' }}
                    >
                      Rad {previewRowIdx + 1} / {activeSheet.rows.length}
                    </span>
                    <IconActionButton
                      type="button"
                      disabled={previewRowIdx >= activeSheet.rows.length - 1}
                      onClick={() =>
                        setPreviewRowIdx((i) => Math.min(activeSheet.rows.length - 1, i + 1))
                      }
                      data-tooltip="Nästa exempelrad"
                      data-tooltip-align="right"
                      aria-label="Nästa exempelrad"
                      className="ds-btn-secondary ds-icon-btn cursor-pointer disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </IconActionButton>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="ds-table-head">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Källkolumn (rad 1)</th>
                      <th className="px-4 py-2.5 font-semibold">
                        Förhandsvisning (rad {previewRowIdx + 1})
                      </th>
                      <th className="px-4 py-2.5 font-semibold">Måltabell &amp; målfält</th>
                      <th className="px-4 py-2.5 font-semibold">Hamnar i</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--ds-border)' }}>
                    {activeSheet.headers.map((header, colIdx) => {
                      const currentVal = mappings[colIdx] || '';
                      const sampleVal = activeSheet.rows[previewRowIdx]?.[colIdx] ?? '';
                      const altSample =
                        activeSheet.rows[(previewRowIdx + 1) % Math.max(1, activeSheet.rows.length)]?.[
                          colIdx
                        ] ?? '';

                      let resolvedLabel = 'Importeras inte';
                      let isCrossTable = false;
                      if (currentVal && currentVal.includes('::')) {
                        const [mKey, fKey] = currentVal.split('::');
                        const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[mKey];
                        const fld = mod?.fields.find((f) => f.key === fKey);
                        if (mod && fld) {
                          resolvedLabel = `${mod.label} → ${fld.label}`;
                          isCrossTable = mKey !== importTarget;
                        }
                      }

                      return (
                        <tr key={`${header}-${colIdx}`} className="ds-table-row">
                          <td className="px-4 py-2.5 font-semibold whitespace-nowrap" style={{ color: 'var(--ds-ink)' }}>
                            {header}
                          </td>
                          <td className="px-4 py-2.5 max-w-[240px]">
                            <p
                              className="truncate font-mono text-[11px]"
                              style={{ color: sampleVal ? 'var(--ds-ink)' : 'var(--ds-muted)' }}
                            >
                              {sampleVal || '— (tom)'}
                            </p>
                            {activeSheet.rows.length > 1 && altSample && altSample !== sampleVal && (
                              <p
                                className="truncate font-mono text-[10px] mt-0.5"
                                style={{ color: 'var(--ds-muted)' }}
                              >
                                Nästa: {altSample}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 min-w-[240px]">
                            <select
                              aria-label={`Målfält för ${header}`}
                              value={currentVal}
                              onChange={(e) => {
                                const val = e.target.value as ColumnMappingValue;
                                setMappings((prev) => {
                                  const next = [...prev];
                                  next[colIdx] = val;
                                  return next;
                                });
                              }}
                              className="w-full h-8 px-2.5 text-xs border rounded-[var(--ds-btn-r)] cursor-pointer"
                              style={{
                                backgroundColor: 'var(--ds-surface-solid)',
                                borderColor: currentVal
                                  ? 'var(--ds-accent-border)'
                                  : 'var(--ds-border)',
                                color: 'var(--ds-ink)',
                              }}
                            >
                              <option value="">Importera inte</option>
                              {orderedMappingModules.map((mod) => (
                                <optgroup
                                  key={mod.key}
                                  label={
                                    mod.key === importTarget
                                      ? `${mod.label} (vald tabell)`
                                      : `Relaterad tabell: ${mod.label}`
                                  }
                                >
                                  {mod.fields.map((field) => (
                                    <option
                                      key={`${mod.key}::${field.key}`}
                                      value={`${mod.key}::${field.key}`}
                                    >
                                      {mod.key === importTarget
                                        ? `${field.label}${field.required ? ' *' : ''}`
                                        : `${mod.label} · ${field.label}`}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className="text-[11px] font-medium"
                              style={{
                                color: !currentVal
                                  ? 'var(--ds-muted)'
                                  : isCrossTable
                                  ? '#7c3aed'
                                  : 'var(--ds-accent)',
                              }}
                            >
                              {resolvedLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div
                className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--ds-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Tillbaka</span>
                </button>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                    {mappedColumnCount} av {activeSheet.headers.length} kolumner mappade
                  </span>
                  <button
                    type="button"
                    disabled={mappedColumnCount === 0}
                    onClick={() => setStep(3)}
                    className="ds-btn-primary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span>Förhandsvisa allt</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEG 3: FÖRHANDSVISNING OCH SPARNING */}
          {step === 3 && parsedFile && importTarget && (
            <div className="ds-card overflow-hidden">
              <div
                className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--ds-border)' }}
              >
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink)' }}>
                  Förhandsvisning
                </h2>

                {importTarget !== FULL_SYSTEM_TARGET && (
                  <select
                    aria-label="Sparningssätt"
                    value={saveMode}
                    onChange={(e) => setSaveMode(e.target.value as 'merge' | 'replace')}
                    className="h-8 px-2.5 text-xs font-medium border rounded-[var(--ds-btn-r)] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ds-surface-solid)',
                      borderColor: 'var(--ds-border)',
                      color: 'var(--ds-ink)',
                    }}
                  >
                    <option value="merge">Lägg till &amp; uppdatera befintliga</option>
                    <option value="replace">Ersätt befintlig tabell helt</option>
                  </select>
                )}
              </div>

              {previewResult.warnings.length > 0 && (
                <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs space-y-1">
                  {previewResult.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Tabellflikar om importen träffar mer än en tabell (t.ex. Fastigheter + Verksamheter eller Hela systemet) */}
              {previewTableKeys.length > 1 && (
                <div
                  className="px-4 py-2.5 border-b flex flex-wrap items-center gap-1.5"
                  style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-canvas)' }}
                >
                  {previewTableKeys.map((k) => {
                    const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[k];
                    const count = previewResult.tables[k]?.length || 0;
                    const active = previewTableKey === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setPreviewTableKey(k)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-[var(--ds-btn-r)] cursor-pointer ${
                          active ? 'ds-btn-accent' : 'ds-btn-secondary'
                        }`}
                      >
                        {mod?.label || EXTRA_COLLECTION_LABELS[k] || k} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Fullständig förhandsvisningstabell av all data som kommer sparas */}
              {(() => {
                const currentKey = previewTableKey || previewTableKeys[0];
                const rows = currentKey ? previewResult.tables[currentKey] || [] : [];
                const mod = currentKey
                  ? (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[currentKey]
                  : undefined;

                if (rows.length === 0) {
                  return (
                    <div className="p-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
                      {importTarget === FULL_SYSTEM_TARGET && parsedFile.fullSystemJson
                        ? 'Vald fil är en tom systemdatabas (0 poster). Klicka på "Slutför och spara import" om du vill återställa till tom databas.'
                        : 'Inga rader att spara. Backa till fältmappning för att kontrollera valen.'}
                    </div>
                  );
                }

                // Visa alla fält som har värden i minst en rad
                const cols = mod
                  ? mod.fields.filter((f) =>
                      rows.some((r) => formatCellValue(r[f.key]).trim() !== '')
                    )
                  : Object.keys(rows[0]).map((k) => ({ key: k, label: k }));
                const visibleCols = cols.length > 0 ? cols : mod?.fields.slice(0, 6) || [];

                return (
                  <div className="overflow-auto max-h-[420px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="ds-table-head sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2 font-mono text-[11px]">#</th>
                          {visibleCols.map((c) => (
                            <th key={c.key} className="px-3 py-2 font-semibold whitespace-nowrap">
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: 'var(--ds-border)' }}>
                        {rows.map((rec, rIdx) => (
                          <tr key={String(rec.id || rIdx)} className="ds-table-row">
                            <td
                              className="px-3 py-2 font-mono text-[11px] tabular-nums"
                              style={{ color: 'var(--ds-muted)' }}
                            >
                              {rIdx + 1}
                            </td>
                            {visibleCols.map((c) => (
                              <td
                                key={c.key}
                                className="px-3 py-2 whitespace-nowrap max-w-[260px] truncate"
                                style={{ color: 'var(--ds-ink)' }}
                              >
                                {formatCellValue(rec[c.key]) || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              <div
                className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--ds-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setStep(importTarget === FULL_SYSTEM_TARGET ? 1 : 2)}
                  className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>
                    {importTarget === FULL_SYSTEM_TARGET
                      ? 'Tillbaka till filval'
                      : 'Tillbaka till mappning'}
                  </span>
                </button>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                    Totalt {previewResult.totalRows} rad(er) redo
                  </span>
                  <button
                    type="button"
                    disabled={
                      isSaving ||
                      (previewResult.totalRows === 0 &&
                        !(importTarget === FULL_SYSTEM_TARGET && parsedFile.fullSystemJson))
                    }
                    onClick={handleConfirmImport}
                    className="ds-btn-primary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'Sparar lokalt...' : 'Slutför och spara import'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== SIDA 2: EXPORT OCH TOM DATABAS ==================== */}
      {activePage === 'export' && (
        <div className="space-y-4">
          {exportNotice && (
            <div className="ds-card p-3.5 border-emerald-300 bg-emerald-50 text-emerald-900 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{exportNotice}</span>
            </div>
          )}

          {/* Exportinställningar (spegelvänt flöde: Modul -> Fält -> Ladda ner) */}
          <div className="ds-card p-5 space-y-5">
            <div className="max-w-md">
              <label
                htmlFor="omni-export-target"
                className="block text-xs font-semibold mb-1.5"
                style={{ color: 'var(--ds-ink)' }}
              >
                Modul
              </label>
              <select
                id="omni-export-target"
                value={exportTarget}
                onChange={(e) => setExportTarget(e.target.value as ImportExportTarget)}
                className="w-full h-9 px-3 text-xs font-medium border rounded-[var(--ds-btn-r)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--ds-surface-solid)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-ink)',
                }}
              >
                <option value={FULL_SYSTEM_TARGET}>
                  Hela systemet ({totalDbRecords})
                </option>
                {SYSTEM_MODULE_LIST.map((mod) => (
                  <option key={mod.key} value={mod.key}>
                    {mod.exportLabel} ({dbTables[mod.key]?.length || 0})
                  </option>
                ))}
              </select>
            </div>

            {/* Fältval (styrs av SYSTEM_MODULES) */}
            {activeExportModule ? (
              <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--ds-border)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--ds-ink)' }}>
                    Fält som ska exporteras ({selectedExportFields.length} av{' '}
                    {activeExportModule.fields.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedExportFields(activeExportModule.fields.map((f) => f.key))
                      }
                      className="text-xs underline cursor-pointer"
                      style={{ color: 'var(--ds-accent)' }}
                    >
                      Markera alla
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedExportFields([])}
                      className="text-xs underline cursor-pointer"
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      Avmarkera alla
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {activeExportModule.fields.map((field) => {
                    const checked = selectedExportFields.includes(field.key);
                    return (
                      <label
                        key={field.key}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--ds-btn-r)] border text-xs cursor-pointer"
                        style={{
                          borderColor: checked
                            ? 'var(--ds-accent-border)'
                            : 'var(--ds-border)',
                          backgroundColor: checked
                            ? 'var(--ds-accent-soft)'
                            : 'transparent',
                          color: 'var(--ds-ink)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleExportField(field.key)}
                        />
                        <span className="truncate">{field.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Förhandsvisning före nedladdning */}
            <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--ds-border)' }}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold" style={{ color: 'var(--ds-ink)' }}>
                  Förhandsvisning av export
                </h3>
                <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                  {activeExportModule
                    ? `${exportPreviewRows.length} rad(er) · ${exportPreviewColumns.length} fält`
                    : `${SYSTEM_MODULE_LIST.length} moduler · ${totalDbRecords} poster`}
                </span>
              </div>

              {activeExportModule ? (
                exportPreviewRows.length === 0 ? (
                  <div
                    className="p-6 text-center text-xs border rounded-[var(--ds-btn-r)]"
                    style={{ borderColor: 'var(--ds-border)', color: 'var(--ds-muted)' }}
                  >
                    Inga sparade poster i {activeExportModule.label} i lokal IndexedDB ännu.
                  </div>
                ) : (
                  <div
                    className="overflow-auto max-h-[320px] border rounded-[var(--ds-btn-r)]"
                    style={{ borderColor: 'var(--ds-border)' }}
                  >
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="ds-table-head sticky top-0 z-10">
                        <tr>
                          {exportPreviewColumns.map((col) => (
                            <th key={col.key} className="px-3 py-2 font-semibold whitespace-nowrap">
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: 'var(--ds-border)' }}>
                        {exportPreviewRows.slice(0, 50).map((row, idx) => (
                          <tr key={String(row.id || idx)} className="ds-table-row">
                            {exportPreviewColumns.map((col) => (
                              <td
                                key={col.key}
                                className="px-3 py-2 whitespace-nowrap max-w-[240px] truncate"
                                style={{ color: 'var(--ds-ink)' }}
                              >
                                {formatCellValue(row[col.key]) || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <div
                  className="overflow-auto border rounded-[var(--ds-btn-r)]"
                  style={{ borderColor: 'var(--ds-border)' }}
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="ds-table-head">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Modul</th>
                        <th className="px-3 py-2 font-semibold">Antal fält</th>
                        <th className="px-3 py-2 font-semibold">Sparade poster</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--ds-border)' }}>
                      {SYSTEM_MODULE_LIST.map((mod) => (
                        <tr key={mod.key} className="ds-table-row">
                          <td className="px-3 py-2 font-semibold" style={{ color: 'var(--ds-ink)' }}>
                            {mod.exportLabel}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                            {mod.fields.length}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                            {dbTables[mod.key]?.length || 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <StandardExportButton
                label="Ladda ner"
                variant="primary"
                disabled={Boolean(activeExportModule && selectedExportFields.length === 0)}
                onSelectFormat={handleDownloadExport}
              />
            </div>
          </div>

          {/* Längst ner på exportsidan: tom databas / strukturmall */}
          <div className="ds-card p-4 flex items-center justify-between gap-3">
            <span className="text-xs font-bold" style={{ color: 'var(--ds-ink)' }}>
              Tom databas
            </span>
            <StandardExportButton
              label="Ladda ner"
              variant="secondary"
              direction="up"
              onSelectFormat={handleDownloadEmptyDb}
            />
          </div>
        </div>
      )}

      {/* Säkerhetskopior (automatisk daglig + manuell, 100 dagars lagring) */}
      {backupModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Säkerhetskopior"
          onClick={() => setBackupModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ds-card w-full max-w-xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl"
          >
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Archive className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                <h3 className="text-sm font-bold truncate" style={{ color: 'var(--ds-ink)' }}>
                  Säkerhetskopior ({DAILY_BACKUP_RETENTION_DAYS} dagar)
                </h3>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setBackupModalOpen(false)}
                data-tooltip="Stäng"
                data-tooltip-align="right"
                aria-label="Stäng säkerhetskopior"
                className="ds-btn-secondary ds-icon-btn cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              <p className="text-xs text-[var(--ds-muted)]">
                JSON-kopian innehåller register och länkar, inte bifogade PDF:er eller ritningsfiler.
                Spara sådana filer separat innan du byter dator eller rensar webbläsarens data.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                  {backups.length} sparad(e) kopia(or)
                </span>
                <IconActionButton action="archive"
                  type="button"
                  disabled={backupBusy}
                  onClick={handleCreateManualBackup}
                  className="ds-btn-primary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{backupBusy ? 'Skapar...' : 'Skapa manuell backup'}</span>
                </IconActionButton>
              </div>

              {backupNotice && (
                <div className="px-3 py-2 rounded-[var(--ds-btn-r)] border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                  <span>{backupNotice}</span>
                </div>
              )}

              {backups.length === 0 ? (
                <p className="py-6 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
                  Inga säkerhetskopior sparade ännu.
                </p>
              ) : (
                <div
                  className="divide-y rounded-[var(--ds-btn-r)] border overflow-hidden"
                  style={{ borderColor: 'var(--ds-border)' }}
                >
                  {backups.map((entry) => {
                    const countTotal = Object.values(entry.counts || {}).reduce(
                      (sum, n) => sum + (Number(n) || 0),
                      0
                    );
                    return (
                      <div
                        key={entry.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                        style={{ borderColor: 'var(--ds-border)' }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                              {entry.dateKey}
                            </span>
                            <span
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor:
                                  entry.kind === 'daily'
                                    ? 'var(--ds-accent-soft)'
                                    : 'var(--ds-surface-2)',
                                color:
                                  entry.kind === 'daily'
                                    ? 'var(--ds-accent)'
                                    : 'var(--ds-muted)',
                              }}
                            >
                              {entry.kind === 'daily' ? 'Daglig' : 'Manuell'}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono tabular-nums mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                            {entry.createdAt.slice(0, 16).replace('T', ' ')} · {countTotal} poster
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <IconActionButton action="export"
                            type="button"
                            onClick={() => {
                              const file = downloadLocalBackup(entry);
                              setBackupNotice(`Laddade ner ${file}`);
                            }}
                            data-tooltip="Ladda ner JSON"
                            aria-label="Ladda ner säkerhetskopia"
                            className="ds-btn-secondary ds-icon-btn cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </IconActionButton>
                          <PurgeOnly><IconActionButton action="delete"
                            type="button"
                            onClick={async () => {
                              await deleteLocalBackup(entry.id);
                              await refreshBackups();
                            }}
                            data-tooltip="Ta bort"
                            data-tooltip-align="right"
                            aria-label="Ta bort säkerhetskopia"
                            className="ds-btn-danger ds-icon-btn cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </IconActionButton></PurgeOnly>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        , document.body
      )}

      {/* Modal: Databasmigrering (PostgreSQL / MySQL / MS SQL Server / SQLite) */}
      {migrationModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const activeMeta = SQL_DIALECTS.find((d) => d.id === sqlDialect) || SQL_DIALECTS[0];
            const schemaPreview = generateSqlSchema(sqlDialect);
            const dateStamp = new Date().toISOString().slice(0, 10);

            return (
              <div
                className="ds-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label="Databasmigrering till SQL och andra system"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) setMigrationModalOpen(false);
                }}
              >
                <div
                  className="ds-modal-panel max-w-3xl"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <div
                    className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                    style={{ borderColor: 'var(--ds-border-soft)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                        Produktionsmigrering · Relationella databaser
                      </div>
                      <h2 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                        Migrera till PostgreSQL, MySQL, MS SQL Server eller SQLite
                      </h2>
                    </div>
                    <IconActionButton action="close"
                      type="button"
                      onClick={() => setMigrationModalOpen(false)}
                      className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      aria-label="Stäng"
                    >
                      <X className="w-4 h-4" />
                    </IconActionButton>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-xs">
                    {canViewM365 && (
                      <div className="ds-segmented w-fit">
                        <button
                          type="button"
                          onClick={() => setMigrationTab('sql')}
                          className="ds-segmented-btn cursor-pointer"
                          data-active={migrationTab === 'sql' ? 'true' : 'false'}
                        >
                          Databas / SQL
                        </button>
                        <button
                          type="button"
                          onClick={() => setMigrationTab('m365')}
                          className="ds-segmented-btn cursor-pointer"
                          data-active={migrationTab === 'm365' ? 'true' : 'false'}
                        >
                          Office 365
                        </button>
                      </div>
                    )}

                    {migrationTab === 'm365' && canViewM365 ? (
                      <M365IntegrationsPanel projects={projects} />
                    ) : (
                      <>
                    {/* Val av databasmotor */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Välj måldatabas (SQL-dialekt)
                        </label>
                        <select
                          value={sqlDialect}
                          onChange={(e) => setSqlDialect(e.target.value as SqlDialect)}
                          className="ds-input w-full text-xs cursor-pointer"
                        >
                          {SQL_DIALECTS.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="ds-card p-2.5 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                        <strong style={{ color: 'var(--ds-ink-strong)' }}>{activeMeta.name}:</strong>{' '}
                        {activeMeta.bestFor}. {activeMeta.notes}
                      </div>
                    </div>

                    {/* Jämförelse av vanliga databaser */}
                    <div className="ds-card overflow-hidden">
                      <div className="px-3 py-2 border-b text-[11px] font-bold uppercase tracking-wide" style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}>
                        Så fungerar de vanligaste databasmotorerna
                      </div>
                      <table className="w-full text-left border-collapse text-[11px]">
                        <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                          {SQL_DIALECTS.map((d) => (
                            <tr key={d.id}>
                              <td className="py-2 px-3 font-semibold whitespace-nowrap" style={{ color: 'var(--ds-ink-strong)' }}>
                                {d.name}
                              </td>
                              <td className="py-2 px-3" style={{ color: 'var(--ds-muted)' }}>
                                {d.bestFor}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Relationer, PK & FK */}
                    <div className="ds-card p-3.5 space-y-2">
                      <div className="font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                        Relationer, primärnycklar (PK) &amp; främmande nycklar (FK) — {RELATIONAL_TABLES.length} normaliserade tabeller
                      </div>
                      <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--ds-muted)' }}>
                        <li>
                          <span className="font-mono font-semibold" style={{ color: 'var(--ds-ink)' }}>property_owners (PK: id)</span> →{' '}
                          <span className="font-mono font-semibold" style={{ color: 'var(--ds-ink)' }}>properties (FK: owner_id)</span>
                        </li>
                        <li>
                          <span className="font-mono font-semibold" style={{ color: 'var(--ds-ink)' }}>properties (PK: id)</span> →{' '}
                          <span className="font-mono">occupancies</span>, <span className="font-mono">projects</span>,{' '}
                          <span className="font-mono">workorders</span>, <span className="font-mono">property_docs</span>,{' '}
                          <span className="font-mono">purchases</span>, <span className="font-mono">planned_actions</span> (FK: <span className="font-mono">property_id</span>)
                        </li>
                        <li>
                          <span className="font-mono font-semibold" style={{ color: 'var(--ds-ink)' }}>projects (PK: id)</span> →{' '}
                          <span className="font-mono">project_contacts</span>, <span className="font-mono">project_relocations</span>,{' '}
                          <span className="font-mono">project_documents</span> (FK: <span className="font-mono">project_id ON DELETE CASCADE</span>)
                        </li>
                        <li>
                          Fristående/tvärgående tabeller med index: <span className="font-mono">boundaries</span>,{' '}
                          <span className="font-mono">attachments</span>, <span className="font-mono">passage_inventory</span>,{' '}
                          <span className="font-mono">suppliers</span>, <span className="font-mono">guides</span>,{' '}
                          <span className="font-mono">news</span>.
                        </li>
                      </ul>
                      <div className="pt-1 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                        <strong>Steg vid flytt till produktionsserver:</strong> 1) Kopiera mappen <span className="font-mono">data/dokument/</span> (PDF:er &amp; ritningar) till nya servern. 2) Kör nedladdad SQL-migrering (skapar tabeller, FK-relationer, index och laddar all data i en transaktion). 3) Peka appens backend mot nya databasen via miljövariabler.
                      </div>
                    </div>

                    {/* Förhandsvisning av SQL-schema */}
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>
                        Förhandsvisning av DDL-schema ({activeMeta.name})
                      </div>
                      <pre
                        className="p-3 rounded-lg border text-[11px] font-mono overflow-x-auto max-h-48"
                        style={{
                          backgroundColor: 'var(--ds-surface-2)',
                          borderColor: 'var(--ds-border-soft)',
                          color: 'var(--ds-ink)',
                        }}
                      >
                        {schemaPreview.slice(0, 2600)}
                        {schemaPreview.length > 2600 ? '\n-- ... (ladda ner för komplett fil)' : ''}
                      </pre>
                    </div>

                    {migrationNotice && (
                      <div
                        className="p-2.5 rounded-lg border text-xs font-medium"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, transparent)',
                          borderColor: 'var(--ds-border)',
                          color: 'var(--ds-ink)',
                        }}
                      >
                        {migrationNotice}
                      </div>
                    )}
                      </>
                    )}
                  </div>

                  <div
                    className="px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
                    style={{ borderColor: 'var(--ds-border-soft)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {migrationTab === 'sql' && (
                        <>
                      <IconActionButton action="export"
                        type="button"
                        disabled={migrationBusy}
                        onClick={() => {
                          const fileName = `fastighet-schema-${sqlDialect}-${dateStamp}.sql`;
                          downloadTextFile(generateSqlSchema(sqlDialect), fileName);
                          setMigrationNotice(`Laddade ner SQL-schema: ${fileName}`);
                        }}
                        className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Endast schema (DDL)</span>
                      </IconActionButton>

                      <button
                        type="button"
                        disabled={migrationBusy}
                        onClick={async () => {
                          setMigrationBusy(true);
                          try {
                            const bundle = await api.getBackup();
                            const sql = generateSqlMigration(bundle, sqlDialect);
                            const fileName = `fastighet-migration-${sqlDialect}-${dateStamp}.sql`;
                            downloadTextFile(sql, fileName);
                            setMigrationNotice(`Laddade ner komplett SQL-migrering (schema + data): ${fileName}`);
                          } finally {
                            setMigrationBusy(false);
                          }
                        }}
                        className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>{migrationBusy ? 'Genererar...' : 'Komplett SQL (Schema + Data)'}</span>
                      </button>

                      <IconActionButton action="export"
                        type="button"
                        disabled={migrationBusy}
                        onClick={async () => {
                          setMigrationBusy(true);
                          try {
                            const bundle = await api.getBackup();
                            const relJson = buildNormalizedRelationalJson(bundle);
                            const fileName = `fastighet-relationell-${dateStamp}.json`;
                            downloadTextFile(
                              JSON.stringify(
                                { exportedAt: new Date().toISOString(), tables: relJson },
                                null,
                                2
                              ),
                              fileName,
                              'application/json;charset=utf-8;'
                            );
                            setMigrationNotice(`Laddade ner normaliserad relationell JSON: ${fileName}`);
                          } finally {
                            setMigrationBusy(false);
                          }
                        }}
                        className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Relationell JSON</span>
                      </IconActionButton>

                      <IconActionButton action="export"
                        type="button"
                        disabled={migrationBusy}
                        onClick={async () => {
                          setMigrationBusy(true);
                          try {
                            const bundle = await api.getBackup();
                            const files = bundleToCsvFiles(bundle);
                            for (const [fileName, content] of Object.entries(files)) {
                              downloadTextFile(content, fileName, 'text/csv;charset=utf-8;');
                            }
                            setMigrationNotice(`Laddade ner ${Object.keys(files).length} CSV-filer (en per samling).`);
                          } finally {
                            setMigrationBusy(false);
                          }
                        }}
                        className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>CSV per samling</span>
                      </IconActionButton>
                        </>
                      )}
                    </div>

                    <IconActionButton action="close"
                      type="button"
                      onClick={() => setMigrationModalOpen(false)}
                      className="ds-btn-secondary cursor-pointer"
                    >
                      Stäng
                    </IconActionButton>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
};
