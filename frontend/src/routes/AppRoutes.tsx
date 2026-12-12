import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ProtectedRoute } from './ProtectedRoute';
import { AppShell } from '../components/common/AppShell';
import { LoadingBlock } from '../components/common/States';
import { LoginPage } from '../pages/auth/LoginPage';
import { UnauthorizedPage } from '../pages/common/UnauthorizedPage';

/**
 * Pages load on first use (T10.91): a patient never downloads the doctor or assistant screens.
 * Login and the shell stay in the main bundle so the first screen needs no extra request.
 */
const load = {
  patientHome: () => import('../pages/patient/PatientHomePage'),
  patientRecords: () => import('../pages/patient/PatientRecordsPage'),
  patientRecordDetail: () => import('../pages/patient/PatientRecordDetailPage'),
  patientTimeline: () => import('../pages/patient/PatientTimelinePage'),
  patientCompare: () => import('../pages/patient/PatientReportComparePage'),
  patientMedications: () => import('../pages/patient/PatientMedicationsPage'),
  patientMedicationDetail: () => import('../pages/patient/PatientMedicationDetailPage'),
  patientAsk: () => import('../pages/patient/PatientAskPage'),
  patientAppointments: () => import('../pages/patient/PatientAppointmentsPage'),
  patientReports: () => import('../pages/patient/PatientReportsPage'),
  patientAlerts: () => import('../pages/patient/PatientAlertsPage'),
  patientFamily: () => import('../pages/patient/PatientFamilyPage'),
  patientSharing: () => import('../pages/patient/PatientSharingPage'),
  patientTrends: () => import('../pages/patient/PatientTrendsPage'),
  patientProfile: () => import('../pages/patient/PatientProfileEditPage'),
  doctorDashboard: () => import('../pages/doctor/DoctorDashboardPage'),
  doctorChamber: () => import('../pages/doctor/DoctorChamberPage'),
  doctorPrescriptions: () => import('../pages/doctor/DoctorPrescriptionsPage'),
  doctorPatients: () => import('../pages/doctor/DoctorPatientsPage'),
  doctorLabResults: () => import('../pages/doctor/DoctorLabResultsPage'),
  assistantDesk: () => import('../pages/assistant/AssistantDeskPage'),
  assistantRegistry: () => import('../pages/assistant/AssistantRegistryPages'),
  more: () => import('../pages/common/MorePage'),
  privacy: () => import('../pages/common/PrivacyPage'),
  help: () => import('../pages/common/HelpPage'),
  terms: () => import('../pages/common/TermsPage'),
  waitingRoomTv: () => import('../pages/display/WaitingRoomTvPage'),
};

/**
 * After a new version is deployed, the old page files are gone and opening a page fails.
 * Reload once to pick up the new version: not when offline (the error screen explains that),
 * and at most once a minute so a broken deploy cannot loop.
 */
