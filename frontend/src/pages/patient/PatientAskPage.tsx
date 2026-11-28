import React from 'react';
import { AskAiDrawer } from '../../components/patient/AskAiDrawer';

/** Patient Ask AI (Designs P26–P27): questions answered from the patient's own records. */
export const PatientAskPage: React.FC = () => (
  <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
    <AskAiDrawer isOpen onClose={() => undefined} variant="page" />
  </main>
);
