/**
 * PDF export. The audit entry is written first: if `log_patient_export` fails,
 * nothing is generated, so no export goes unlogged. The file is produced on the
 * device and handed to the share sheet, never uploaded.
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
      // Returns the export number ("2026-0184-R07") printed on the report, so
      // the paper matches the audit log.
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
