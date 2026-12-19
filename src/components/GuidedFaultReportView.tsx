import React from 'react';
import type { Occupancy, Property, WorkOrder } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  ExempelFaultAttachment,
  FaultReportForm,
  ExempelFaultSubmissionPayload,
} from './FaultReportForm.tsx';

interface GuidedFaultReportViewProps {
  properties: Property[];
  occupancies: Occupancy[];
  onCreateWorkOrder: (data: Partial<WorkOrder>) => Promise<WorkOrder>;
  onOpenWorkOrder?: (woId: string) => void;
}

export const GuidedFaultReportView: React.FC<GuidedFaultReportViewProps> = ({
  properties,
  occupancies,
  onCreateWorkOrder,
  onOpenWorkOrder,
}) => {
  const uploadAttachments = async (
    workOrderId: string,
    attachments: ExempelFaultAttachment[],
    uploadedBy: string
  ) => {
    for (const att of attachments) {
      if (!att.dataUrl) continue;
      await api.createAttachment({
        scope: 'workorder',
        parentId: workOrderId,
        title: att.fileName,
        fileName: att.fileName,
        mimeType: att.mimeType,
        fileSizeBytes: att.fileSizeBytes,
        dataUrl: att.dataUrl,
        uploadedBy,
      });
    }
  };

  const handleSubmitReport = async (payload: ExempelFaultSubmissionPayload): Promise<WorkOrder> => {
    const firstImage = payload.attachments.find((a) => a.mimeType.startsWith('image/'));
    const created = await onCreateWorkOrder({
      propertyId: payload.propertyId || '',
      occupancyId: payload.occupancyId,
      occupancyName: payload.values.verksamhet || undefined,
      kstl: payload.resolvedKostnadsstalle || undefined,
      faultCategory: payload.faultCategoryLabel,
      type: 'Felanmälan',
      title: payload.title,
      description: payload.description,
      floor: payload.values.vaningsplan,
      room: payload.values.lokalRumsnr.trim(),
      reporterName: payload.values.namn.trim(),
      reporterContact: payload.reporterContact,
      source: 'Beställa, felanmäla',
      firstLineChecklist: payload.firstLineChecklist,
      internallyPrioritized: false,
      orderSpec: firstImage
        ? { photoDataUrl: firstImage.dataUrl, photoName: firstImage.fileName }
        : undefined,
    });

    if (payload.attachments.length > 0) {
      await uploadAttachments(created.id, payload.attachments, payload.values.namn.trim());
    }

    return created;
  };

  const handleAppendFiles = async (
    workOrderId: string,
    attachments: ExempelFaultAttachment[],
    reporterName: string
  ) => {
    await uploadAttachments(workOrderId, attachments, reporterName);
  };

  return (
    <FaultReportForm
      properties={properties}
      occupancies={occupancies}
      embedded
      onOpenWorkOrder={onOpenWorkOrder}
      onSubmitReport={handleSubmitReport}
      onAppendFiles={handleAppendFiles}
    />
  );
};
