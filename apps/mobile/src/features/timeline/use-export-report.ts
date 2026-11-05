/**
 * PDF export (docs/03-TIMELINE-PDF.md § 4).
 *
 * The audit entry is written FIRST. If `log_patient_export` fails — no session,
 * no access to the patient, or the wrong role — nothing is generated. An
 * unlogged export of a patient's whole history is exactly what the audit trail
 * exists to prevent.
 *
 * The file is produced on the device and handed to the system share sheet; it
 * is never uploaded.
 */
import { useMutation } from '@tanstack/react-query';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '@/lib/supabase';
import { buildReportHtml, type ReportData, type ReportOptions } from './report-template';

export class ExportBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportBlockedError';
  }
}

export function useExportReport(patientId: string) {
  return useMutation({
    mutationFn: async ({ data, options }: { data: ReportData; options: ReportOptions }) => {
      // The call also hands back this export's own number ("2026-0184-R07"),
      // which the report prints — so the number on the paper is the one in the
      // audit log, not something the client made up.
      const { data: reportNo, error } = await supabase.rpc('log_patient_export', {
        p_patient_id: patientId,
        p_include_financials: options.includeFinancials,
      });

      if (error) {
        throw new ExportBlockedError(
          error.message || 'Rapor kaydı alınamadığı için üretim durduruldu.',
        );
      }

      const html = buildReportHtml({ ...data, reportNo: reportNo ?? null }, options);
      const { uri } = await Print.printToFileAsync({ html, base64: false });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Hasta raporu',
          UTI: 'com.adobe.pdf',
        });
      }

      return uri;
    },
  });
}
