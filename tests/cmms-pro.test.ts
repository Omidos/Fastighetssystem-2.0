import { describe, expect, it } from 'vitest';
import {
  CANNED_RESPONSES,
  computeAssetTco,
  computeWorkOrderSla,
  defaultSeedSpareParts,
  formatDurationMinutes,
  isCheckoutOverdue,
  isSparePartLowStock,
  nextAuditDateFrom,
  totalLoggedMinutes,
  totalPartsCost,
} from '../src/utils/cmmsPro.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { buildDemoBundle } from '../src/utils/fastighetDomain.ts';
import type { Installation, MaintenanceRecord, WorkOrder } from '../src/types/index.ts';

function makeWo(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'wo-1',
    caseNo: 'ÄR-2026-101',
    propertyId: 'prop-1',
    title: 'Trasig dörrläsare',
    description: '',
    faultCategory: 'Passage & Lås',
    priority: 1,
    type: 'Felanmälan',
    status: 'Pågår',
    costResponsibility: 'fastighet',
    kstl: '1000',
    assignedTo: 'Tekniker',
    dueDate: '2026-11-22',
    costSek: 0,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-11-22T08:00:00Z',
    updatedAt: '2026-11-22T08:00:00Z',
    ...overrides,
  };
}

describe('CMMS / ITAM / Service Management Pro utilities', () => {
  it('computes live SLA countdown, warning, breach, pause on Väntar, and met state', () => {
    const baseCreated = new Date('2026-11-22T08:00:00Z').getTime();

    // Prio 1 (4h target): 1h elapsed -> 3h remaining -> ok
    const okSla = computeWorkOrderSla(
      makeWo({ priority: 1, createdAt: '2026-11-22T08:00:00Z', dueDate: '2026-11-23' }),
      baseCreated + 60 * 60 * 1000
    );
    expect(okSla.state).toBe('ok');
    expect(okSla.label).toContain('3t');

    // Prio 1: 3h 30m elapsed -> 30m remaining -> warning
    const warnSla = computeWorkOrderSla(
      makeWo({ priority: 1, createdAt: '2026-11-22T08:00:00Z', dueDate: '2026-11-23' }),
      baseCreated + 210 * 60 * 1000
    );
    expect(warnSla.state).toBe('warning');

    // Prio 1: 5h elapsed -> breached by 1h
    const breachSla = computeWorkOrderSla(
      makeWo({ priority: 1, createdAt: '2026-11-22T08:00:00Z', dueDate: '2026-11-23' }),
      baseCreated + 300 * 60 * 1000
    );
    expect(breachSla.state).toBe('breached');
    expect(breachSla.label).toContain('Över riktvärde');

    // Väntar pauses the SLA clock
    const pausedSla = computeWorkOrderSla(
      makeWo({ status: 'Väntar', waitingFor: 'Leverantör' }),
      baseCreated + 500 * 60 * 1000
    );
    expect(pausedSla.state).toBe('paused');
    expect(pausedSla.detail).toContain('Leverantör');

    // Closed before deadline -> met
    const metSla = computeWorkOrderSla(
      makeWo({
        priority: 2,
        status: 'Klart',
        createdAt: '2026-11-20T08:00:00Z',
        dueDate: '2026-11-25',
        closedAt: '2026-11-21',
      }),
      baseCreated
    );
    expect(metSla.state).toBe('met');
  });

  it('provides Swedish canned response templates', () => {
    expect(CANNED_RESPONSES.length).toBeGreaterThanOrEqual(5);
    expect(CANNED_RESPONSES.every((t) => t.label && t.text)).toBe(true);
  });

  it('calculates Asset TCO and flags Repair-vs-Replace at >= 50% of purchase cost', () => {
    const inst: Installation = {
      id: 'ins-1',
      propertyId: 'prop-1',
      system: 'Ventilationsaggregat',
      kind: 'Ventilation (OVK)',
      status: 'Aktiv',
      purchaseCost: 20000,
    };
    const maintenances: MaintenanceRecord[] = [
      {
        id: 'm-1',
        propertyId: 'prop-1',
        installationId: 'ins-1',
        type: 'Reparation',
        name: 'Fläktmotor',
        startDate: '2026-05-01',
        cost: 6000,
        createdAt: '2026-05-01',
      },
      {
        id: 'm-2',
        propertyId: 'prop-1',
        installationId: 'ins-1',
        type: 'Reparation',
        name: 'Garantijobb',
        startDate: '2026-06-01',
        cost: 15000,
        isWarranty: true, // warranty should NOT count toward repair cost
        createdAt: '2026-06-01',
      },
    ];
    const wos: WorkOrder[] = [
      makeWo({ id: 'wo-a', installationId: 'ins-1', costSek: 5000, status: 'Pågår' }),
      makeWo({ id: 'wo-b', installationId: 'ins-other', costSek: 99999 }),
    ];

    const tco = computeAssetTco(inst, maintenances, wos);
    expect(tco.maintenanceCost).toBe(6000);
    expect(tco.workOrderCost).toBe(5000);
    expect(tco.totalRepairCost).toBe(11000);
    expect(tco.totalCostOfOwnership).toBe(31000);
    expect(tco.linkedWorkOrderCount).toBe(1);
    expect(tco.openWorkOrderCount).toBe(1);
    expect(tco.repairRatioPct).toBe(55);
    expect(tco.replaceRecommended).toBe(true);
  });

  it('aggregates time logs, formats durations, and sums spare parts cost', () => {
    const wo = makeWo({
      timeLogs: [
        { id: 't1', by: 'Anna', at: '2026-11-22T09:00:00Z', minutes: 45 },
        { id: 't2', by: 'Bo', at: '2026-11-22T10:00:00Z', minutes: 35 },
      ],
      partsUsed: [
        {
          id: 'p1',
          partId: 'del-1',
          partName: 'LED-lysrör',
          quantity: 3,
          unitCostSek: 115,
          by: 'Anna',
          at: '2026-11-22T10:00:00Z',
        },
      ],
    });
    expect(totalLoggedMinutes(wo)).toBe(80);
    expect(formatDurationMinutes(80)).toBe('1 t 20 min');
    expect(formatDurationMinutes(45)).toBe('45 min');
    expect(totalPartsCost(wo)).toBe(345);
  });

  it('detects checkout overdue, computes next audit date, and detects low spare part stock', () => {
    expect(isCheckoutOverdue({ checkedOutTo: 'Anna', expectedCheckinDate: '2026-11-10' }, '2026-11-22')).toBe(true);
    expect(isCheckoutOverdue({ checkedOutTo: 'Anna', expectedCheckinDate: '2026-11-30' }, '2026-11-22')).toBe(false);
    expect(nextAuditDateFrom('2026-11-22', 12)).toBe('2027-11-22');
    expect(nextAuditDateFrom('2026-06-15', 6)).toBe('2026-12-15');

    const seeds = defaultSeedSpareParts('2026-11-22T08:00:00Z');
    expect(seeds.length).toBeGreaterThanOrEqual(5);
    expect(seeds.some((p) => isSparePartLowStock(p))).toBe(true);
  });

  it('persists spareParts register, installationId, timeLogs, and checkout fields in memoryDriver', () => {
    memoryDriver.loadBundle(buildDemoBundle());
    const parts = memoryDriver.getRegister('spareParts');
    expect(parts.length).toBeGreaterThanOrEqual(5);

    const createdPart = memoryDriver.createRegisterItem('spareParts', {
      name: 'Säkring 10A',
      category: 'El & Belysning',
      unit: 'st',
      quantity: 4,
      minQuantity: 10,
      unitCostSek: 15,
    });
    expect(createdPart.id).toMatch(/^del-/);
    expect(isSparePartLowStock(createdPart)).toBe(true);

    const props = memoryDriver.getProperties();
    const insts = memoryDriver.getInstallations();
    const targetProp = props[0];
    const targetInst = insts.find((i) => i.propertyId === targetProp.id) || insts[0];

    const wo = memoryDriver.createWorkOrder({
      propertyId: targetInst ? targetInst.propertyId : targetProp.id,
      installationId: targetInst?.id,
      title: 'Test kopplad inventarie',
      timeLogs: [{ id: 'tl-1', by: 'Admin', at: '2026-11-22T09:00:00Z', minutes: 25 }],
    });
    expect(wo.installationId).toBe(targetInst?.id);
    expect(totalLoggedMinutes(wo)).toBe(25);
  });
});
