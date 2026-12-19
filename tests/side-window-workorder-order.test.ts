import { describe, expect, it } from 'vitest';
import {
  buildOutlookComposeUrl,
  buildTeamsChatUrl,
  FASTIGHET_SIDEBAR_WINDOW_NAME,
} from '../src/utils/sideWindowShare.tsx';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { buildDemoBundle } from '../src/utils/fastighetDomain.ts';
import { getWorkOrderStatusStyle } from '../src/utils/formatters.ts';
import { normalizeWorkOrderStatus } from '../src/utils/workorderImport.ts';

describe('Workorder Outlook/Teams side-window sharing and Hos leverantör status', () => {
  it('builds valid Outlook compose and Teams chat deeplink URLs', () => {
    expect(FASTIGHET_SIDEBAR_WINDOW_NAME).toBe('fastighet_lathund_sidebar');

    const outlookUrl = buildOutlookComposeUrl({
      to: 'order@example.invalid',
      subject: 'Beställning ÄR-2026-101 – Trasig dörrläsare',
      body: 'Hej Assemblin,\nVänligen åtgärda dörrläsare i entrén.',
    });
    const parsedOutlook = new URL(outlookUrl);
    expect(parsedOutlook.origin).toBe('https://outlook.office.com');
    expect(parsedOutlook.pathname).toBe('/mail/deeplink/compose');
    expect(parsedOutlook.searchParams.get('to')).toBe('order@example.invalid');
    expect(parsedOutlook.searchParams.get('subject')).toContain('ÄR-2026-101');
    expect(parsedOutlook.searchParams.get('body')).toContain('Hej Assemblin');

    const teamsUrl = buildTeamsChatUrl('Ärende ÄR-2026-101 · Trasig dörrläsare');
    const parsedTeams = new URL(teamsUrl);
    expect(parsedTeams.origin).toBe('https://teams.microsoft.com');
    expect(parsedTeams.pathname).toBe('/l/chat/0/0');
    expect(parsedTeams.searchParams.get('message')).toContain('ÄR-2026-101');

    expect(buildTeamsChatUrl('')).toBe('https://teams.microsoft.com/l/chat/0/0');
  });

  it('logs supplier order as Beställd av <leverantör> and changes workorder status to Hos leverantör', () => {
    memoryDriver.restoreBackup(buildDemoBundle(), ['all']);
    const prop = memoryDriver.getProperties()[0];
    expect(prop).toBeDefined();

    const target = memoryDriver.createWorkOrder({
      propertyId: prop.id,
      title: 'Trasigt fläktaggregat',
      status: 'Pågår',
    });

    const updated = memoryDriver.sendWorkOrderSupplierOrder(
      target.id,
      {
        supplierId: 'sup-assemblin',
        supplierName: 'Assemblin',
        supplierEmail: 'service@example.invalid',
        subject: `Beställning ${target.caseNo}`,
        body: 'Vänligen felsök fläktaggregat.',
      },
      'Test Handläggare'
    );

    expect(updated).toBeDefined();
    expect(updated?.status).toBe('Hos leverantör');
    expect(updated?.supplierId).toBe('sup-assemblin');
    expect(updated?.supplierName).toBe('Assemblin');
    expect(updated?.waitingForVendor).toBe(true);
    expect(updated?.logs.some((l) => l.text.includes('Beställd av Assemblin'))).toBe(true);
    expect(updated?.orders[0]?.supplierName).toBe('Assemblin');
  });

  it('normalizes and styles Hos leverantör status cleanly', () => {
    expect(normalizeWorkOrderStatus('Hos leverantör')).toBe('Hos leverantör');
    expect(normalizeWorkOrderStatus('hos leverantor')).toBe('Hos leverantör');
    expect(getWorkOrderStatusStyle('Hos leverantör')).toContain('violet');
  });
});
