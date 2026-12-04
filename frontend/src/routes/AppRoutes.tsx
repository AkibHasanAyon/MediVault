import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ProtectedRoute } from './ProtectedRoute';
import { AppShell } from '../components/common/AppShell';
import { LoginPage } from '../pages/auth/LoginPage';
import { PatientHomePage } from '../pages/patient/PatientHomePage';
import { PatientRecordsPage } from '../pages/patient/PatientRecordsPage';
import { PatientMedicationsPage } from '../pages/patient/PatientMedicationsPage';
import { PatientAskPage } from '../pages/patient/PatientAskPage';
import { PatientAppointmentsPage } from '../pages/patient/PatientAppointmentsPage';
import { PatientReportsPage } from '../pages/patient/PatientReportsPage';
import { PatientAlertsPage } from '../pages/patient/PatientAlertsPage';
import { PatientFamilyPage } from '../pages/patient/PatientFamilyPage';
import { PatientMedicationDetailPage } from '../pages/patient/PatientMedicationDetailPage';
import { PatientRecordDetailPage } from '../pages/patient/PatientRecordDetailPage';
import { PatientTimelinePage } from '../pages/patient/PatientTimelinePage';
import { PatientSharingPage } from '../pages/patient/PatientSharingPage';
import { PatientTrendsPage } from '../pages/patient/PatientTrendsPage';
import { PatientProfileEditPage } from '../pages/patient/PatientProfileEditPage';
import { PrivacyPage } from '../pages/common/PrivacyPage';
import { HelpPage } from '../pages/common/HelpPage';
import { DoctorPatientsPage, DoctorPatientHistoryPage } from '../pages/doctor/DoctorPatientsPage';
import { DoctorLabResultsPage } from '../pages/doctor/DoctorLabResultsPage';
import { AssistantAppointmentsPage, AssistantPatientsPage } from '../pages/assistant/AssistantRegistryPages';
import { DoctorChamberPage } from '../pages/doctor/DoctorChamberPage';
import { DoctorDashboardPage } from '../pages/doctor/DoctorDashboardPage';
import { DoctorPrescriptionsPage } from '../pages/doctor/DoctorPrescriptionsPage';
import { AssistantDeskPage } from '../pages/assistant/AssistantDeskPage';
import { MorePage } from '../pages/common/MorePage';
import { WaitingRoomTvPage } from '../pages/display/WaitingRoomTvPage';
import { UnauthorizedPage } from '../pages/common/UnauthorizedPage';
import { TermsPage } from '../pages/common/TermsPage';

const HOME: Record<string, string> = { PATIENT: '/patient', DOCTOR: '/doctor', ASSISTANT: '/assistant', ADMIN: '/assistant' };

export const AppRoutes: React.FC = () => {
  const { user, isAuthenticated } = useAuth();

  return (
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
  );
};
