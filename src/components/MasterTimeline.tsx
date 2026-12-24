import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState, useMemo } from 'react';
import { Project, Property, ProjectMeeting, ProjectMilestone } from '../types/index.ts';
import { formatDate, formatSEK, getStatusBadgeClasses } from '../utils/formatters.ts';
import { ProjectPicker, type ProjectSelection } from './ProjectPicker.tsx';
import { CalendarMonthView } from './CalendarMonthView.tsx';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import { 
  CalendarClock, 
  Building2, 
  Flag, 
  CheckCircle2, 
  Users, 
  ChevronRight, 
  Calendar as CalendarIcon, 
  Clock, 
  Layers, 
  ArrowRight, 
  TrendingUp, 
  AlertTriangle, 
  Columns, 
  Maximize2, 
  Filter, 
  SlidersHorizontal, 
  BarChart3, 
  CalendarCheck2 
} from 'lucide-react';

interface MasterTimelineProps {
  selection: ProjectSelection;
  projects: Project[];
  properties: Property[];
  meetings: ProjectMeeting[];
  onSelectProject: (projectId: string) => void;
}

export const MasterTimeline: React.FC<MasterTimelineProps> = ({
  selection,
  projects,
  properties,
  meetings,
  onSelectProject,
}) => {
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const savedTimelineMode = profile?.viewModes?.['master-timeline'];
  const resolvedTimelineMode: 'calendar' | 'gantt' | 'sideBySide' | 'milestonesList' =
    savedTimelineMode === 'calendar' ||
    savedTimelineMode === 'gantt' ||
    savedTimelineMode === 'sideBySide' ||
    savedTimelineMode === 'milestonesList'
      ? savedTimelineMode
      : 'calendar';
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [viewMode, setViewModeState] = useState<'calendar' | 'gantt' | 'sideBySide' | 'milestonesList'>(
    resolvedTimelineMode
  );

  useEffect(() => {
    setViewModeState(resolvedTimelineMode);
  }, [userId, resolvedTimelineMode]);

  const setViewMode = (next: 'calendar' | 'gantt' | 'sideBySide' | 'milestonesList') => {
    setViewModeState(next);
    updateProfilePrefs({ viewModes: { 'master-timeline': next } });
  };
  const [timeZoom, setTimeZoom] = useState<'days' | 'weeks' | 'months'>('weeks');
  const [sortField, setSortField] = useState<'daysRemaining' | 'progress' | 'startDate'>('startDate');
  const [selectedForComparison, setSelectedForComparison] = useState<string[]>([]);

  const propertyMap = useMemo(() => {
    return new Map(properties.map(p => [p.id, p]));
  }, [properties]);

  // Current system date for calculations
  const today = useMemo(() => new Date('2026-09-24T00:00:00'), []);

  const scopedProjects = useMemo(() => viewMode === 'sideBySide' || viewMode === 'calendar'
    ? projects : projects.filter(p => selection.ids.includes(p.id)), [projects, selection.ids, viewMode]);

  // Calculate detailed day metrics for each project
  const projectMetrics = useMemo(() => {
    return scopedProjects.map(p => {
      const start = new Date(p.startDate);
      const end = new Date(p.endDate);
      const now = today.getTime();

      // Total duration in days
      const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

      // Elapsed days relative to today
      let elapsedDays = 0;
      let daysRemaining = totalDays;

      if (now <= start.getTime()) {
        elapsedDays = 0;
        daysRemaining = totalDays;
      } else if (now >= end.getTime()) {
        elapsedDays = totalDays;
        daysRemaining = 0;
      } else {
        elapsedDays = Math.round((now - start.getTime()) / (1000 * 60 * 60 * 24));
        daysRemaining = Math.max(0, Math.round((end.getTime() - now) / (1000 * 60 * 60 * 24)));
      }

      // Expected progress based on time elapsed
      const timeElapsedPercent = Math.min(100, Math.round((elapsedDays / totalDays) * 100));

      // Actual progress in days (how far the project has physically come)
      const progressInDays = Math.round((p.progressPercent / 100) * totalDays);

      // Schedule health: difference between physical progress and time elapsed
      const progressGap = p.progressPercent - timeElapsedPercent;
      let health: 'ahead' | 'onTrack' | 'delayed' = 'onTrack';
      if (progressGap >= 5) {
        health = 'ahead';
      } else if (progressGap < -10) {
        health = 'delayed';
      }

      // Average daily burn rate
      const costPerDay = elapsedDays > 0 ? Math.round(p.spentTotalSek / elapsedDays) : 0;

      return {
        project: p,
        property: propertyMap.get(p.propertyId),
        totalDays,
        elapsedDays,
        daysRemaining,
        timeElapsedPercent,
        progressInDays,
        progressGap,
        health,
        costPerDay,
        startDateObj: start,
        endDateObj: end,
      };
    });
  }, [scopedProjects, today, propertyMap]);

  // Filtered and sorted project metrics
  const filteredMetrics = useMemo(() => {
    return projectMetrics
      .filter(m => {
        if (selectedPropertyId !== 'all' && m.project.propertyId !== selectedPropertyId) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortField === 'daysRemaining') return a.daysRemaining - b.daysRemaining;
        if (sortField === 'progress') return b.project.progressPercent - a.project.progressPercent;
        return a.startDateObj.getTime() - b.startDateObj.getTime();
      });
  }, [projectMetrics, selectedPropertyId, sortField]);

  // Overall timeline bounds (earliest start to latest end)
  const timelineBounds = useMemo(() => {
    if (scopedProjects.length === 0) return { start: new Date('2026-01-01'), end: new Date('2027-01-01'), totalDays: 365 };

    const startTimes = scopedProjects.map(p => new Date(p.startDate).getTime());
    const endTimes = scopedProjects.map(p => new Date(p.endDate).getTime());
    
    // Pad by 15 days before and after for visual buffer
    const minTime = Math.min(...startTimes) - (15 * 86400000);
    const maxTime = Math.max(...endTimes) + (15 * 86400000);
    
    const minDate = new Date(minTime);
    const maxDate = new Date(maxTime);
    const totalDays = Math.max(1, Math.round((maxTime - minTime) / 86400000));

    return { start: minDate, end: maxDate, totalDays };
  }, [scopedProjects]);

  // Helper to calculate percentage position on the global timeline
  const getTimelinePosition = (dateStr: string) => {
    const d = new Date(dateStr).getTime();
    const min = timelineBounds.start.getTime();
    const max = timelineBounds.end.getTime();
    const pct = ((d - min) / (max - min)) * 100;
    return Math.max(0, Math.min(100, pct));
  };

  const todayPosition = useMemo(() => {
    return getTimelinePosition(today.toISOString().split('T')[0]);
  }, [today, timelineBounds]);

  // Toggle selection for side-by-side comparison
  const toggleCompare = (projectId: string) => {
    setSelectedForComparison(prev => {
      if (prev.includes(projectId)) return prev.filter(id => id !== projectId);
      if (prev.length >= 3) return [...prev.slice(1), projectId]; // Keep max 3 for clean side-by-side
      return [...prev, projectId];
    });
  };

  const comparisonMetrics = filteredMetrics.filter(m => selectedForComparison.includes(m.project.id));

  return (
    <div className="space-y-6">
      {/* Header with Title and Mode Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Kalender
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {formatDate(today.toISOString().split('T')[0])}
          </p>
        </div>

        {/* View Mode Toggle */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 p-1 bg-slate-50 flex-wrap">
            <button
              onClick={() => setViewMode('calendar')}
              title="Visa projekt och möten i månadskalender"
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5 text-teal-600" />
              <span>Kalender</span>
            </button>

            <button
              onClick={() => setViewMode('gantt')}
              title="Visa projektens tidslinje och framdrift i dagar"
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                viewMode === 'gantt'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-teal-600" />
              <span>Gantt</span>
            </button>

            <button
              onClick={() => setViewMode('sideBySide')}
              title="Jämför upp till 3 projekt sida vid sida"
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                viewMode === 'sideBySide'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns className="w-3.5 h-3.5 text-teal-600" />
              <span>Jämför</span>
            </button>

            <button
              onClick={() => setViewMode('milestonesList')}
              title="Visa alla projektmilstolpar i kronologisk lista"
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                viewMode === 'milestonesList'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 text-teal-600" />
              <span>Milstolpar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter and Control Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Property Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
            <Building2 className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="bg-transparent font-medium text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">Alla fastigheter ({properties.length})</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>

          {/* Sort field */}
          <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-500">Sortera:</span>
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as any)}
              className="bg-transparent font-medium text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="startDate">Startdatum</option>
              <option value="daysRemaining">Kvarvarande dagar (akutast)</option>
              <option value="progress">Framdrift (%)</option>
            </select>
          </div>

          {/* Time Zoom in Gantt view */}
          {viewMode === 'gantt' && (
            <div className="flex items-center gap-1 bg-slate-50 p-0.5 rounded-lg border border-slate-200">
              <span className="text-slate-400 px-1 text-[11px]">Skala:</span>
              <button
                onClick={() => setTimeZoom('days')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium ${timeZoom === 'days' ? 'bg-white text-teal-800 font-bold shadow-xs' : 'text-slate-600'}`}
              >
                Dagar
              </button>
              <button
                onClick={() => setTimeZoom('weeks')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium ${timeZoom === 'weeks' ? 'bg-white text-teal-800 font-bold shadow-xs' : 'text-slate-600'}`}
              >
                Veckor
              </button>
              <button
                onClick={() => setTimeZoom('months')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium ${timeZoom === 'months' ? 'bg-white text-teal-800 font-bold shadow-xs' : 'text-slate-600'}`}
              >
                Månader
              </button>
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-3 rounded bg-teal-600" />
            <span>Fysisk framdrift (hur långt det kommit)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div
              className="w-3 h-3 rounded border"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
            />
            <span>Total tid i dagar</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 bg-rose-500 rotate-45" />
            <span>Idag</span>
          </div>
        </div>
      </div>

      {(viewMode === 'gantt' || viewMode === 'milestonesList') && (
        <ProjectPicker projects={projects} selection={selection} />
      )}
      {/* VIEW 0: REAL 7-COLUMN MONTH CALENDAR */}
      {viewMode === 'calendar' && (
        <CalendarMonthView
          selection={selection}
          projects={projects.filter(p => selectedPropertyId === 'all' || p.propertyId === selectedPropertyId)}
          properties={properties}
          meetings={meetings}
          onSelectProject={onSelectProject}
        />
      )}

      {/* VIEW 1: SYNCHRONIZED GANTT TIMELINE IN DAYS */}
      {viewMode === 'gantt' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Header row with shared calendar time axis */}
          <div className="p-4 border-b border-slate-200 bg-slate-50/70">
            <div className="flex items-center justify-between text-xs text-slate-600 font-semibold mb-2">
              <span className="w-64 shrink-0">Projekt & Fastighet</span>
              <span className="flex-1 text-center font-mono">
                Tidsaxel ({formatDate(timelineBounds.start.toISOString())} till {formatDate(timelineBounds.end.toISOString())})
              </span>
              <span className="w-48 shrink-0 text-right">Dagar & Framdrift</span>
            </div>

            {/* Scale track with date indicators */}
            <div className="relative h-6 bg-white rounded-lg border border-slate-200 overflow-hidden text-[10px] text-slate-400 font-mono flex items-center justify-between px-3">
              <span>{timelineBounds.start.toLocaleDateString('sv-SE', { month: 'short', year: 'numeric' })}</span>
              <span>Q2 2026</span>
              <span>Q3 2026</span>
              <span>Q4 2026</span>
              <span>{timelineBounds.end.toLocaleDateString('sv-SE', { month: 'short', year: 'numeric' })}</span>

              {/* Today pointer */}
              <div 
                className="absolute top-0 bottom-0 w-0.5 bg-rose-500 z-10"
                style={{ left: `${todayPosition}%` }}
                title="Idag (2026-09-24)"
              >
                <span className="absolute -top-1 -translate-x-1/2 bg-rose-500 text-white text-[9px] px-1 py-0.2 rounded font-sans font-bold">
                  Idag
                </span>
              </div>
            </div>
          </div>

          {/* Project rows stacked side by side on the common day axis */}
          <div className="divide-y divide-slate-100">
            {filteredMetrics.map(item => {
              const startPos = getTimelinePosition(item.project.startDate);
              const endPos = getTimelinePosition(item.project.endDate);
              const barWidth = Math.max(4, endPos - startPos);

              // How much of the project's bar is completed physically
              const progressWidthPercent = item.project.progressPercent;

              return (
                <div 
                  key={item.project.id}
                  className="p-4 hover:bg-slate-50/80 transition-colors flex flex-col md:flex-row md:items-center gap-4 group"
                >
                  {/* Left Column: Project Info */}
                  <div 
                    onClick={() => onSelectProject(item.project.id)}
                    className="w-full md:w-64 shrink-0 cursor-pointer space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                        {item.project.projectNumber}
                      </span>
                      <span className="text-[10px] text-slate-500 truncate">{item.project.projectType}</span>
                    </div>

                    <h4 className="text-xs font-bold text-slate-900 group-hover:text-teal-700 transition-colors truncate" title={item.project.name}>
                      {item.project.name}
                    </h4>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{item.property?.name}</span>
                    </div>
                  </div>

                  {/* Middle Column: Visual Gantt Bar in Days */}
                  <div className="flex-1 relative h-12 bg-slate-50/60 rounded-xl border border-slate-100 p-1 flex items-center">
                    {/* Vertical Today Line through the bar */}
                    <div 
                      className="absolute top-0 bottom-0 w-0.5 bg-rose-400/80 z-20 pointer-events-none"
                      style={{ left: `${todayPosition}%` }}
                    />

                    {/* The project's full schedule container */}
                    <div
                      onClick={() => onSelectProject(item.project.id)}
                      className="absolute h-8 rounded-lg border shadow-xs overflow-hidden cursor-pointer group-hover:border-teal-400 transition-all flex items-center"
                      style={{
                        left: `${startPos}%`,
                        width: `${barWidth}%`,
                        minWidth: '40px',
                        backgroundColor: 'var(--ds-surface-3)',
                        borderColor: 'var(--ds-border)',
                      }}
                      title={`${item.project.name}\nTotalt: ${item.totalDays} dagar\nFramdrift: ${item.project.progressPercent}% (${item.progressInDays} dagar utfört)\nKvar: ${item.daysRemaining} dagar`}
                    >
                      {/* PHYSICAL PROGRESS FILL ("HUR LÅNGT DE HAR KOMMIT") */}
                      <div
                        className="h-full bg-gradient-to-r from-teal-700 to-teal-500 flex items-center justify-end px-1.5 transition-all duration-500"
                        style={{ width: `${progressWidthPercent}%` }}
                      >
                        {progressWidthPercent >= 20 && (
                          <span className="text-[10px] font-bold text-white tracking-tight drop-shadow-xs">
                            {item.project.progressPercent}%
                          </span>
                        )}
                      </div>

                      {/* Remaining unfilled duration */}
                      {progressWidthPercent < 20 && (
                        <span className="text-[10px] font-bold pl-1.5" style={{ color: 'var(--ds-ink)' }}>
                          {item.project.progressPercent}%
                        </span>
                      )}

                      {/* Milestones markers on the bar */}
                      {item.project.milestones.map(ms => {
                        const msPos = ((new Date(ms.targetDate).getTime() - item.startDateObj.getTime()) / (item.endDateObj.getTime() - item.startDateObj.getTime())) * 100;
                        if (msPos < 0 || msPos > 100) return null;

                        return (
                          <div
                            key={ms.id}
                            className={`absolute top-0 bottom-0 w-1.5 z-10 ${ms.completed ? 'bg-emerald-300' : 'bg-amber-400'}`}
                            style={{ left: `${msPos}%` }}
                            title={`Milstolpe: ${ms.title} (${formatDate(ms.targetDate)})`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Column: Day Statistics & Comparison Numbers */}
                  <div className="w-full md:w-56 shrink-0 flex items-center justify-between text-xs bg-slate-50/70 p-2.5 rounded-lg border border-slate-100">
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase font-semibold">Framdrift i dagar</p>
                      <p className="font-bold text-slate-800">
                        <span className="text-teal-700 text-sm">{item.progressInDays}</span>
                        <span className="text-slate-400 text-[11px]"> / {item.totalDays} d</span>
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] text-slate-400 uppercase font-semibold">Kvar till slut</p>
                      <p className="font-bold text-slate-800">
                        <span className="text-sm">{item.daysRemaining}</span>
                        <span className="text-slate-400 text-[11px]"> dagar</span>
                      </p>
                    </div>

                    <IconActionButton action="open"
                      onClick={() => onSelectProject(item.project.id)}
                      className="p-1.5 rounded-md text-teal-700 hover:bg-teal-50 cursor-pointer"
                      title="Öppna projekt"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </IconActionButton>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 2: SIDE BY SIDE COMPARISON CARDS */}
      {viewMode === 'sideBySide' && (
        <div className="space-y-4">
          <div className="bg-teal-50/60 p-3.5 rounded-xl border border-teal-200 text-xs text-teal-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="font-bold">Sida vid sida jämförelse:</span> Välj vilka projekt du vill analysera parallellt i dagsetapper.
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {filteredMetrics.map(m => {
                const isSelected = selectedForComparison.includes(m.project.id);
                return (
                  <button
                    key={m.project.id}
                    aria-pressed={isSelected}
                    title={m.project.name}
                    onClick={() => toggleCompare(m.project.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-teal-700 text-white border-teal-800 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {m.project.projectNumber}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Comparison Columns */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {comparisonMetrics.map(item => {
              const statusStyle = getStatusBadgeClasses(item.project.status);

              return (
                <div 
                  key={item.project.id}
                  className="bg-white rounded-2xl border-2 border-slate-200 hover:border-teal-400 p-5 shadow-xs flex flex-col justify-between space-y-4 transition-all"
                >
                  {/* Card Header */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {item.project.projectNumber}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                        {item.project.status}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 line-clamp-1 mb-1">
                      {item.project.name}
                    </h3>
                    <p className="text-xs text-slate-500">{item.property?.name}</p>
                  </div>

                  {/* Big Days Progression Gauge */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">Framdrift vs Tidsåtgång</span>
                      <span className="text-xs font-mono font-bold text-teal-800">
                        {item.project.progressPercent}% färdigt
                      </span>
                    </div>

                    {/* Dual bar: Physical progress vs Time elapsed */}
                    <div className="space-y-1.5">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 mb-0.5">
                          <span>Fysiskt utfört i dagar:</span>
                          <strong className="text-teal-700">{item.progressInDays} av {item.totalDays} dagar</strong>
                        </div>
                        <div
                          className="w-full rounded-full h-2.5 overflow-hidden"
                          style={{ backgroundColor: 'var(--ds-surface-3)' }}
                        >
                          <div
                            className="bg-teal-600 h-2.5 rounded-full transition-all duration-500"
                            style={{ width: `${item.project.progressPercent}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 mb-0.5">
                          <span>Förfluten tid i kalendern:</span>
                          <strong className="text-slate-700">{item.elapsedDays} av {item.totalDays} dagar ({item.timeElapsedPercent}%)</strong>
                        </div>
                        <div
                          className="w-full rounded-full h-1.5 overflow-hidden"
                          style={{ backgroundColor: 'var(--ds-surface-3)' }}
                        >
                          <div
                            className="bg-slate-400 h-1.5 rounded-full"
                            style={{ width: `${item.timeElapsedPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Status assessment badge */}
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                      <span className="text-slate-500">Tidsschema:</span>
                      {item.health === 'ahead' && (
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                          <TrendingUp className="w-3 h-3" /> Före tidsplan
                        </span>
                      )}
                      {item.health === 'onTrack' && (
                        <span className="text-[11px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> I fas med dagarna
                        </span>
                      )}
                      {item.health === 'delayed' && (
                        <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Släpar efter plan
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Metric Tiles Side by Side */}
                  <div className="grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                      <p className="text-[10px] text-slate-400 font-semibold uppercase">Kvarvarande Dagar</p>
                      <p className="text-base font-extrabold text-slate-900 mt-0.5">{item.daysRemaining} d</p>
                      <p className="text-[10px] text-slate-500">till slutbesiktning</p>
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                      <p className="text-[10px] text-slate-400 font-semibold uppercase">Total Varaktighet</p>
                      <p className="text-base font-extrabold text-slate-900 mt-0.5">{item.totalDays} d</p>
                      <p className="text-[10px] text-slate-500">från byggstart</p>
                    </div>
                  </div>

                  {/* Milestones count and dates */}
                  <div className="space-y-1 text-xs text-slate-600 pt-2 border-t border-slate-100">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Tidsperiod:</span>
                      <span className="font-medium text-slate-800">{formatDate(item.project.startDate)} – {formatDate(item.project.endDate)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Milstolpar klara:</span>
                      <span className="font-bold text-slate-800">
                        {item.project.milestones.filter(m => m.completed).length} av {item.project.milestones.length}
                      </span>
                    </div>
                  </div>

                  {/* Action Link */}
                  <IconActionButton action="open"
                    onClick={() => onSelectProject(item.project.id)}
                    className="w-full flex items-center justify-center gap-1.5 py-2 bg-teal-50 hover:bg-teal-600 text-teal-800 hover:text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    <span>Öppna projektets arbetsyta</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </IconActionButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 3: CHRONOLOGICAL MILESTONES & MEETINGS LIST */}
      {viewMode === 'milestonesList' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4 text-amber-500" />
            <span>Kommande Milstolpar & Möten (Dag för dag)</span>
          </h3>

          <div className="divide-y divide-slate-100">
            {filteredMetrics.flatMap(m => m.project.milestones.map(ms => ({ ms, project: m.project, property: m.property })))
              .sort((a, b) => new Date(a.ms.targetDate).getTime() - new Date(b.ms.targetDate).getTime())
              .map(({ ms, project, property }) => {
                const msDate = new Date(ms.targetDate);
                const diffDays = Math.round((msDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

                return (
                  <div 
                    key={ms.id} 
                    onClick={() => onSelectProject(project.id)}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-600">
                          {formatDate(ms.targetDate)}
                        </span>
                        {ms.isCriticalPath && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-red-50 text-red-800 border border-red-200">
                            Kritisk linje
                          </span>
                        )}
                        {ms.completed ? (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Klar
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            Planerad
                          </span>
                        )}
                      </div>

                      <h4 className="text-xs font-bold text-slate-900">{ms.title}</h4>
                      <p className="text-[11px] text-slate-500">
                        {project.projectNumber} - {project.name} • <span className="text-slate-700 font-medium">{property?.name}</span>
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs font-bold text-teal-700">
                        {diffDays > 0 ? `om ${diffDays} dagar` : diffDays === 0 ? 'Idag' : `${Math.abs(diffDays)} dagar sedan`}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
};
