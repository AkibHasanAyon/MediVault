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
import { DoctorChamberPage } from '../pages/doctor/DoctorChamberPage';
import { DoctorPrescriptionsPage } from '../pages/doctor/DoctorPrescriptionsPage';
import { AssistantDeskPage } from '../pages/assistant/AssistantDeskPage';
import { MorePage } from '../pages/common/MorePage';
import { WaitingRoomTvPage } from '../pages/display/WaitingRoomTvPage';
import { UnauthorizedPage } from '../pages/common/UnauthorizedPage';

const HOME: Record<string, string> = { PATIENT: '/patient', DOCTOR: '/doctor', ASSISTANT: '/assistant', ADMIN: '/assistant' };

export const AppRoutes: React.FC = () => {
  const { user, isAuthenticated } = useAuth();

  return (
    <Routes>
      {/* Public */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/display/:clinicId" element={<WaitingRoomTvPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />

      {/* Patient */}
      <Route element={<ProtectedRoute allowedRoles={['PATIENT']} />}>
        <Route element={<AppShell />}>
          <Route path="/patient" element={<PatientHomePage />} />
          <Route path="/patient/records" element={<PatientRecordsPage />} />
          <Route path="/patient/medications" element={<PatientMedicationsPage />} />
          <Route path="/patient/ask" element={<PatientAskPage />} />
          <Route path="/patient/more" element={<MorePage />} />
        </Route>
      </Route>

      {/* Doctor */}
      <Route element={<ProtectedRoute allowedRoles={['DOCTOR']} />}>
        <Route element={<AppShell />}>
          <Route path="/doctor" element={<DoctorChamberPage />} />
          <Route path="/doctor/prescriptions" element={<DoctorPrescriptionsPage />} />
          <Route path="/doctor/more" element={<MorePage />} />
        </Route>
      </Route>

      {/* Clinic assistant */}
      <Route element={<ProtectedRoute allowedRoles={['ASSISTANT', 'ADMIN']} />}>
        <Route element={<AppShell />}>
          <Route path="/assistant" element={<AssistantDeskPage />} />
          <Route path="/assistant/more" element={<MorePage />} />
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
