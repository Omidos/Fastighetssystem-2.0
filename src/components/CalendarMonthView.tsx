import { IconActionButton } from './IconActionButton';
import type { ProjectSelection } from './ProjectPicker.tsx';
import React, { useState, useMemo } from 'react';
import { Project, Property, ProjectMeeting, ProjectMilestone } from '../types/index.ts';
import { formatDate } from '../utils/formatters.ts';
import { 
  ChevronLeft, 
  ChevronRight, 
  Calendar as CalendarIcon, 
  Clock, 
  Flag, 
  Users, 
  X,
  ArrowRight,
  Layers,
} from 'lucide-react';

interface CalendarMonthViewProps {
  selection: ProjectSelection;
  projects: Project[];
  properties: Property[];
  meetings: ProjectMeeting[];
  onSelectProject: (projectId: string) => void;
}

// Distinct visual colors for projects in the calendar
const PROJECT_COLORS = [
  { bg: 'bg-teal-600', lightBg: 'bg-teal-50', text: 'text-teal-900', border: 'border-teal-300', bar: 'bg-teal-600' },
  { bg: 'bg-indigo-600', lightBg: 'bg-indigo-50', text: 'text-indigo-900', border: 'border-indigo-300', bar: 'bg-indigo-600' },
  { bg: 'bg-amber-600', lightBg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-300', bar: 'bg-amber-600' },
  { bg: 'bg-emerald-600', lightBg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-300', bar: 'bg-emerald-600' },
  { bg: 'bg-rose-600', lightBg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-300', bar: 'bg-rose-600' },
  { bg: 'bg-sky-600', lightBg: 'bg-sky-50', text: 'text-sky-900', border: 'border-sky-300', bar: 'bg-sky-600' },
];

export const CalendarMonthView: React.FC<CalendarMonthViewProps> = ({
  selection,
  projects,
  properties,
  meetings,
  onSelectProject,
}) => {
  // Current calendar view date: Start at September 2026
  const [currentYear, setCurrentYear] = useState<number>(2026);
  const [currentMonth, setCurrentMonth] = useState<number>(8); // 8 = September (0-indexed)
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>('2026-09-24');
  const { ids: enabledProjectIds, setIds: setEnabledProjectIds } = selection;
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState<string>('all');

  const propertyMap = useMemo(() => {
    return new Map(properties.map(p => [p.id, p]));
  }, [properties]);

  // Color mapping per project
  const projectColorMap = useMemo(() => {
    const map = new Map<string, typeof PROJECT_COLORS[0]>();
    projects.forEach((p, idx) => {
      map.set(p.id, PROJECT_COLORS[idx % PROJECT_COLORS.length]);
    });
    return map;
  }, [projects]);

  // Filtered projects
  const activeProjects = useMemo(() => {
    return projects.filter(p => {
      if (!enabledProjectIds.includes(p.id)) return false;
      if (selectedPropertyFilter !== 'all' && p.propertyId !== selectedPropertyFilter) return false;
      return true;
    });
  }, [projects, enabledProjectIds, selectedPropertyFilter]);

  // Navigation handlers
  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const handleGoToToday = () => {
    setCurrentYear(2026);
    setCurrentMonth(8); // September
    setSelectedDayDate('2026-09-24');
  };

  // Month name in Swedish
  const monthTitle = useMemo(() => {
    const d = new Date(currentYear, currentMonth, 1);
    const mName = d.toLocaleDateString('sv-SE', { month: 'long' });
    return `${mName.charAt(0).toUpperCase() + mName.slice(1)} ${currentYear}`;
  }, [currentYear, currentMonth]);

  // Generate 7-column calendar matrix for the month
  const calendarDays = useMemo(() => {
    const formatLocalYMD = (date: Date) => {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const dayStr = String(date.getDate()).padStart(2, '0');
      return `${y}-${m}-${dayStr}`;
    };

    const firstDayOfMonth = new Date(currentYear, currentMonth, 1);
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    
    // Monday as first day of week: Sunday (0) becomes 6, Monday (1) becomes 0
    let startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7;

    const days: {
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      dateObj: Date;
    }[] = [];

    // Previous month padding days
    const prevMonthDays = new Date(currentYear, currentMonth, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevDate = new Date(currentYear, currentMonth - 1, d);
      const str = formatLocalYMD(prevDate);
      days.push({
        dateStr: str,
        dayNumber: d,
        isCurrentMonth: false,
        isToday: str === '2026-09-24',
        dateObj: prevDate
      });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const curDate = new Date(currentYear, currentMonth, d);
      const str = formatLocalYMD(curDate);

      days.push({
        dateStr: str,
        dayNumber: d,
        isCurrentMonth: true,
        isToday: str === '2026-09-24',
        dateObj: curDate
      });
    }

    // Next month padding days to complete full grid (multiple of 7, 35 or 42 cells)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextDate = new Date(currentYear, currentMonth + 1, i);
      const str = formatLocalYMD(nextDate);
      days.push({
        dateStr: str,
        dayNumber: i,
        isCurrentMonth: false,
        isToday: str === '2026-09-24',
        dateObj: nextDate
      });
    }

    return days;
  }, [currentYear, currentMonth]);

  // Lookup helpers for a specific date
  const getEventsForDate = (dateStr: string) => {
    const curTime = new Date(dateStr).getTime();

    // 1. Projects active on this date
    const dayProjects = activeProjects
      .filter(p => {
        const s = new Date(p.startDate).getTime();
        const e = new Date(p.endDate).getTime();
        return curTime >= s && curTime <= e;
      })
      .map(p => {
        const start = new Date(p.startDate).getTime();
        const end = new Date(p.endDate).getTime();
        const totalDays = Math.max(1, Math.round((end - start) / 86400000));
        const dayNumberInProject = Math.max(1, Math.round((curTime - start) / 86400000) + 1);
        const color = projectColorMap.get(p.id) || PROJECT_COLORS[0];
        const isStart = p.startDate === dateStr;
        const isEnd = p.endDate === dateStr;

        return {
          project: p,
          totalDays,
          dayNumberInProject,
          color,
          isStart,
          isEnd
        };
      });

    // 2. Milestones on this date
    const dayMilestones: { milestone: ProjectMilestone; project: Project }[] = [];
    activeProjects.forEach(p => {
      p.milestones.forEach(m => {
        if (m.targetDate === dateStr) {
          dayMilestones.push({ milestone: m, project: p });
        }
      });
    });

    // 3. Meetings on this date
    const dayMeetings = meetings.filter(m => {
      if (m.meetingDate !== dateStr) return false;
      return activeProjects.some(p => p.id === m.projectId);
    });

    return { dayProjects, dayMilestones, dayMeetings };
  };

  // Details for selected day drawer
  const selectedDayData = useMemo(() => {
    if (!selectedDayDate) return null;
    return {
      dateStr: selectedDayDate,
      ...getEventsForDate(selectedDayDate)
    };
  }, [selectedDayDate, activeProjects, meetings]);

  const weekDayHeaders = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'];

  return (
    <div className="space-y-4">
      {/* Top Calendar Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Navigation & Current Month */}
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
            <IconActionButton
              onClick={handlePrevMonth}
              className="p-1.5 rounded-lg hover:bg-white text-slate-700 hover:shadow-xs transition-all cursor-pointer"
              title="Föregående månad"
            >
              <ChevronLeft className="w-4 h-4" />
            </IconActionButton>
            <button
              onClick={handleGoToToday}
              className="px-3 py-1 text-xs font-bold text-slate-800 hover:bg-white rounded-lg transition-all cursor-pointer"
            >
              Idag
            </button>
            <IconActionButton
              onClick={handleNextMonth}
              className="p-1.5 rounded-lg hover:bg-white text-slate-700 hover:shadow-xs transition-all cursor-pointer"
              title="Nästa månad"
            >
              <ChevronRight className="w-4 h-4" />
            </IconActionButton>
          </div>

          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>{monthTitle}</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200">
              {activeProjects.length} aktiva projekt
            </span>
          </h2>
        </div>

        {/* Filters and View Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Property Filter */}
          <select
            value={selectedPropertyFilter}
            onChange={(e) => setSelectedPropertyFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
          >
            <option value="all">Alla fastigheter</option>
            {properties.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          {/* Quick toggle all/none projects */}
          <div className="flex items-center gap-1.5 text-xs">
            <button
              onClick={() => setEnabledProjectIds(projects.map(p => p.id))}
              className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
            >
              Visa alla
            </button>
            <span className="text-slate-300">•</span>
            <button
              onClick={() => setEnabledProjectIds([])}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Rensa val
            </button>
          </div>
        </div>
      </div>

      {/* Project Color & Legend Bar (Side-by-side toggles) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-600 text-[11px] mr-1 flex items-center gap-1">
          <Layers className="w-3.5 h-3.5 text-teal-600" />
          <span>Välj projekt att visa i kalendern</span>
        </span>

        {projects.map(p => {
          const isEnabled = enabledProjectIds.includes(p.id);
          const colors = projectColorMap.get(p.id) || PROJECT_COLORS[0];
          return (
            <button
              key={p.id}
              aria-pressed={isEnabled}
              onClick={() => {
                setEnabledProjectIds(prev => 
                  prev.includes(p.id) ? prev.filter(id => id !== p.id) : [...prev, p.id]
                );
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                isEnabled
                  ? `${colors.lightBg} ${colors.text} ${colors.border} shadow-xs`
                  : 'bg-slate-50 text-slate-400 border-slate-200 opacity-60'
              }`}
            >
              <span className={`w-2.5 h-2.5 rounded-full ${colors.bg}`} />
              <span className="font-mono">{p.projectNumber}</span>
              <span className="truncate max-w-[140px]">{p.name}</span>
              <span className="text-[10px] opacity-75">({p.progressPercent}%)</span>
            </button>
          );
        })}
      </div>

      {/* Main Real Calendar Grid (7 columns Monday - Sunday) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Day-of-week header row */}
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80 text-center text-xs font-bold text-slate-600 uppercase tracking-wider py-2.5">
          {weekDayHeaders.map((dayName, idx) => (
            <div key={dayName} className={`${idx >= 5 ? 'text-slate-400' : ''}`}>
              <span className="hidden sm:inline">{dayName}</span>
              <span className="sm:hidden">{dayName.slice(0, 3)}</span>
            </div>
          ))}
        </div>

        {/* 7-column day cells grid */}
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 min-h-[640px]">
          {calendarDays.map((day, idx) => {
            const { dayProjects, dayMilestones, dayMeetings } = getEventsForDate(day.dateStr);
            const isSelected = selectedDayDate === day.dateStr;

            return (
              <div
                key={day.dateStr}
                onClick={() => setSelectedDayDate(day.dateStr)}
                className={`min-h-[115px] sm:min-h-[135px] p-1.5 flex flex-col justify-between transition-colors cursor-pointer relative group ${
                  !day.isCurrentMonth ? 'bg-slate-50/40 text-slate-300' : 'bg-white text-slate-900 hover:bg-teal-50/20'
                } ${isSelected ? 'ring-2 ring-teal-500 bg-teal-50/30' : ''}`}
              >
                {/* Day Header: Date Number & Badges */}
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1">
                    <span className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                      day.isToday
                        ? 'bg-rose-500 text-white font-extrabold shadow-sm animate-pulse'
                        : day.isCurrentMonth
                        ? 'text-slate-800'
                        : 'text-slate-400'
                    }`}>
                      {day.dayNumber}
                    </span>

                    {day.isToday && (
                      <span className="hidden sm:inline text-[9px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1 py-0.2 rounded uppercase tracking-wider">
                        Idag
                      </span>
                    )}
                  </div>

                  {/* Summary icons count */}
                  <div className="flex items-center gap-0.5 text-[10px]">
                    {dayMilestones.length > 0 && (
                      <span className="text-amber-600 font-bold" title={`${dayMilestones.length} milstolpe(r)`}>
                        <Flag className="w-3 h-3" />
                      </span>
                    )}
                    {dayMeetings.length > 0 && (
                      <span className="text-sky-600 font-bold" title={`${dayMeetings.length} möte(n)`}>
                        <Clock className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Day Project Ribbons (Side by side on the day) */}
                <div className="flex-1 space-y-1 overflow-hidden">
                  {dayProjects.slice(0, 3).map(({ project, totalDays, dayNumberInProject, color, isStart, isEnd }) => {
                    return (
                      <div
                        key={project.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDayDate(day.dateStr);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border truncate transition-all flex items-center justify-between gap-1 shadow-2xs ${color.lightBg} ${color.text} ${color.border} hover:brightness-95`}
                        title={`${project.name}\nDag ${dayNumberInProject} av ${totalDays} (${project.progressPercent}% framdrift)`}
                      >
                        <div className="flex items-center gap-1 truncate">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${color.bg}`} />
                          <span className="truncate font-semibold">{project.name}</span>
                        </div>
                        <span className="font-mono text-[9px] font-bold shrink-0 opacity-80">
                          d.{dayNumberInProject}
                        </span>
                      </div>
                    );
                  })}

                  {dayProjects.length > 3 && (
                    <div className="text-[10px] text-slate-500 font-semibold px-1">
                      +{dayProjects.length - 3} fler projekt
                    </div>
                  )}

                  {/* Meetings indicators */}
                  {dayMeetings.slice(0, 2).map(m => (
                    <div
                      key={m.id}
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-50 text-sky-800 border border-sky-200 truncate flex items-center gap-1"
                      title={`${m.title} (${m.startTime}-${m.endTime})`}
                    >
                      <Clock className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                      <span className="truncate">{m.title}</span>
                    </div>
                  ))}

                  {/* Milestones indicators */}
                  {dayMilestones.slice(0, 1).map(({ milestone }) => (
                    <div
                      key={milestone.id}
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-300 truncate flex items-center gap-1"
                      title={`Milstolpe: ${milestone.title}`}
                    >
                      <Flag className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                      <span className="truncate">{milestone.title}</span>
                    </div>
                  ))}
                </div>

                {/* Day status footer on hover */}
                <div className="opacity-0 group-hover:opacity-100 transition-opacity text-[9px] text-slate-400 text-right pt-0.5">
                  {dayProjects.length} aktiva
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Day Inspector Panel */}
      {selectedDayData && (
        <div className="bg-white rounded-2xl border-2 border-teal-200 p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-teal-600 text-white flex flex-col items-center justify-center font-bold shadow-xs">
                <span className="text-[10px] uppercase tracking-wider opacity-80">
                  {new Date(selectedDayData.dateStr).toLocaleDateString('sv-SE', { weekday: 'short' })}
                </span>
                <span className="text-base leading-none">
                  {new Date(selectedDayData.dateStr).getDate()}
                </span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {new Date(selectedDayData.dateStr).toLocaleDateString('sv-SE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                  </h3>
                  {selectedDayData.dateStr === '2026-09-24' && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                      Idag
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {selectedDayData.dayProjects.length} pågående projekt • {selectedDayData.dayMeetings.length} möten • {selectedDayData.dayMilestones.length} milstolpar denna dag
                </p>
              </div>
            </div>

            <button
              onClick={() => setSelectedDayDate(null)}
              className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer self-start sm:self-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Side-by-side active projects list for this specific date */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-teal-600" />
              <span>Projektens status denna kalenderdag (Sida vid sida):</span>
            </h4>

            {selectedDayData.dayProjects.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Inga aktiva bygg- eller lokalanpassningsprojekt registrerade denna dag.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {selectedDayData.dayProjects.map(({ project, totalDays, dayNumberInProject, color }) => {
                  const property = propertyMap.get(project.propertyId);

                  return (
                    <div
                      key={project.id}
                      onClick={() => onSelectProject(project.id)}
                      className="p-3.5 rounded-xl border border-slate-200 hover:border-teal-400 hover:shadow-xs transition-all bg-slate-50/50 cursor-pointer space-y-2 group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-white text-slate-700 border border-slate-200">
                          {project.projectNumber}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${color.lightBg} ${color.text}`}>
                          {project.status}
                        </span>
                      </div>

                      <h5 className="text-xs font-bold text-slate-900 group-hover:text-teal-700 transition-colors line-clamp-1">
                        {project.name}
                      </h5>

                      <p className="text-[11px] text-slate-500 truncate">{property?.name}</p>

                      {/* Day progress indicator */}
                      <div className="space-y-1 pt-1 border-t border-slate-200/60">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-500">Dagsframdrift:</span>
                          <strong className="text-slate-800">Dag {dayNumberInProject} av {totalDays}</strong>
                        </div>
                        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full ${color.bg}`}
                            style={{ width: `${project.progressPercent}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Framdrift: {project.progressPercent}%</span>
                          <span>Kvar: {Math.max(0, totalDays - dayNumberInProject)} dagar</span>
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <span className="text-[11px] font-bold text-teal-700 flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                          <span>Öppna projekt</span>
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Meetings and milestones on this day */}
          {(selectedDayData.dayMeetings.length > 0 || selectedDayData.dayMilestones.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
              {/* Meetings */}
              {selectedDayData.dayMeetings.length > 0 && (
                <div className="p-3 bg-sky-50/60 rounded-xl border border-sky-100 space-y-1.5">
                  <span className="text-xs font-bold text-sky-900 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-sky-600" />
                    <span>Inbokade möten denna dag ({selectedDayData.dayMeetings.length}):</span>
                  </span>
                  {selectedDayData.dayMeetings.map(m => (
                    <div key={m.id} className="text-xs text-sky-950 font-medium">
                      • <strong>{m.startTime}–{m.endTime}</strong>: {m.title} ({m.location})
                    </div>
                  ))}
                </div>
              )}

              {/* Milestones */}
              {selectedDayData.dayMilestones.length > 0 && (
                <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-100 space-y-1.5">
                  <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
                    <Flag className="w-3.5 h-3.5 text-amber-600" />
                    <span>Projektmilstolpar ({selectedDayData.dayMilestones.length}):</span>
                  </span>
                  {selectedDayData.dayMilestones.map(({ milestone, project }) => (
                    <div key={milestone.id} className="text-xs text-amber-950 font-medium">
                      • <strong>{milestone.title}</strong> ({project.projectNumber})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
