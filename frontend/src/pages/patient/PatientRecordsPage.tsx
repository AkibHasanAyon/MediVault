import React, { useCallback, useEffect, useState } from 'react';
import { DocumentVault } from '../../components/patient/DocumentVault';
import { PatientLabOrders } from '../../components/patient/PatientLabOrders';
import { ErrorRetry, LoadingBlock } from '../../components/common/States';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

/** Patient Records (Designs P12–P19): upload, processing, review and the document list. */
export const PatientRecordsPage: React.FC = () => {
  const [documents, setDocuments] = useState<MedicalDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    try {
      setDocuments(await documentsApi.getTimeline());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your records could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const retry = async () => {
    setRetrying(true);
    await load();
    setRetrying(false);
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-4">
      {error && <ErrorRetry message={error} onRetry={retry} retrying={retrying} />}
      {documents && <PatientLabOrders documents={documents} />}
      {documents === null && !error ? <LoadingBlock label={t('Loading your records…')} /> : <DocumentVault documents={documents || []} onRefresh={load} />}
    </main>
  );
};
