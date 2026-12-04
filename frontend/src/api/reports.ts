import { apiClient } from './client';

export interface MonthlyReport {
  id: string;
  report_year: number;
  report_month: number;
  report_title: string;
  glucose_readings_count: number;
  glucose_average_mmol: string | null;
  bp_readings_count: number;
  danger_alerts_count: number;
  adherence_percentage: string | null;
  /** Denominator for adherence: doses taken out of doses scheduled in the month (null on older reports). */
  doses_taken: number | null;
  doses_scheduled: number | null;
  is_insufficient_data: boolean;
  ai_summary_narrative: string;
  /** AI = written by the AI model; TEMPLATE = computed text; INSUFFICIENT = too few readings. */
  narrative_source: 'AI' | 'TEMPLATE' | 'INSUFFICIENT';
  created_at: string;
}

export interface ReportShareLink {
  id: string;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  /** Only returned once, when the link is created. */
  path?: string;
}

export const reportsApi = {
  /** Temporary read-only links to one report (P30). */
  shareLinks: async (reportId: string): Promise<ReportShareLink[]> => {
    const { data } = await apiClient.get(`/reports/${reportId}/share-links/`);
    return data.data || [];
  },
  createShareLink: async (reportId: string, days: 1 | 3 | 7): Promise<ReportShareLink> => {
    const { data } = await apiClient.post(`/reports/${reportId}/share-links/`, { expires_in_days: days });
    return data.data;
  },
  revokeShareLink: async (linkId: string): Promise<ReportShareLink> => {
    const { data } = await apiClient.post(`/reports/share-links/${linkId}/revoke/`);
    return data.data;
  },

  list: async (): Promise<MonthlyReport[]> => {
    const { data } = await apiClient.get('/reports/');
    return data?.results || data?.data || data || [];
  },

  generate: async (year: number, month: number): Promise<MonthlyReport> => {
    const { data } = await apiClient.post('/reports/generate/', { year, month });
    return data.data || data;
  },

  /** Downloads with the user's token (a plain link would not send Authorization). */
  downloadPdf: async (report: MonthlyReport) => {
    const res = await apiClient.get(`/reports/${report.id}/download/`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MediVault_Report_${report.report_year}_${String(report.report_month).padStart(2, '0')}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
