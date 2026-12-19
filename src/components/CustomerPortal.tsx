import React, { useEffect, useState } from 'react';
import { Occupancy, Property, WorkOrder } from '../types/index.ts';
import { api } from '../services/api.ts';
import { readModuleTable } from '../utils/omniIndexedDb.ts';
import {
  ExempelFaultAttachment,
  FaultReportForm,
  ExempelFaultSubmissionPayload,
} from './FaultReportForm.tsx';

interface CustomerPortalProps {
  initialPropertyId?: string;
  initialInstallationId?: string;
  initialProperties?: Property[];
  initialOccupancies?: Occupancy[];
  isEmbeddedPreview?: boolean;
  onExitPortal?: () => void;
  onOpenTrackPortal?: (token: string) => void;
  onWorkOrderCreated?: (wo: WorkOrder) => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  initialPropertyId = '',
  initialInstallationId = '',
  initialProperties,
  initialOccupancies,
  isEmbeddedPreview = false,
  onExitPortal,
  onOpenTrackPortal,
  onWorkOrderCreated,
}) => {
  const [properties, setProperties] = useState<Property[]>(initialProperties || []);
  const [occupancies, setOccupancies] = useState<Occupancy[]>(initialOccupancies || []);
  const [resolvedInitialPropertyId, setResolvedInitialPropertyId] = useState<string>(initialPropertyId);

  useEffect(() => {
    let cancelled = false;
    if (initialProperties && initialProperties.length > 0) {
      setProperties(initialProperties);
      if (initialOccupancies) setOccupancies(initialOccupancies);
      if (initialPropertyId) setResolvedInitialPropertyId(initialPropertyId);
      return;
    }

    const loadContext = async () => {
      try {
        const res = await api.getPortalContext(initialPropertyId || undefined);
        if (cancelled) return;
        let nextProps = res.properties || [];
        let nextOccs = res.occupancies || [];
        if (nextProps.length === 0) {
          try {
            const [idbProps, idbOccs] = await Promise.all([
              readModuleTable('properties'),
              readModuleTable('occupancies'),
            ]);
            if (idbProps.length > 0) nextProps = idbProps as unknown as Property[];
            if (idbOccs.length > 0) nextOccs = idbOccs as unknown as Occupancy[];
          } catch {
            // IndexedDB unavailable
          }
        }
        if (cancelled) return;
        setProperties(nextProps);
        setOccupancies(nextOccs);
        if (res.property) {
          setResolvedInitialPropertyId(res.property.id);
        } else if (initialPropertyId && nextProps.some((p) => p.id === initialPropertyId)) {
          setResolvedInitialPropertyId(initialPropertyId);
        }
      } catch {
        try {
          const [idbProps, idbOccs] = await Promise.all([
            readModuleTable('properties'),
            readModuleTable('occupancies'),
          ]);
          if (cancelled) return;
          if (idbProps.length > 0) {
            setProperties(idbProps as unknown as Property[]);
            setOccupancies(idbOccs as unknown as Occupancy[]);
            if (
              initialPropertyId &&
              (idbProps as unknown as Property[]).some((p) => p.id === initialPropertyId)
            ) {
              setResolvedInitialPropertyId(initialPropertyId);
            }
          }
        } catch {
          // Ignore fallback errors
        }
      }
    };

    void loadContext();
    return () => {
      cancelled = true;
    };
  }, [initialPropertyId, initialProperties, initialOccupancies]);

  const handleSubmitReport = async (payload: ExempelFaultSubmissionPayload): Promise<WorkOrder> => {
    const created = await api.submitPortalWorkOrder({
      propertyId: payload.propertyId,
      address: payload.values.adress,
      verksamhet: payload.values.verksamhet,
      ...(initialInstallationId ? { installationId: initialInstallationId } : {}),
      title: payload.title,
      description: payload.description,
      faultCategory: payload.faultCategoryLabel,
      floor: payload.values.vaningsplan,
      room: payload.values.lokalRumsnr.trim(),
      intakeMode: 'felanmalan',
      firstLineChecklist: payload.firstLineChecklist,
      kstl: payload.resolvedKostnadsstalle || undefined,
      occupancyId: payload.occupancyId,
      reporterName: payload.values.namn.trim(),
      reporterContact: payload.reporterContact,
      attachments: payload.attachments,
    });
    onWorkOrderCreated?.(created);
    return created;
  };

  const handleAppendFiles = async (
    workOrderId: string,
    attachments: ExempelFaultAttachment[],
    reporterName: string,
    reporterContact: string
  ) => {
    const updated = await api.appendPortalWorkOrder(workOrderId, {
      comment:
        attachments.length === 1
          ? `Kompletterande bilaga uppladdad: ${attachments[0].fileName}`
          : `${attachments.length} kompletterande bilagor uppladdade.`,
      reporterName,
      reporterContact,
      attachments,
    });
    onWorkOrderCreated?.(updated);
  };

  return (
    <FaultReportForm
      properties={properties}
      occupancies={occupancies}
      initialPropertyId={resolvedInitialPropertyId}
      onExit={isEmbeddedPreview ? onExitPortal : undefined}
      onOpenTrackPortal={onOpenTrackPortal}
      onSubmitReport={handleSubmitReport}
      onAppendFiles={handleAppendFiles}
    />
  );
};
