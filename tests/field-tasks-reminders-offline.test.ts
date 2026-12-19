import { describe, expect, it } from 'vitest';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import { buildInitialBundle } from '../src/utils/fastighetDomain.ts';
import {
  computeReminderPreset,
  computeSnoozeIso,
  formatReminderShortLabel,
  fromLocalDateTimeInput,
  isTodoReminderActive,
  isTodoReminderDismissed,
  isTodoReminderDue,
  toLocalDateTimeInput,
} from '../src/utils/taskReminders.ts';
import { localFileDb } from '../src/utils/localFileDb.ts';
import type { TodoItem } from '../src/types/index.ts';

describe('Personliga uppgifter (redigering, deluppgifter, updatedAt/updatedBy)', () => {
  it('stöder skapande och full redigering av personliga uppgifter i memoryDriver', () => {
    memoryDriver.loadBundle(buildInitialBundle({ includeBaseData: false }));
    const created = memoryDriver.createTodo({
      text: 'Kontrollera dörrstängare',
      ownerUserId: 'usr-admin',
      createdBy: 'Administratör',
    });
    expect(created.text).toBe('Kontrollera dörrstängare');
    expect(created.title).toBe('Kontrollera dörrstängare');
    expect(created.updatedAt).toBeTruthy();
    expect(created.updatedBy).toBe('Administratör');

    const reminderIso = new Date('2026-12-06T08:00:00.000Z').toISOString();
    const updated = memoryDriver.updateTodo(created.id, {
      title: 'Kontrollera dörrstängare plan 2',
      notes: 'Ta med insexnyckel',
      dueDate: '2026-12-06',
      dueTime: '09:30',
      objectNo: '1042',
      category: 'drift',
      subtasks: [
        { id: 's1', text: 'Testa gångjärn', done: true },
        { id: 's2', text: 'Justera stängningshastighet', done: false },
      ],
      reminderAt: reminderIso,
      updatedBy: 'Anna Tekniker',
    });

    expect(updated.text).toBe('Kontrollera dörrstängare plan 2');
    expect(updated.title).toBe('Kontrollera dörrstängare plan 2');
    expect(updated.notes).toBe('Ta med insexnyckel');
    expect(updated.dueDate).toBe('2026-12-06');
    expect(updated.dueTime).toBe('09:30');
    expect(updated.objectNo).toBe('1042');
    expect(updated.category).toBe('drift');
    expect(updated.subtasks).toHaveLength(2);
    expect(updated.reminderAt).toBe(reminderIso);
    expect(updated.updatedBy).toBe('Anna Tekniker');
    expect(updated.updatedAt).toBeTruthy();

    const completed = memoryDriver.updateTodo(created.id, { done: true, updatedBy: 'Anna Tekniker' });
    expect(completed.done).toBe(true);
    expect(completed.doneAt).toBeTruthy();
  });

  it('stöder full redigering av personliga uppgifter med updatedAt/updatedBy i fastighetStorage', () => {
    const created = fastighetStorage.createTodo({
      text: 'Beställ nycklar',
      ownerUserId: 'usr-1',
      createdBy: 'Test Användare',
    });
    expect(created.updatedAt).toBeTruthy();
    expect(created.updatedBy).toBe('Test Användare');

    const updated = fastighetStorage.updateTodo(created.id, {
      title: 'Beställ cylinder + 3 nycklar',
      notes: 'Entré B',
      dueDate: '2026-12-07',
      dueTime: '11:00',
      objectNo: '2099',
      subtasks: [{ id: 'sub-1', text: 'Godkännande från enhetschef', done: false }],
      reminderAt: '2026-12-07T08:00:00.000Z',
      updatedBy: 'Administratör',
    });

    expect(updated?.text).toBe('Beställ cylinder + 3 nycklar');
    expect(updated?.notes).toBe('Entré B');
    expect(updated?.objectNo).toBe('2099');
    expect(updated?.subtasks).toHaveLength(1);
    expect(updated?.reminderAt).toBe('2026-12-07T08:00:00.000Z');
    expect(updated?.updatedBy).toBe('Administratör');

    fastighetStorage.deleteTodo(created.id);
  });
});

