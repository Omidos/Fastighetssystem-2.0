import { IconActionButton } from './IconActionButton';
import { EntityFilesPanel } from './EntityFilesPanel.tsx';
import { MeetingRecorder } from './MeetingRecorder.tsx';
import { OutlookBrandIcon } from '../utils/sideWindowShare.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  ProjectMeeting, 
  MeetingActionItem, 
  MeetingAttendee,
  ActionItemType 
} from '../types/index.ts';
import { formatDate } from '../utils/formatters.ts';
import { 
  Users, 
  Calendar, 
  Clock, 
  MapPin, 
  FileText, 
  CheckCircle2, 
  ArrowRight, 
  Plus, 
  ChevronDown, 
  ChevronUp,
  AlertCircle,
  ExternalLink,
  X
} from 'lucide-react';

interface MeetingProtocolManagerProps {
  activeUserName?: string;
  meetings: ProjectMeeting[];
  projectId: string;
  projectName: string;
  canEdit?: boolean;
  onCreateMeeting: (meeting: Partial<ProjectMeeting>) => Promise<void>;
  onConvertActionToTask: (meetingId: string, actionItemId: string, assignedTo?: string, dueDate?: string) => Promise<void>;
  onSyncOutlook: (meetingId: string) => Promise<{ eventId: string; webLink: string }>;
}

