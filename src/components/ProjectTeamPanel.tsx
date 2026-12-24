import { IconActionButton } from './IconActionButton';
import React, { useState } from 'react';
import { AppUser, Project, ProjectType } from '../types/index.ts';
import { PROJECT_TYPES, PROJECT_FEATURES, isFeatureVisible, featureHasData, toggleFeature, isFixedProjectType, LEGACY_TYPE_SUGGESTION } from '../utils/projectTypes.ts';
import { Users, Plus, X, Star } from 'lucide-react';

interface Props {
  project: Project;
  users?: AppUser[];
  canEdit?: boolean;
  onUpdateProject: (updates: Partial<Project>) => Promise<void>;
}

/** Projektansvarig + medverkande lokalsamordnare, projekttyp och funktioner. */
export const ProjectTeamPanel: React.FC<Props> = ({ project, users = [], canEdit = true, onUpdateProject }) => {
  const [addId, setAddId] = useState('');
  const active = users.filter((u) => u.active !== false);
  const responsible = active.find((u) => u.id === project.responsibleUserId);
  const members = (project.memberUserIds || [])
    .map((id) => active.find((u) => u.id === id))
    .filter(Boolean) as AppUser[];
  const candidates = active.filter(
    (u) => u.id !== project.responsibleUserId && !(project.memberUserIds || []).includes(u.id)
  );
  const suggestion = !isFixedProjectType(project.projectType)
    ? LEGACY_TYPE_SUGGESTION[project.projectType]
    : undefined;

  const setResponsible = async (userId: string) => {
    const user = active.find((u) => u.id === userId);
    await onUpdateProject({
      responsibleUserId: userId || undefined,
      projectLeader: user?.name || project.projectLeader,
      projectLeaderEmail: user?.email || project.projectLeaderEmail,
      memberUserIds: (project.memberUserIds || []).filter((id) => id !== userId),
    });
  };

  return (
    <div className="ds-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Users className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
        <h3 className="text-xs font-bold" style={{ color: 'var(--ds-ink-strong)' }}>Projektteam</h3>
        <label className="text-[11px] ml-auto flex items-center gap-1.5" style={{ color: 'var(--ds-muted)' }}>
          Typ
          <select
            aria-label="Projekttyp"
            className="ds-input"
            value={project.projectType}
            disabled={!canEdit}
            onChange={(e) => void onUpdateProject({ projectType: e.target.value as ProjectType })}
          >
            {!isFixedProjectType(project.projectType) && (
              <option value={project.projectType}>{project.projectType} (äldre typ)</option>
            )}
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      {suggestion && canEdit && (
        <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
          Äldre typ. Byt till <strong>{suggestion}</strong> när du vill — ingen information försvinner.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
          <Star className="w-3.5 h-3.5" aria-hidden="true" /> Projektansvarig
        </span>
        {canEdit && active.length > 0 ? (
          <select
            aria-label="Projektansvarig"
            className="ds-input"
            value={project.responsibleUserId || ''}
            onChange={(e) => void setResponsible(e.target.value)}
          >
            <option value="">{project.projectLeader || 'Välj användare…'}</option>
            {active.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        ) : (
          <span>{responsible?.name || project.projectLeader || 'Ej angiven'}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span style={{ color: 'var(--ds-muted)' }}>Medverkande:</span>
        {members.length === 0 && <span style={{ color: 'var(--ds-muted)' }}>inga ännu</span>}
        {members.map((u) => (
          <span key={u.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--ds-border)' }}>
            {u.name}
            {canEdit && (
              <IconActionButton action="close"
                type="button"
                aria-label={`Ta bort ${u.name} som medverkande`}
                title={`Ta bort ${u.name}`}
                className="ds-no-touch-min cursor-pointer"
                onClick={() => void onUpdateProject({ memberUserIds: (project.memberUserIds || []).filter((id) => id !== u.id) })}
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </IconActionButton>
            )}
          </span>
        ))}
        {canEdit && candidates.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <select aria-label="Lägg till medverkande lokalsamordnare" className="ds-input" value={addId} onChange={(e) => setAddId(e.target.value)}>
              <option value="">Lägg till…</option>
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
            <IconActionButton action="add"
              type="button"
              aria-label="Lägg till medverkande"
              title="Lägg till medverkande"
              disabled={!addId}
              className="ds-btn-secondary ds-icon-btn cursor-pointer disabled:opacity-40"
              onClick={() => {
                if (!addId) return;
                void onUpdateProject({ memberUserIds: [...(project.memberUserIds || []), addId] });
                setAddId('');
              }}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span style={{ color: 'var(--ds-muted)' }}>Funktioner:</span>
        {PROJECT_FEATURES.map(({ key, label }) => {
          const visible = isFeatureVisible(project, key);
          const hasData = featureHasData(project, key);
          return (
            <button
              key={key}
              type="button"
              disabled={!canEdit || hasData}
              aria-pressed={visible}
              title={hasData ? `${label}: har registrerad information och visas alltid` : visible ? `Dölj ${label} (data bevaras)` : `Visa ${label}`}
              className="px-2 py-0.5 rounded-full border cursor-pointer disabled:cursor-default"
              style={{
                borderColor: 'var(--ds-border)',
                backgroundColor: visible ? 'color-mix(in srgb, var(--ds-accent) 14%, transparent)' : 'transparent',
                color: visible ? 'var(--ds-ink-strong)' : 'var(--ds-muted)',
                opacity: visible ? 1 : 0.75,
              }}
              onClick={() => void onUpdateProject(toggleFeature(project, key))}
            >
              {visible ? '✓ ' : '+ '}{label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
