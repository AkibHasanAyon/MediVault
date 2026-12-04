import React, { useState } from 'react';
import { Settings, Copy } from 'lucide-react';
import { authApi } from '../../api/auth';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';

/** Assistant settings (Design A09): desk label, waiting-room TV link, and the clinic's chambers. */
export const DeskSettings: React.FC = () => {
  const { user, updateUser } = useAuth();
  const { showToast } = useToast();
  const [label, setLabel] = useState(user?.desk_serial || '');
  const [saving, setSaving] = useState(false);
  const tvUrl = user?.clinic_id ? `${window.location.origin}/display/${user.clinic_id}` : '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const profile = await authApi.updateProfile({ desk_serial: label.trim() });
      updateUser({ ...user!, ...profile });
      showToast('Desk name saved.');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'The desk name could not be saved.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tvUrl);
      showToast('TV link copied.');
    } catch {
      showToast('Copy failed — select the link and copy it.', 'error');
    }
  };

  return (
    <section className="bg-white rounded-card border border-slate-200 p-5 space-y-4" aria-labelledby="desk-h">
      <h2 id="desk-h" className="text-card-title text-slate-900 flex items-center gap-2">
        <Settings className="w-5 h-5 text-medivault-primary" /> Desk settings
      </h2>
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="text-caption text-slate-600">Desk name (shown with tokens you issue)</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={50} className="block w-56 px-3 min-h-touch border border-slate-300 rounded-xl text-body" />
        </label>
        <button
          type="submit"
          disabled={saving || !label.trim() || label.trim() === user?.desk_serial}
          className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>
      {tvUrl && (
        <div>
          <span className="block text-caption text-slate-600">Waiting-room TV link (open it on the TV browser)</span>
          <div className="flex flex-wrap items-center gap-2">
            <code className="text-secondary bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 break-all">{tvUrl}</code>
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
              <Copy className="w-4 h-4" /> Copy
            </button>
          </div>
        </div>
      )}
      <div>
        <h3 className="text-label text-slate-800 mb-1">Doctors at {user?.clinic_name || 'this clinic'}</h3>
        {(user?.clinic_doctors || []).length === 0 ? (
          <p className="text-secondary text-slate-500">No doctors are linked to this clinic yet. Ask a MediVault administrator.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {(user?.clinic_doctors || []).map((dr) => (
              <li key={dr.doctor_profile_id} className="py-2 text-secondary">
                <span className="font-semibold text-slate-900">{dr.name}</span>
                {dr.specialty ? ` · ${dr.specialty}` : ''}
                {dr.chamber_number ? ` · chamber ${dr.chamber_number}` : ''}
                <span className="block text-caption text-slate-500">
                  {[dr.session_days, dr.session_hours].filter(Boolean).join(' · ') || 'Hours not set'}
                  {dr.is_verified ? '' : ' · BM&DC verification pending (tokens cannot be issued)'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-caption text-slate-500 mt-1">Chamber hours and doctors are changed by a MediVault administrator.</p>
      </div>
    </section>
  );
}