function reloadForNewVersion(): boolean {
  if (!navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem('mv-chunk-reload') || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem('mv-chunk-reload', String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** React.lazy for a named export. Only opening a page can trigger the reload, never background prefetch. */
function page<M, K extends keyof M>(loader: () => Promise<M>, name: K) {
  return lazy(async () => {
    try {
      return { default: (await loader())[name] as unknown as React.ComponentType };
    } catch (err) {
      // Keep showing "Loading…" until the reload replaces the page.
      if (reloadForNewVersion()) return new Promise<never>(() => undefined);
      throw err;
    }
  });
}

const PatientHomePage = page(load.patientHome, 'PatientHomePage');
const PatientRecordsPage = page(load.patientRecords, 'PatientRecordsPage');
const PatientRecordDetailPage = page(load.patientRecordDetail, 'PatientRecordDetailPage');
const PatientTimelinePage = page(load.patientTimeline, 'PatientTimelinePage');
const PatientReportComparePage = page(load.patientCompare, 'PatientReportComparePage');
const PatientMedicationsPage = page(load.patientMedications, 'PatientMedicationsPage');
const PatientMedicationDetailPage = page(load.patientMedicationDetail, 'PatientMedicationDetailPage');
const PatientAskPage = page(load.patientAsk, 'PatientAskPage');
const PatientAppointmentsPage = page(load.patientAppointments, 'PatientAppointmentsPage');
const PatientReportsPage = page(load.patientReports, 'PatientReportsPage');
const PatientAlertsPage = page(load.patientAlerts, 'PatientAlertsPage');
const PatientFamilyPage = page(load.patientFamily, 'PatientFamilyPage');
const PatientSharingPage = page(load.patientSharing, 'PatientSharingPage');
const PatientTrendsPage = page(load.patientTrends, 'PatientTrendsPage');
const PatientProfileEditPage = page(load.patientProfile, 'PatientProfileEditPage');
const DoctorDashboardPage = page(load.doctorDashboard, 'DoctorDashboardPage');
const DoctorChamberPage = page(load.doctorChamber, 'DoctorChamberPage');
const DoctorPrescriptionsPage = page(load.doctorPrescriptions, 'DoctorPrescriptionsPage');
const DoctorPatientsPage = page(load.doctorPatients, 'DoctorPatientsPage');
const DoctorPatientHistoryPage = page(load.doctorPatients, 'DoctorPatientHistoryPage');
const DoctorLabResultsPage = page(load.doctorLabResults, 'DoctorLabResultsPage');
const AssistantDeskPage = page(load.assistantDesk, 'AssistantDeskPage');
const AssistantAppointmentsPage = page(load.assistantRegistry, 'AssistantAppointmentsPage');
const AssistantPatientsPage = page(load.assistantRegistry, 'AssistantPatientsPage');
const MorePage = page(load.more, 'MorePage');
const PrivacyPage = page(load.privacy, 'PrivacyPage');
const HelpPage = page(load.help, 'HelpPage');
const TermsPage = page(load.terms, 'TermsPage');
const WaitingRoomTvPage = page(load.waitingRoomTv, 'WaitingRoomTvPage');

const COMMON = [load.more, load.privacy, load.help];
const ROLE_PAGES: Record<string, Array<() => Promise<unknown>>> = {
  PATIENT: [
    load.patientHome, load.patientRecords, load.patientRecordDetail, load.patientTimeline, load.patientMedications,
    load.patientMedicationDetail, load.patientAsk, load.patientAppointments, load.patientReports, load.patientAlerts,
    load.patientFamily, load.patientSharing, load.patientTrends, load.patientProfile, ...COMMON,
  ],
  DOCTOR: [load.doctorDashboard, load.doctorChamber, load.doctorPrescriptions, load.doctorPatients, load.doctorLabResults, ...COMMON],
  ASSISTANT: [load.assistantDesk, load.assistantRegistry, ...COMMON],
  ADMIN: [load.assistantDesk, load.assistantRegistry, ...COMMON],
};

const HOME: Record<string, string> = { PATIENT: '/patient', DOCTOR: '/doctor', ASSISTANT: '/assistant', ADMIN: '/assistant' };

export const AppRoutes: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const role = isAuthenticated ? user?.role : undefined;

  // After sign-in, fetch the rest of this role's pages in the background, so moving between
  // screens stays instant and keeps working if the connection drops later.
  useEffect(() => {
    if (!role) return;
    const id = window.setTimeout(() => {
      (ROLE_PAGES[role] || []).forEach((loader) => loader().catch(() => undefined));
    }, 1500);
    return () => window.clearTimeout(id);
  }, [role]);

  return (
    <Suspense fallback={<LoadingBlock />}>
      <Routes>
        {/* Public */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/display/:clinicId" element={<WaitingRoomTvPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="/terms" element={<TermsPage />} />

        {/* Patient */}
        <Route element={<ProtectedRoute allowedRoles={['PATIENT']} />}>
          <Route element={<AppShell />}>
            <Route path="/patient" element={<PatientHomePage />} />
            <Route path="/patient/records" element={<PatientRecordsPage />} />
            <Route path="/patient/records/compare" element={<PatientReportComparePage />} />
            <Route path="/patient/records/:documentId" element={<PatientRecordDetailPage />} />
            <Route path="/patient/timeline" element={<PatientTimelinePage />} />
            <Route path="/patient/medications" element={<PatientMedicationsPage />} />
            <Route path="/patient/medications/:medicationId" element={<PatientMedicationDetailPage />} />
            <Route path="/patient/ask" element={<PatientAskPage />} />
            <Route path="/patient/appointments" element={<PatientAppointmentsPage />} />
            <Route path="/patient/reports" element={<PatientReportsPage />} />
            <Route path="/patient/alerts" element={<PatientAlertsPage />} />
            <Route path="/patient/family" element={<PatientFamilyPage />} />
            <Route path="/patient/more" element={<MorePage />} />
            <Route path="/patient/sharing" element={<PatientSharingPage />} />
            <Route path="/patient/trends" element={<PatientTrendsPage />} />
            <Route path="/patient/profile" element={<PatientProfileEditPage />} />
            <Route path="/patient/privacy" element={<PrivacyPage />} />
            <Route path="/patient/help" element={<HelpPage />} />
          </Route>
        </Route>

        {/* Doctor */}
        <Route element={<ProtectedRoute allowedRoles={['DOCTOR']} />}>
          <Route element={<AppShell />}>
            <Route path="/doctor" element={<DoctorDashboardPage />} />
            <Route path="/doctor/chamber" element={<DoctorChamberPage />} />
            <Route path="/doctor/prescriptions" element={<DoctorPrescriptionsPage />} />
            <Route path="/doctor/more" element={<MorePage />} />
            <Route path="/doctor/patients" element={<DoctorPatientsPage />} />
            <Route path="/doctor/lab-results" element={<DoctorLabResultsPage />} />
            <Route path="/doctor/patients/:patientId" element={<DoctorPatientHistoryPage />} />
            <Route path="/doctor/privacy" element={<PrivacyPage />} />
            <Route path="/doctor/help" element={<HelpPage />} />
          </Route>
        </Route>

        {/* Clinic assistant */}
        <Route element={<ProtectedRoute allowedRoles={['ASSISTANT', 'ADMIN']} />}>
          <Route element={<AppShell />}>
            <Route path="/assistant" element={<AssistantDeskPage />} />
            <Route path="/assistant/more" element={<MorePage />} />
            <Route path="/assistant/appointments" element={<AssistantAppointmentsPage />} />
            <Route path="/assistant/patients" element={<AssistantPatientsPage />} />
            <Route path="/assistant/privacy" element={<PrivacyPage />} />
            <Route path="/assistant/help" element={<HelpPage />} />
          </Route>
        </Route>

        {/* Root: each role's home */}
        <Route
          path="/"
          element={<Navigate to={isAuthenticated && user ? HOME[user.role] || '/login' : '/login'} replace />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};
