import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AppUser,
  AuthMode,
  DashboardProfile,
  ModuleConfig,
  UserStartView,
  PermissionLevel,
  PermissionModuleKey,
  RoleKey,
} from '../types/index.ts';
import {
  DASHBOARD_PROFILES,
  effectivePerms,
  PERMISSION_LEVELS,
  PERMISSION_MODULES,
  PERMISSION_ROLES,
  ROLE_BY_KEY,
} from '../utils/permissions.ts';
import { getStartViewOptions } from './Navbar.tsx';
import { deriveUsername } from '../utils/vault.ts';
import { useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import {
  ListSelectCheckbox,
  ListSelectTd,
  ListSelectTh,
  useListSelection,
} from './ListSelectCheckbox.tsx';
import {
  Edit3,
  KeyRound,
  LogIn,
  RotateCcw,
  Search,
  Shield,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface UserPermissionsManagerProps {
  users: AppUser[];
  activeUser: AppUser;
  moduleConfig: ModuleConfig;
  canEditUsers: boolean;
  authMode?: AuthMode;
  openCreateInitially?: boolean;
  onConsumeCreateFlag?: () => void;
  onCreateUser: (data: Partial<AppUser> & { password?: string }) => Promise<AppUser>;
  onUpdateUser: (id: string, updates: Partial<AppUser>) => Promise<void>;
  onSetUserPassword?: (userId: string, password: string, mustChangePassword: boolean) => Promise<void>;
  onSwitchUser: (userId: string) => void;
}

export const UserPermissionsManager: React.FC<UserPermissionsManagerProps> = ({
  users,
  activeUser,
  moduleConfig,
  canEditUsers,
  authMode = 'express',
  openCreateInitially,
  onConsumeCreateFlag,
  onCreateUser,
  onUpdateUser,
  onSetUserPassword,
  onSwitchUser,
}) => {
  const [viewMode, setViewMode] = useViewMode('users', 'list');
  const [activeTab, setActiveTab] = useState<'users' | 'matrix'>('users');
  const [searchQuery, setSearchQuery] = useState('');

  // Create / Edit User modal state
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uStartPassword, setUStartPassword] = useState('');
  const [uInitials, setUInitials] = useState('');
  const [uTitle, setUTitle] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRole, setURole] = useState<RoleKey>('coordinator');
  const [uDashboard, setUDashboard] = useState<DashboardProfile | ''>('');
  const [uStartView, setUStartView] = useState<UserStartView | ''>('');
  const [uActive, setUActive] = useState(true);
  const [uPermsOverride, setUPermsOverride] = useState<Partial<Record<PermissionModuleKey, PermissionLevel>>>({});
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [userFormErr, setUserFormErr] = useState<string | null>(null);

  // Set/Reset Password modal state
  const [passwordTargetUser, setPasswordTargetUser] = useState<AppUser | null>(null);
  const [targetPw, setTargetPw] = useState('');
  const [targetMustChange, setTargetMustChange] = useState(true);
  const [pwModalErr, setPwModalErr] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const startOptions = getStartViewOptions(
    { active: true, role: uRole, perms: uPermsOverride } as AppUser, moduleConfig,
  );
  const startViewForSave = startOptions.some((item) => item.id === uStartView) ? uStartView : '';

  const openNewUserModal = () => {
    setEditingUser(null);
    setUName('');
    setUUsername('');
    setUStartPassword('');
    setUInitials('');
    setUTitle('');
    setUEmail('');
    setUPhone('');
    setURole('coordinator');
    setUDashboard('');
    setUStartView('');
    setUActive(true);
    setUPermsOverride({});
    setUserFormErr(null);
    setIsUserModalOpen(true);
  };

  const openEditUserModal = (user: AppUser) => {
    setEditingUser(user);
    setUName(user.name);
    setUUsername(user.username || deriveUsername(user));
    setUStartPassword('');
    setUInitials(user.initials);
    setUTitle(user.title);
    setUEmail(user.email);
    setUPhone(user.phone || '');
    setURole(user.role);
    setUDashboard(user.dashboard || '');
    setUStartView(user.startView || '');
    setUActive(user.active);
    setUPermsOverride(user.perms ? { ...user.perms } : {});
    setUserFormErr(null);
    setIsUserModalOpen(true);
  };

  const openSetPasswordModal = (user: AppUser) => {
    setPasswordTargetUser(user);
    setTargetPw('');
    setTargetMustChange(true);
    setPwModalErr(null);
  };

  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;

  useEffect(() => {
    if (openCreateInitially) {
      if (canEditUsers) {
        setActiveTab('users');
        openNewUserModal();
      }
      onConsumeCreateFlagRef.current?.();
    }
  }, [openCreateInitially, canEditUsers]);

  useEffect(() => {
    if (!isUserModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsUserModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isUserModalOpen]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      const roleLabel = ROLE_BY_KEY[u.role]?.label || u.role;
      return `${u.name} ${u.title} ${u.email} ${roleLabel}`.toLowerCase().includes(q);
    });
  }, [users, searchQuery]);

  const userSel = useListSelection(
    useMemo(() => filteredUsers.map((u) => u.id), [filteredUsers])
  );

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserFormErr(null);
    if (!uName.trim()) return;
    if (!editingUser && authMode !== 'demo' && (uActive || uStartPassword.trim()) && uStartPassword.trim().length < 8) {
      setUserFormErr('Aktiva användare behöver ett startlösenord med minst 8 tecken.');
      return;
    }
    setIsSavingUser(true);
    try {
      const cleanedPerms = Object.keys(uPermsOverride).length > 0 ? uPermsOverride : {};
      const derivedUn =
        uUsername.trim().toLowerCase() ||
        deriveUsername({ name: uName.trim(), email: uEmail.trim() });
      const payload: Partial<AppUser> & { password?: string } = {
        name: uName.trim(),
        username: derivedUn,
        initials: uInitials.trim().toUpperCase(),
        title: uTitle.trim() || ROLE_BY_KEY[uRole]?.label,
        email: uEmail.trim(),
        phone: uPhone.trim() || undefined,
        role: uRole,
        dashboard: uDashboard,
        startView: startViewForSave,
        active: uActive,
        perms: cleanedPerms,
      };
      if (editingUser) {
        await onUpdateUser(editingUser.id, payload);
      } else {
        if (authMode !== 'demo' && uStartPassword.trim().length >= 8) {
          payload.password = uStartPassword.trim();
          payload.mustChangePassword = true;
        }
        await onCreateUser(payload);
      }
      setIsUserModalOpen(false);
    } catch (err) {
      setUserFormErr(err instanceof Error ? err.message : 'Kunde inte spara användare.');
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleSaveTargetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTargetUser || !onSetUserPassword) return;
    setPwModalErr(null);
    if (targetPw.length < 8) {
      setPwModalErr('Lösenordet måste vara minst 8 tecken.');
      return;
    }
    setSavingPw(true);
    try {
      await onSetUserPassword(passwordTargetUser.id, targetPw, targetMustChange);
      setPasswordTargetUser(null);
      setTargetPw('');
    } catch (err) {
      setPwModalErr(err instanceof Error ? err.message : 'Kunde inte spara lösenord.');
    } finally {
      setSavingPw(false);
    }
  };

  const setModuleOverride = (modKey: PermissionModuleKey, level: PermissionLevel) => {
    const roleDefault = ROLE_BY_KEY[uRole]?.perms[modKey] || 'none';
    setUPermsOverride((prev) => {
      const next = { ...prev };
      if (level === roleDefault) {
        delete next[modKey];
      } else {
        next[modKey] = level;
      }
      return next;
    });
  };

  const levelBadgeStyle = (lvl: PermissionLevel) => {
    if (lvl === 'edit') return 'text-emerald-800 bg-emerald-50 border-emerald-200';
    if (lvl === 'read') return 'text-sky-800 bg-sky-50 border-sky-200';
    return 'text-slate-500 bg-slate-50 border-slate-200';
  };

  const levelShort = (lvl: PermissionLevel) => (lvl === 'edit' ? 'Ändra' : lvl === 'read' ? 'Läsa' : '—');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {canEditUsers && activeTab === 'users' && (
            <IconActionButton action="add"
              type="button"
              onClick={openNewUserModal}
              title="Skapa nytt användarkonto och ställ in roll och behörighet"
              className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Ny användare</span>
            </IconActionButton>
          )}
          {[
            { id: 'users', label: `Användare (${users.length})`, icon: Users, hint: 'Hantera användarkonton och byt aktiv användare' },
            { id: 'matrix', label: 'Rollmatris', icon: Shield, hint: 'Se behörigheter per roll och modul' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.hint}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`ds-btn-control inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'ds-btn-primary border-transparent'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}

        </div>
        {activeTab === 'users' && (
          <>
            <div className="relative flex-1 min-w-[min(100%,14rem)] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Sök användare, roll eller titel..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center ml-auto gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <UserCheck className="w-4 h-4 text-teal-700" />
                <span>
                  Inloggad just nu: <strong>{activeUser.name}</strong> ({ROLE_BY_KEY[activeUser.role]?.label})
                </span>
              </div>
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
            </div>
          </>
        )}
      </div>

      {/* TAB 1: ANVÄNDARE */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {viewMode === 'list' ? (
            <div className="ds-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                      <ListSelectTh
                        checked={userSel.allSelected}
                        indeterminate={userSel.someSelected}
                        onChange={userSel.toggleAll}
                      />
                      <th className="py-2.5 px-4">Användare</th>
                      <th className="py-2.5 px-4">Roll</th>
                      <th className="py-2.5 px-4 hidden md:table-cell">Behörighet</th>
                      <th className="py-2.5 px-4 hidden sm:table-cell">Kontakt</th>
                      <th className="py-2.5 px-4 text-right">Åtgärd</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredUsers.map((u) => {
                      const roleDef = ROLE_BY_KEY[u.role];
                      const isCurrent = u.id === activeUser.id;
                      const eff = effectivePerms(u);
                      const editCount = Object.values(eff).filter((v) => v === 'edit').length;
                      const readCount = Object.values(eff).filter((v) => v === 'read').length;

                      return (
                        <tr
                          key={u.id}
                          className={`hover:bg-slate-50/80 ${!u.active ? 'opacity-65' : ''} ${
                            userSel.isSelected(u.id) ? 'bg-[var(--ds-accent-soft)]/50' : ''
                          }`}
                        >
                          <ListSelectTd
                            checked={userSel.isSelected(u.id)}
                            onChange={() => userSel.toggle(u.id)}
                          />
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-teal-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                                {u.initials}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5 flex-wrap">
                                  <span>{u.name}</span>
                                  {isCurrent && (
                                    <span className="text-[10px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                      Aktiv
                                    </span>
                                  )}
                                  {authMode !== 'demo' && !u.hasCredential && u.username !== 'demo' && (
                                    <span className="text-[10px] font-medium text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                      Behöver lösenord
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {u.title}
                                  {authMode !== 'demo' ? ` · @${u.username || deriveUsername(u)}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                            {roleDef?.label || u.role}
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell font-mono tabular-nums text-slate-600">
                            {editCount} ändra · {readCount} läsa
                          </td>
                          <td className="py-3 px-4 hidden sm:table-cell font-mono text-slate-500 truncate max-w-[200px]">
                            {u.email}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {authMode === 'demo' && !isCurrent && u.active && (
                                <button
                                  type="button"
                                  onClick={() => onSwitchUser(u.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-teal-50 cursor-pointer"
                                >
                                  <LogIn className="w-3.5 h-3.5 text-teal-700" />
                                  <span>Byt</span>
                                </button>
                              )}
                              {canEditUsers && authMode !== 'demo' && onSetUserPassword && (
                                <button
                                  type="button"
                                  onClick={() => openSetPasswordModal(u)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-amber-50 hover:border-amber-300 cursor-pointer"
                                >
                                  <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                                  <span>Lösenord</span>
                                </button>
                              )}
                              {canEditUsers && (
                                <IconActionButton action="edit"
                                  type="button"
                                  onClick={() => openEditUserModal(u)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Ändra</span>
                                </IconActionButton>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
          <div className="space-y-2.5">
            {filteredUsers.length > 0 && (
              <div className="px-1 flex items-center">
                <ListSelectCheckbox
                  checked={userSel.allSelected}
                  indeterminate={userSel.someSelected}
                  onChange={userSel.toggleAll}
                  ariaLabel="Välj alla"
                />
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredUsers.map((u) => {
                const roleDef = ROLE_BY_KEY[u.role];
                const isCurrent = u.id === activeUser.id;
                const customCount = u.perms ? Object.keys(u.perms).length : 0;
                const dashLabel =
                  DASHBOARD_PROFILES.find((d) => d.key === u.dashboard)?.label.split('–')[0].trim() ||
                  'Enligt rollen';
                const eff = effectivePerms(u);
                const editCount = Object.values(eff).filter((v) => v === 'edit').length;
                const readCount = Object.values(eff).filter((v) => v === 'read').length;
                const needsPassword = authMode !== 'demo' && !u.hasCredential && u.username !== 'demo';

                return (
                  <div
                    key={u.id}
                    className={`ds-card p-4 flex flex-col justify-between gap-3 ${
                      isCurrent ? 'ring-2 ring-teal-600/30 border-teal-600' : ''
                    } ${!u.active ? 'opacity-65' : ''} ${
                      userSel.isSelected(u.id) ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]/30' : ''
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <ListSelectCheckbox
                            checked={userSel.isSelected(u.id)}
                            onChange={() => userSel.toggle(u.id)}
                            ariaLabel="Välj rad"
                          />
                          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {u.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-bold text-slate-900 truncate">{u.name}</p>
                            {isCurrent && (
                              <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                Aktiv vy
                              </span>
                            )}
                            {needsPassword && (
                              <span className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                Behöver lösenord
                              </span>
                            )}
                            {!u.active && (
                              <span className="text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                Inaktiv
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 truncate">
                            {u.title}
                            {authMode !== 'demo' ? ` · @${u.username || deriveUsername(u)}` : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-100">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Roll</span>
                        <span className="font-semibold text-slate-800">{roleDef?.label || u.role}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Startsida</span>
                        <span className="font-medium text-slate-700">{dashLabel}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Modulåtkomst</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {editCount} ändra · {readCount} läsa
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Anpassningar</span>
                        <span className="font-medium text-slate-700">
                          {customCount > 0 ? `${customCount} överridna` : 'Rollens standard'}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs text-slate-500 font-mono truncate">
                      {u.email}
                      {u.phone ? ` · ${u.phone}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    {authMode === 'demo' && !isCurrent && u.active ? (
                      <button
                        type="button"
                        onClick={() => onSwitchUser(u.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-teal-50 hover:border-teal-300 cursor-pointer whitespace-nowrap"
                      >
                        <LogIn className="w-3.5 h-3.5 text-teal-700" />
                        <span>Logga in som</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {isCurrent
                          ? 'Inloggad just nu'
                          : !u.active
                          ? 'Konto avaktiverat'
                          : u.hasCredential
                          ? 'Lösenord satt'
                          : 'Saknar lösenord'}
                      </span>
                    )}

                    <div className="inline-flex items-center gap-1.5">
                      {canEditUsers && authMode !== 'demo' && onSetUserPassword && (
                        <button
                          type="button"
                          onClick={() => openSetPasswordModal(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-amber-900 border border-slate-200 rounded-lg hover:bg-amber-50 hover:border-amber-300 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                          <span>Sätt lösenord</span>
                        </button>
                      )}

                      {canEditUsers && (
                        <IconActionButton action="edit"
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Ändra</span>
                        </IconActionButton>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
          )}
        </div>
      )}

      {/* TAB 2: ROLLER & MATRIS */}
      {activeTab === 'matrix' && (
        <div className="space-y-4">
          <div className="ds-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2
                className="text-sm font-bold text-slate-900"
                title="Varje roll har fasta grundrättigheter som kan finjusteras per enskild användare."
              >
                Behörighetsmatris per roll
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {PERMISSION_MODULES.length} moduler · {PERMISSION_ROLES.length} roller
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left">
                    <th className="py-2.5 px-3 font-semibold text-slate-700 sm:sticky sm:left-0 bg-slate-50 min-w-36 sm:min-w-44">
                      Modul / Funktion
                    </th>
                    {PERMISSION_ROLES.map((r) => {
                      const cnt = users.filter((u) => u.role === r.key && u.active).length;
                      return (
                        <th key={r.key} className="py-2.5 px-2.5 font-semibold text-slate-700 whitespace-nowrap">
                          <div>{r.label}</div>
                          <div className="text-[10px] font-normal text-slate-500 tabular-nums">
                            {cnt} anv
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {PERMISSION_MODULES.map((m) => (
                    <tr key={m.key} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 sm:sticky sm:left-0 bg-white">
                        <div className="font-medium text-slate-900">{m.label}</div>
                        <div className="text-[11px] text-slate-500">{m.group}</div>
                      </td>
                      {PERMISSION_ROLES.map((r) => {
                        const lvl = r.perms[m.key];
                        return (
                          <td key={r.key} className="py-2.5 px-2.5">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${levelBadgeStyle(
                                lvl
                              )}`}
                            >
                              {levelShort(lvl)}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SKAPA / ÄNDRA ANVÄNDARE */}
      {isUserModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setIsUserModalOpen(false)}
        >
          <div
            className="ds-modal-panel max-w-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-3.5 border-b flex items-start justify-between gap-3"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <div className="min-w-0">
                <h3 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                  {editingUser ? `Ändra användare – ${editingUser.name}` : 'Skapa ny användare'}
                </h3>
                <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                  Välj roll, översiktsprofil och finjustera behörigheten per modul.
                </p>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                className="ds-icon-btn ds-btn-secondary shrink-0 cursor-pointer"
                aria-label="Stäng användardialog"
                data-tooltip="Stäng"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <form onSubmit={handleSaveUser} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Namn *</label>
                  <input
                    type="text"
                    required
                    value={uName}
                    onChange={(e) => setUName(e.target.value)}
                    placeholder="T.ex. Anna Andersson"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Initialer</label>
                  <input
                    type="text"
                    maxLength={3}
                    value={uInitials}
                    onChange={(e) => setUInitials(e.target.value)}
                    placeholder="AA"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titel</label>
                  <input
                    type="text"
                    value={uTitle}
                    onChange={(e) => setUTitle(e.target.value)}
                    placeholder="Lokalsamordnare / Tekniker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">E-post</label>
                  <input
                    type="email"
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="namn@example.invalid"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Telefon</label>
                  <input
                    type="text"
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    placeholder="010-100 20 00"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Roll *</label>
                  <select
                    value={uRole}
                    onChange={(e) => {
                      setURole(e.target.value as RoleKey);
                      setUPermsOverride({});
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {PERMISSION_ROLES.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label} – {r.desc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Översiktsprofil
                  </label>
                  <select
                    value={uDashboard}
                    onChange={(e) => setUDashboard(e.target.value as DashboardProfile | '')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Följ rollens standard</option>
                    {DASHBOARD_PROFILES.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="user-start-view" className="block text-xs font-medium mb-1">Startsida efter inloggning</label>
                <select id="user-start-view" className="ds-input w-full" value={startViewForSave}
                  onChange={(e) => setUStartView(e.target.value as UserStartView | '')}>
                  <option value="">Första tillåtna sidan</option>
                  {startOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Användarnamn för inloggning
                  </label>
                  <input
                    type="text"
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder={deriveUsername({ name: uName, email: uEmail }) || 't.ex. anna'}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                {!editingUser && authMode !== 'demo' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Startlösenord (minst 8 tecken för aktivt konto)
                    </label>
                    <input
                      type="password"
                      value={uStartPassword}
                      required={uActive}
                      minLength={8}
                      onChange={(e) => setUStartPassword(e.target.value)}
                      placeholder="Kräver byte vid första inloggningen"
                      autoComplete="new-password"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uActive}
                  onChange={(e) => setUActive(e.target.checked)}
                />
                <span>Aktivt användarkonto</span>
              </label>

              {userFormErr && (
                <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {userFormErr}
                </p>
              )}

              {/* Individual module permission overrides */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Behörighet per modul ({Object.keys(uPermsOverride).length} anpassade)
                  </span>
                  {Object.keys(uPermsOverride).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setUPermsOverride({})}
                      className="inline-flex items-center gap-1 text-xs text-teal-700 hover:text-teal-900 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Återställ till rollens standard</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {PERMISSION_MODULES.map((mod) => {
                    const roleDefault = ROLE_BY_KEY[uRole]?.perms[mod.key] || 'none';
                    const current = uPermsOverride[mod.key] || roleDefault;
                    const overridden = Boolean(uPermsOverride[mod.key]);
                    return (
                      <div
                        key={mod.key}
                        className="px-4 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 flex items-center gap-1.5">
                            <span>{mod.label}</span>
                            {overridden && (
                              <span className="text-[10px] px-1.5 py-0.2 bg-amber-50 border border-amber-200 text-amber-800 rounded">
                                Anpassad
                              </span>
                            )}
                          </div>
                          {mod.hint && <p className="text-[11px] text-slate-500">{mod.hint}</p>}
                        </div>

                        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden shrink-0">
                          {PERMISSION_LEVELS.map((lvl) => (
                            <button
                              key={lvl.key}
                              type="button"
                              onClick={() => setModuleOverride(mod.key, lvl.key)}
                              className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                                current === lvl.key
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {lvl.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div>
                  {authMode === 'demo' && editingUser && editingUser.id !== activeUser.id && editingUser.active && (
                    <button
                      type="button"
                      onClick={() => {
                        onSwitchUser(editingUser.id);
                        setIsUserModalOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5 text-teal-700" />
                      <span>Logga in som {editingUser.initials}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center">
                  <button
                    type="submit"
                    disabled={isSavingUser}
                    className="ds-btn-primary cursor-pointer"
                  >
                    {isSavingUser ? 'Sparar...' : editingUser ? 'Spara' : 'Skapa'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* MODAL: SÄTT / ÅTERSTÄLL STARTLÖSENORD */}
      {passwordTargetUser && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setPasswordTargetUser(null)}
        >
          <form
            onSubmit={handleSaveTargetPassword}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Sätt lösenord – {passwordTargetUser.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Användarnamn:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {passwordTargetUser.username || deriveUsername(passwordTargetUser)}
                  </span>
                </p>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Stäng lösenordsdialog"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Startlösenord (minst 8 tecken)
              </label>
              <input
                type="password"
                value={targetPw}
                onChange={(e) => setTargetPw(e.target.value)}
                minLength={8}
                required
                autoFocus
                autoComplete="new-password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={targetMustChange}
                onChange={(e) => setTargetMustChange(e.target.checked)}
              />
              <span>Kräv byte av lösenord vid nästa inloggning</span>
            </label>

            {pwModalErr && <p className="text-xs font-medium text-rose-700">{pwModalErr}</p>}

            <div className="flex items-center justify-end pt-2 border-t border-slate-200">
              <button
                type="submit"
                disabled={savingPw}
                className="ds-btn-primary cursor-pointer"
              >
                {savingPw ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}
    </div>
  );
};
