import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useMemo, useState } from 'react';
import {
  Project,
  ProjectChecklist,
  ProjectTemplate,
} from '../types/index.ts';
import { instantiateTemplateChecklists } from '../utils/projectTemplates.ts';
import { blockedItems, evaluateItemAction } from '../utils/projectModule.ts';
import {
  CheckCircle2,
  Circle,
  ClipboardList,
  FolderPlus,
  Plus,
  X,
  Trash2,
} from 'lucide-react';

interface ProjectChecklistsTabProps {
  project: Project;
  templates: ProjectTemplate[];
  canEdit: boolean;
  activeUserName: string;
  onUpdateProject: (updates: Partial<Project>) => Promise<void>;
}

export const ProjectChecklistsTab: React.FC<ProjectChecklistsTabProps> = ({
  project,
  templates,
  canEdit,
  activeUserName,
  onUpdateProject,
}) => {
  const checklists = project.checklists || [];
  const templatesWithChecklists = useMemo(
    () => templates.filter((t) => Array.isArray(t.checklists) && t.checklists.length > 0),
    [templates]
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templatesWithChecklists[0]?.id || ''
  );
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customLines, setCustomLines] = useState('');
  const [newItemDrafts, setNewItemDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [overrideDraft, setOverrideDraft] = useState<{ checklistId: string; itemId: string; action: 'start' | 'done'; reason: string } | null>(null);
  const [blockMessage, setBlockMessage] = useState('');

  const persistChecklists = async (next: ProjectChecklist[]) => {
    setSaving(true);
    try {
      await onUpdateProject({ checklists: next });
    } finally {
      setSaving(false);
    }
  };

  const handleAddFromTemplate = async () => {
    const tplId = selectedTemplateId || templatesWithChecklists[0]?.id;
    const tpl = templatesWithChecklists.find((t) => t.id === tplId);
    if (!tpl || !tpl.checklists?.length) return;
    const added = instantiateTemplateChecklists(tpl.checklists, tpl.id);
    if (added.length === 0) return;
    await persistChecklists([...checklists, ...added]);
  };

  const handleCreateCustomChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = customName.trim();
    if (!title) return;
    const lines = customLines
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    const now = new Date().toISOString();
    const stamp = Date.now();
    const created: ProjectChecklist = {
      id: `cl-${stamp}-${Math.random().toString(36).slice(2, 5)}`,
      templateId: null,
      name: title,
      items: lines.map((line, idx) => ({
        id: `cli-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        title: line,
        done: false,
        doneAt: null,
        doneBy: null,
      })),
      createdAt: now,
      updatedAt: now,
    };
    await persistChecklists([...checklists, created]);
    setCustomName('');
    setCustomLines('');
    setShowCustomForm(false);
  };

  const applyItemAction = async (
    checklistId: string,
    itemId: string,
    action: 'start' | 'done',
    overrideReason?: string
  ) => {
    const cl = checklists.find((c) => c.id === checklistId);
    if (!cl) return;
    const result = evaluateItemAction(cl.items, itemId, action, {
      overrideReason,
      decidedBy: activeUserName,
    });
    if (!result.ok || !result.items) {
      setBlockMessage(result.reason || 'Punkten är blockerad av ett beroende.');
      setOverrideDraft({ checklistId, itemId, action, reason: '' });
      return;
    }
    setBlockMessage('');
    setOverrideDraft(null);
    const now = new Date().toISOString();
    const next = checklists.map((c) =>
      c.id !== checklistId
        ? c
        : {
            ...c,
            updatedAt: now,
            items: result.items!.map((it) =>
              it.id === itemId && action === 'done'
                ? { ...it, doneAt: now, doneBy: activeUserName }
                : it
            ),
          }
    );
    setSaving(true);
    try {
      await onUpdateProject(
        result.changeEntry
          ? { checklists: next, changeLog: [...(project.changeLog || []), result.changeEntry] }
          : { checklists: next }
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleItem = async (checklistId: string, itemId: string) => {
    if (!canEdit) return;
    const item = checklists.find((c) => c.id === checklistId)?.items.find((i) => i.id === itemId);
    if (!item) return;
    if (item.done) {
      // Ångra klarmarkering är alltid tillåtet.
      const now = new Date().toISOString();
      await persistChecklists(
        checklists.map((cl) =>
          cl.id !== checklistId
            ? cl
            : {
                ...cl,
                updatedAt: now,
                items: cl.items.map((it) =>
                  it.id === itemId
                    ? { ...it, done: false, status: 'ej påbörjad' as const, doneAt: null, doneBy: null }
                    : it
                ),
              }
        )
      );
      return;
    }
    await applyItemAction(checklistId, itemId, 'done');
  };

  const handleAddItem = async (checklistId: string) => {
    const text = (newItemDrafts[checklistId] || '').trim();
    if (!text) return;
    const now = new Date().toISOString();
    const next = checklists.map((cl) => {
      if (cl.id !== checklistId) return cl;
      return {
        ...cl,
        updatedAt: now,
        items: [
          ...cl.items,
          {
            id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            title: text,
            done: false,
            doneAt: null,
            doneBy: null,
          },
        ],
      };
    });
    setNewItemDrafts((prev) => ({ ...prev, [checklistId]: '' }));
    await persistChecklists(next);
  };

  const handleRemoveItem = async (checklistId: string, itemId: string) => {
    const now = new Date().toISOString();
    const next = checklists.map((cl) => {
      if (cl.id !== checklistId) return cl;
      return {
        ...cl,
        updatedAt: now,
        items: cl.items.filter((it) => it.id !== itemId),
      };
    });
    await persistChecklists(next);
  };

  const handleDeleteChecklist = async (checklistId: string) => {
    const next = checklists.filter((cl) => cl.id !== checklistId);
    await persistChecklists(next);
  };

  return (
    <div className="space-y-4">
      {/* Verktygsrad: Lägg till checklista från mall eller skapa ny egen */}
      {canEdit && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            {templatesWithChecklists.length > 0 && (
              <>
                <select
                  aria-label="Välj checklistemall"
                  value={selectedTemplateId || templatesWithChecklists[0]?.id || ''}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                >
                  {templatesWithChecklists.map((tpl) => {
                    const count = (tpl.checklists || []).reduce((s, c) => s + (c.items?.length || 0), 0);
                    return (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({count} punkter)
                      </option>
                    );
                  })}
                </select>
                <IconActionButton action="add"
                  type="button"
                  disabled={saving}
                  onClick={handleAddFromTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white cursor-pointer disabled:opacity-50"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Lägg till från mall</span>
                </IconActionButton>
              </>
            )}
          </div>

          <IconActionButton action="close"
            type="button"
            onClick={() => setShowCustomForm((v) => !v)}
            aria-label={showCustomForm ? 'Stäng formulär' : 'Ny egen checklista'}
            title={showCustomForm ? 'Stäng formulär' : 'Ny egen checklista'}
            className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
          >
            {showCustomForm ? <X className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
          </IconActionButton>
        </div>
      )}

      {/* Formulär för ny egen checklista */}
      {canEdit && showCustomForm && (
        <form
          onSubmit={handleCreateCustomChecklist}
          className="bg-white rounded-xl border border-teal-200 p-4 space-y-3 shadow-2xs"
        >
          <h4 className="text-xs font-bold text-slate-900">Skapa ny checklista på detta projekt</h4>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Namn på checklista</label>
            <input
              type="text"
              required
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="t.ex. Nytt passagesystem eller Inflyttningskontroll"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Punkter (en punkt per rad — valfritt, kan även läggas till efteråt)
            </label>
            <textarea
              rows={5}
              value={customLines}
              onChange={(e) => setCustomLines(e.target.value)}
              placeholder={'Behovsanalys\nPlanering\nPlatsbesök med leverantör\nSlutbesiktning'}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Avbryt
            </button>
            <button
              type="submit"
              disabled={saving || !customName.trim()}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white cursor-pointer disabled:opacity-50"
            >
              Lägg till checklista
            </button>
          </div>
        </form>
      )}

      {/* Lista med projektets checklistor */}
      {checklists.length === 0 ? (
        <div className="ds-empty-state">
          <span className="ds-empty-icon" aria-hidden="true">
            <ClipboardList className="w-5 h-5" />
          </span>
          <p className="text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
            Inga checklistor på detta projekt ännu
          </p>
          <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
            Välj en färdig mall ovan (t.ex. <strong>Nytt passagesystem</strong>) eller skapa en egen checklista.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {checklists.map((cl) => {
            const total = cl.items.length;
            const doneCount = cl.items.filter((i) => i.done).length;
            const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
            const blockedById = new Map(blockedItems(cl.items).map((b) => [b.item.id, b]));
            return (
              <div key={cl.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="w-4 h-4 text-teal-700 shrink-0" />
                    <h4 className="text-sm font-bold text-slate-900 truncate">{cl.name}</h4>
                    <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                      {doneCount}/{total} ({pct}%)
                    </span>
                  </div>
                  {canEdit && (
                    <PurgeOnly><IconActionButton action="delete"
                      type="button"
                      onClick={() => handleDeleteChecklist(cl.id)}
                      title="Ta bort checklista"
                      aria-label="Ta bort checklista"
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </IconActionButton></PurgeOnly>
                  )}
                </div>

                {/* Progress bar */}
                <div className="h-1.5 bg-slate-100">
                  <div
                    className="h-full bg-teal-600 transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="divide-y divide-slate-100">
                  {cl.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`px-4 py-2.5 flex items-start justify-between gap-3 transition-colors ${
                        item.done ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleToggleItem(cl.id, item.id)}
                        className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer disabled:cursor-default"
                      >
                        {item.done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <span
                            className={`text-xs leading-relaxed ${
                              item.done ? 'line-through text-slate-400' : 'text-slate-800 font-medium'
                            }`}
                          >
                            <span className="font-mono text-[11px] text-slate-400 mr-1.5">{idx + 1}.</span>
                            {item.title}
                          </span>
                          {item.done && item.doneBy && (
                            <p className="text-[11px] text-emerald-700 mt-0.5">
                              Klarmarkerad av {item.doneBy}
                              {item.doneAt ? ` · ${item.doneAt.slice(0, 10)}` : ''}
                            </p>
                          )}
                          {(item.phase || item.responsible || item.supplierName || item.dueDate || item.status === 'pågår') && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {[item.phase, item.responsible ? `Ansvarig: ${item.responsible}` : '', item.supplierName ? `Leverantör: ${item.supplierName}` : '', item.dueDate ? `Planerat: ${item.dueDate}` : '', item.status === 'pågår' && !item.done ? 'Pågår' : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                          {blockedById.has(item.id) && (
                            <p className="text-[11px] font-semibold text-amber-700 mt-0.5" role="status">
                              {blockedById.get(item.id)?.reason}
                            </p>
                          )}
                          {item.overrideReason && (
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              Beroende överkört: {item.overrideReason} (loggat i ändringsloggen)
                            </p>
                          )}
                        </div>
                      </button>

                      {canEdit && !item.done && item.status !== 'pågår' && item.dependsOnPhase && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => applyItemAction(cl.id, item.id, 'start')}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          Påbörja
                        </button>
                      )}

                      {canEdit && (
                        <PurgeOnly><IconActionButton action="delete"
                          type="button"
                          onClick={() => handleRemoveItem(cl.id, item.id)}
                          title="Ta bort punkt"
                          aria-label="Ta bort punkt"
                          className="p-1 text-slate-300 hover:text-rose-600 rounded cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconActionButton></PurgeOnly>
                      )}
                    </div>
                  ))}
                </div>

                {overrideDraft && overrideDraft.checklistId === cl.id && (
                  <form
                    className="px-4 py-3 bg-amber-50 border-t border-amber-200 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!overrideDraft.reason.trim()) return;
                      void applyItemAction(cl.id, overrideDraft.itemId, overrideDraft.action, overrideDraft.reason);
                    }}
                  >
                    <p className="text-xs font-semibold text-amber-900" role="alert">{blockMessage}</p>
                    <label className="block text-xs font-medium text-amber-900">
                      Anledning till att köra över beroendet (loggas i ändringsloggen)
                      <input
                        type="text"
                        required
                        value={overrideDraft.reason}
                        onChange={(e) => setOverrideDraft({ ...overrideDraft, reason: e.target.value })}
                        placeholder="T.ex. Bygget klart i praktiken, avstämt med byggledaren"
                        className="mt-1 w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" disabled={saving || !overrideDraft.reason.trim()} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white cursor-pointer disabled:opacity-50">
                        Kör över och logga
                      </button>
                      <button type="button" onClick={() => { setOverrideDraft(null); setBlockMessage(''); }} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white cursor-pointer">
                        Avbryt
                      </button>
                    </div>
                  </form>
                )}

                {canEdit && (
                  <div className="px-4 py-2.5 bg-slate-50/60 border-t border-slate-100 flex items-center gap-2">
                    <input
                      type="text"
                      value={newItemDrafts[cl.id] || ''}
                      onChange={(e) =>
                        setNewItemDrafts((prev) => ({ ...prev, [cl.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleAddItem(cl.id);
                        }
                      }}
                      placeholder="Lägg till ny punkt i checklistan..."
                      className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                    <IconActionButton action="add"
                      type="button"
                      disabled={saving || !(newItemDrafts[cl.id] || '').trim()}
                      onClick={() => handleAddItem(cl.id)}
                      aria-label="Lägg till checklistpunkt"
                      title="Lägg till checklistpunkt"
                      className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </IconActionButton>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