export const MeetingProtocolManager: React.FC<MeetingProtocolManagerProps> = ({
  meetings,
  activeUserName,
  projectId,
  projectName,
  canEdit = true,
  onCreateMeeting,
  onConvertActionToTask,
}) => {
  const [captureMeeting, setCaptureMeeting] = useState<ProjectMeeting | null>(null);
  const [expandedMeetingId, setExpandedMeetingId] = useState<string | null>(meetings[0]?.id || null);
  const [isCreatingMeeting, setIsCreatingMeeting] = useState<boolean>(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [protocolNotice, setProtocolNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // New Meeting form states
  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:30');
  const [location, setLocation] = useState('Platskontoret & Microsoft Teams');
  const [organizer, setOrganizer] = useState('Karin Lindqvist');
  const [agenda, setAgenda] = useState('1. Föregående protokoll\n2. Tidplan & kritiska leveranser\n3. Verksamhetspåverkan & bullertider\n4. Beslutspunkter');
  const [protocolSummary, setProtocolSummary] = useState('');
  const [actionItemsInput, setActionItemsInput] = useState<{ description: string; type: ActionItemType; assignedTo: string; dueDate: string }[]>([
    { description: 'Samordna borrfria timmar med verksamhetschef', type: 'Åtgärd', assignedTo: 'Johan Ek (Byggledare)', dueDate: '' }
  ]);

  const toggleExpand = (id: string) => {
    setExpandedMeetingId(prev => prev === id ? null : id);
  };

  useEffect(() => {
    if (!isCreatingMeeting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCreatingMeeting(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCreatingMeeting]);

  const handleCalendarFile = (meeting: ProjectMeeting) => {
    try {
      const stockholm = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
      const asUtc = (date: string, time: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Mötet behöver datum och tid.');
        const local = date + 'T' + time;
        const naive = Date.parse(local + ':00Z');
        for (const offset of [2, 1]) {
          const candidate = new Date(naive - offset * 3600000);
          if (!Number.isFinite(candidate.getTime())) break;
          const parts = Object.fromEntries(stockholm.formatToParts(candidate).map(({ type, value }) => [type, value]));
          if (parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute === local) return candidate;
        }
        throw new Error('Kontrollera mötets datum och tid.');
      };
      const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
      const esc = (s?: string) => (s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
      const start = asUtc(meeting.meetingDate, meeting.startTime);
      const end = asUtc(meeting.meetingDate, meeting.endTime);
      if (end <= start) throw new Error('Sluttiden måste vara efter starttiden.');
      const fold = (line: string) => {
        const enc = new TextEncoder();
        let chunk = '', bytes = 0;
        const chunks: string[] = [];
        for (const ch of line) {
          const size = enc.encode(ch).length;
          if (bytes + size > 75) { chunks.push(chunk); chunk = ' '; bytes = 1; }
          chunk += ch; bytes += size;
        }
        chunks.push(chunk);
        return chunks.join('\r\n');
      };
      const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fastighetssystem//Projektmoten//SV',
        'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:' + String(meeting.id).replace(/[^a-zA-Z0-9._-]/g, '_') + '@fastighet.local',
        'DTSTAMP:' + stamp(new Date()), 'DTSTART:' + stamp(start), 'DTEND:' + stamp(end),
        'SUMMARY:' + esc(meeting.title || 'Projektmöte'), 'LOCATION:' + esc(meeting.location),
        'END:VEVENT', 'END:VCALENDAR'];
      const blob = new Blob([lines.map(fold).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = 'fastighet-mote.ics'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setProtocolNotice({ kind: 'ok', text: 'Kalenderfil skapad. Öppna den i Outlook och spara där. Ingen inbjudan skickades.' });
    } catch (error) {
      setProtocolNotice({ kind: 'err', text: error instanceof Error ? error.message : 'Kunde inte skapa kalenderfilen.' });
    }
  };

  const handleConvertAction = async (meetingId: string, actionItem: MeetingActionItem) => {
    try {
      setConvertingId(actionItem.id);
      await onConvertActionToTask(meetingId, actionItem.id, actionItem.assignedTo || undefined, actionItem.dueDate || undefined);
      setProtocolNotice({
        kind: 'ok',
        text: `Åtgärden "${actionItem.description}" skapades som en uppgift i Kanban-tavlan.`,
      });
    } catch (err) {
      console.error(err);
      setProtocolNotice({
        kind: 'err',
        text: 'Kunde inte konvertera åtgärd till uppgift.',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const handleAddActionRow = () => {
    setActionItemsInput([
      ...actionItemsInput,
      { description: '', type: 'Åtgärd', assignedTo: '', dueDate: '' }
    ]);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const actionItems: MeetingActionItem[] = actionItemsInput
      .filter(item => item.description.trim())
      .map(item => ({
        id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        meetingId: '',
        projectId,
        itemType: item.type,
        description: item.description.trim(),
        assignedTo: item.assignedTo.trim() || organizer,
        dueDate: item.dueDate || undefined,
        convertedToTaskId: null
      }));

    await onCreateMeeting({
      projectId,
      title: title.trim(),
      meetingDate,
      startTime,
      endTime,
      location,
      organizer,
      attendees: [
        { name: organizer, email: 'ordforande@example.invalid', role: 'Mötesordförande', present: true }
      ],
      agenda,
      protocolSummary: protocolSummary.trim() || 'Mötet genomfört enligt utsänd agenda.',
      status: 'Justerat',
      actionItems
    });

    setTitle('');
    setProtocolSummary('');
    setIsCreatingMeeting(false);
  };

  return (
    <div className="space-y-4">
      <EntityFilesPanel
        key={projectId}
        scope="project"
        parentId={projectId}
        entityTitle={projectName}
        activeUserName={activeUserName}
        canEdit={canEdit}
        simpleMode
        title="Mötesbilagor"
        meetingAction={canEdit && (
          <IconActionButton action="add" type="button" onClick={() => setIsCreatingMeeting(!isCreatingMeeting)}
            aria-label="Registrera nytt möte"
            title="Registrera nytt möte"
            className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer">
            <Plus className="w-4 h-4" aria-hidden="true" />
          </IconActionButton>
        )}
      />

      {protocolNotice && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            protocolNotice.kind === 'err'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{protocolNotice.text}</span>
          <IconActionButton action="close"
            type="button"
            onClick={() => setProtocolNotice(null)}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Stäng
          </IconActionButton>
        </div>
      )}

      {/* New Meeting Form Modal */}
      {canEdit && isCreatingMeeting && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsCreatingMeeting(false)}
        >
          <form
            onSubmit={handleCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            className="ds-modal-panel ds-form-dialog max-w-3xl overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h4 className="text-sm font-bold text-slate-900">
                Nytt möte · {projectName}
              </h4>
              <IconActionButton action="close"
                type="button"
                onClick={() => setIsCreatingMeeting(false)}
                aria-label="Stäng formulär"
                data-tooltip="Stäng"
                className="ds-icon-btn w-8 h-8 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Mötets rubrik / typ *</label>
              <input
                type="text"
                required
                placeholder="T.ex. Byggmöte #5 – Installationer, buller och inflyttningsdatum"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mötesordförande</label>
              <input
                type="text"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mötesdatum</label>
              <input
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Starttid</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sluttid</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Plats / Kanal</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Platskontor eller Teams"
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Agenda / Föredragningslista</label>
              <textarea
                rows={3}
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mötesanteckningar & Protokollsammanfattning</label>
              <textarea
                rows={3}
                placeholder="Sammanfattning av diskussioner, avstämningar och särskilda hänsyn för vårdavdelningen..."
                value={protocolSummary}
                onChange={(e) => setProtocolSummary(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {/* Action items input rows */}
          <div className="space-y-2 pt-2 border-t border-teal-200">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-teal-900">Beslut och Åtgärdspunkter (Action Items)</label>
              <IconActionButton action="add"
                type="button"
                onClick={handleAddActionRow}
                aria-label="Lägg till åtgärdsrad"
                title="Lägg till åtgärdsrad"
                className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            </div>

            {actionItemsInput.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-white p-2 rounded-lg border border-slate-200">
                <div className="sm:col-span-2">
                  <select
                    value={row.type}
                    onChange={(e) => {
                      const updated = [...actionItemsInput];
                      updated[idx].type = e.target.value as ActionItemType;
                      setActionItemsInput(updated);
                    }}
                    className="w-full text-xs p-1.5 border border-slate-300 rounded bg-slate-50 cursor-pointer"
                  >
                    <option value="Åtgärd">Åtgärd</option>
                    <option value="Beslut">Beslut</option>
                    <option value="Information">Information</option>
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    placeholder="Beskrivning av beslut eller åtgärd..."
                    value={row.description}
                    onChange={(e) => {
                      const updated = [...actionItemsInput];
                      updated[idx].description = e.target.value;
                      setActionItemsInput(updated);
                    }}
                    className="w-full text-xs p-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    placeholder="Ansvarig person"
                    value={row.assignedTo}
                    onChange={(e) => {
                      const updated = [...actionItemsInput];
                      updated[idx].assignedTo = e.target.value;
                      setActionItemsInput(updated);
                    }}
                    className="w-full text-xs p-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="date"
                    value={row.dueDate}
                    onChange={(e) => {
                      const updated = [...actionItemsInput];
                      updated[idx].dueDate = e.target.value;
                      setActionItemsInput(updated);
                    }}
                    className="w-full text-xs p-1.5 border border-slate-300 rounded"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              className="ds-btn-primary cursor-pointer"
            >
              Spara
            </button>
          </div>
          </form>
        </div>
        , document.body
      )}

      {/* Meetings List */}
      <div className="space-y-3">
        {meetings.length === 0 ? (
          <div className="ds-empty-state text-xs" style={{ color: 'var(--ds-muted)' }}>
            Inga möten har registrerats för detta projekt ännu.
          </div>
        ) : (
          meetings.map(meeting => {
            const isExpanded = expandedMeetingId === meeting.id;

            return (
              <div
                key={meeting.id}
                className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden transition-all duration-200"
              >
                {/* Meeting Header Row */}
                <div 
                  onClick={() => toggleExpand(meeting.id)}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">{meeting.title}</h4>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          meeting.status === 'Justerat' 
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {meeting.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                        <span className="flex items-center gap-1 font-medium text-slate-700">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {formatDate(meeting.meetingDate)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {meeting.startTime} – {meeting.endTime}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {meeting.location}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center" onClick={(e) => e.stopPropagation()}>
                    {canEdit && (
                      <IconActionButton type="button" className="ds-btn-secondary ds-icon-btn cursor-pointer"
                        onClick={() => handleCalendarFile(meeting)} aria-label="Hämta kalenderfil för Outlook"
                        data-tooltip="Kalenderfil för Outlook">
                        <OutlookBrandIcon className="w-4 h-4" />
                      </IconActionButton>
                    )}

                    <button
                      onClick={() => toggleExpand(meeting.id)}
                      className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Expanded Details: Attendees, Agenda, Protocol & Action Items */}
                {isExpanded && (
                  <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-4 text-xs">
                    {/* Attendees & Info */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-white p-3 rounded-lg border border-slate-200">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 mb-2">
                          <Users className="w-3.5 h-3.5 text-teal-600" />
                          <span>Deltagare & Närvaro</span>
                        </div>
                        <div className="space-y-1">
                          {meeting.attendees.map((att, i) => (
                            <div key={i} className="flex items-center justify-between text-slate-600">
                              <div>
                                <span className="font-medium text-slate-800">{att.name}</span>
                                <span className="text-[11px] text-slate-400 ml-1">({att.role})</span>
                              </div>
                              <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-100">
                                Närvarande
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="bg-white p-3 rounded-lg border border-slate-200">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 mb-2">
                          <FileText className="w-3.5 h-3.5 text-teal-600" />
                          <span>Agenda</span>
                        </div>
                        <pre className="font-sans text-slate-700 whitespace-pre-wrap leading-relaxed text-[11px]">
                          {meeting.agenda}
                        </pre>
                      </div>
                    </div>

                    {/* Protocol Summary */}
                    <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                      <div className="flex items-center justify-between flex-wrap gap-2 mb-1.5">
                        <h5 className="font-bold text-slate-800">Protokoll & Mötesanteckningar</h5>
                        {canEdit && <button type="button" className="ds-btn-secondary text-xs px-2.5 py-1.5"
                          onClick={()=>setCaptureMeeting(meeting)}>Spela in och anteckna</button>}
                      </div>
                      <p className="text-slate-700 leading-relaxed text-xs">
                        {meeting.protocolSummary}
                      </p>
                    </div>

                    {/* Beslut & Åtgärder Section with Action-to-Task Converter */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h5 className="font-bold text-slate-900 text-xs">Beslut och Åtgärdspunkter (Action Items)</h5>
                          <p className="text-[11px] text-slate-500">
                            Konvertera åtgärder direkt till projektuppgifter i Kanban med ett klick.
                          </p>
                        </div>
                        <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono font-medium">
                          {meeting.actionItems.length} punkter
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {meeting.actionItems.map(item => {
                          const isConverted = !!item.convertedToTaskId;

                          return (
                            <div key={item.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                                    item.itemType === 'Beslut' 
                                      ? 'bg-purple-50 text-purple-800 border-purple-200' 
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}>
                                    {item.itemType}
                                  </span>
                                  <span className="font-medium text-slate-900">{item.description}</span>
                                </div>

                                <div className="flex items-center gap-3 text-[11px] text-slate-500 pl-1">
                                  {item.assignedTo && <span>Ansvarig: <strong className="text-slate-700">{item.assignedTo}</strong></span>}
                                  {item.dueDate && <span>Deadline: <strong className="text-slate-700">{formatDate(item.dueDate)}</strong></span>}
                                </div>
                              </div>

                              {/* Converter Button */}
                              <div>
                                {isConverted ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Uppgift i Kanban</span>
                                  </span>
                                ) : canEdit ? (
                                  <IconActionButton action="add"
                                    onClick={() => handleConvertAction(meeting.id, item)}
                                    disabled={convertingId === item.id}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-600 hover:text-white border border-teal-300 px-2.5 py-1 rounded transition-colors cursor-pointer shadow-xs"
                                  >
                                    <span>{convertingId === item.id ? 'Skapar uppgift...' : 'Konvertera till uppgift'}</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </IconActionButton>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Ej konverterad</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      {captureMeeting && canEdit && <MeetingRecorder meetingTitle={captureMeeting.title} onClose={()=>setCaptureMeeting(null)}/>}
    </div>
  );
};