describe('Påminnelser på uppgifter (taskReminders)', () => {
  const fixedNow = new Date(2026, 11, 5, 10, 15, 0, 0); // Lördag 5 dec 2026 10:15 lokal tid

  it('beräknar snabbval för påminnelse korrekt (1h, imorgon 08:00, nästa vecka)', () => {
    const in1h = new Date(computeReminderPreset('1h', fixedNow));
    expect(in1h.getHours()).toBe(11);
    expect(in1h.getMinutes()).toBe(15);

    const tomorrow = new Date(computeReminderPreset('tomorrow_08', fixedNow));
    expect(tomorrow.getDate()).toBe(6);
    expect(tomorrow.getHours()).toBe(8);
    expect(tomorrow.getMinutes()).toBe(0);

    const nextWeek = new Date(computeReminderPreset('next_week', fixedNow));
    expect(nextWeek.getDay()).toBe(1); // Måndag
    expect(nextWeek.getHours()).toBe(8);
  });

  it('beräknar Skjut upp 15 min och konverterar datetime-local rundtur', () => {
    const snoozed = new Date(computeSnoozeIso(15, fixedNow));
    expect(snoozed.getHours()).toBe(10);
    expect(snoozed.getMinutes()).toBe(30);

    const localStr = toLocalDateTimeInput(snoozed.toISOString());
    expect(localStr).toBe('2026-12-05T10:30');
    const roundTrip = fromLocalDateTimeInput(localStr);
    expect(roundTrip).toBeTruthy();
    expect(new Date(roundTrip!).getTime()).toBe(snoozed.getTime());
  });

  it('identifierar aktiva, förfallna och stängda påminnelser samt formaterar etiketter', () => {
    const dueTodo: Pick<TodoItem, 'done' | 'reminderAt' | 'reminderDismissedAt'> = {
      done: false,
      reminderAt: new Date(2026, 11, 5, 9, 0, 0, 0).toISOString(),
    };
    const futureTodo: Pick<TodoItem, 'done' | 'reminderAt'> = {
      done: false,
      reminderAt: new Date(2026, 11, 6, 8, 0, 0, 0).toISOString(),
    };
    const doneTodo: Pick<TodoItem, 'done' | 'reminderAt'> = {
      done: true,
      reminderAt: new Date(2026, 11, 5, 9, 0, 0, 0).toISOString(),
    };

    expect(isTodoReminderActive(dueTodo)).toBe(true);
    expect(isTodoReminderDue(dueTodo, fixedNow)).toBe(true);
    expect(isTodoReminderDismissed(dueTodo)).toBe(false);

    expect(
      isTodoReminderDismissed({
        reminderAt: dueTodo.reminderAt,
        reminderDismissedAt: new Date(2026, 11, 5, 9, 5, 0, 0).toISOString(),
      })
    ).toBe(true);

    expect(isTodoReminderActive(futureTodo)).toBe(true);
    expect(isTodoReminderDue(futureTodo, fixedNow)).toBe(false);
    expect(isTodoReminderActive(doneTodo)).toBe(false);
    expect(isTodoReminderDue(doneTodo, fixedNow)).toBe(false);

    expect(formatReminderShortLabel(dueTodo.reminderAt, fixedNow)).toBe('Idag 09:00');
    expect(formatReminderShortLabel(futureTodo.reminderAt, fixedNow)).toBe('Imorgon 08:00');
  });
});

describe('LocalFileDb offline- och återanslutningsstatus', () => {
  it('exponerar pendingSync och låter reverifyAndSync returnera false utan fel när ingen fil är kopplad', async () => {
    const snap = localFileDb.getSnapshot();
    expect(snap.pendingSync).toBe(false);
    const ok = await localFileDb.reverifyAndSync();
    expect(ok).toBe(false);
  });
});
