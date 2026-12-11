import React, { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { fetchDocumentBlob } from '../../api/documents';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

/**
 * Inline view of a record's original file (design P18 "Original"). The file is fetched with the
 * user's token — originals are never public links — and shown from a local blob URL.
 */
export const DocumentPreview: React.FC<{ fileUrl?: string | null; title: string; className?: string }> = ({ fileUrl, title, className = '' }) => {
  const [blob, setBlob] = useState<{ url: string; type: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fileUrl) return;
    let url: string | null = null;
    let cancelled = false;
    setBlob(null);
    setError(null);
    fetchDocumentBlob(fileUrl)
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setBlob({ url, type: b.type });
      })
      .catch((err) => !cancelled && setError(getApiErrorMessage(err, t('The original file could not be loaded.'))));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fileUrl]);

  if (!fileUrl) return <p className="text-secondary text-slate-600">{t('No original file is stored for this record.')}</p>;
  if (error) return <p className="text-secondary text-rose-700" role="alert">{error}</p>;
  if (!blob) return <div className={`animate-pulse bg-slate-100 rounded-xl min-h-[320px] ${className}`} aria-label={t('Loading original')} />;

  const isImage = blob.type.startsWith('image/');
  const safeName = title.replace(/[^\w\- ]+/g, '').trim() || 'record';
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
        {isImage ? (
          <img src={blob.url} alt={t('Original of {0}', title)} className="w-full h-auto max-h-[75vh] object-contain bg-white" />
        ) : (
          <iframe src={blob.url} title={t('Original of {0}', title)} className="w-full h-[70vh] bg-white" />
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <a href={blob.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
          <ExternalLink className="w-4 h-4" /> {t('Open in a new tab')}
        </a>
        <a
          href={blob.url}
          download={`${safeName}${isImage ? '' : '.pdf'}`}
          className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline"
        >
          <Download className="w-4 h-4" /> {t('Download')}
        </a>
      </div>
    </div>
  );
};
