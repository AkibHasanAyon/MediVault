import React, { useState } from 'react';
import { UsersRound, Plus, Pencil, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { EmptyState, ErrorRetry } from '../../components/common/States';
import { familyApi, FamilyMember, FamilyMemberInput } from '../../api/family';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage, apiErrorInfo } from '../../utils/apiError';
import { t, msg } from '../../i18n';
import { displayAllergies, genderLabel, NONE_REPORTED } from '../../utils/labels';

const RELATIONSHIPS: Array<[FamilyMember['relationship'], string]> = [
  ['CHILD', msg('Child')],
  ['PARENT', msg('Parent')],
  ['SPOUSE', msg('Spouse')],
  ['SIBLING', msg('Sibling')],
  ['OTHER', msg('Other')],
];
const BLOOD = ['UNKNOWN', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MAX_MEMBERS = 8;

const age = (dob: string | null) => {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00`);
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) years -= 1;
  return years;
};

const EMPTY: Partial<FamilyMemberInput> = {
  full_name: '',
  relationship: 'CHILD',
  date_of_birth: null,
  gender: 'MALE',
  blood_group: 'UNKNOWN',
  known_allergies: '',
};

/** Family profiles (Designs P06–P06e): each person has separate readings, medicines, records and shares. */
export const PatientFamilyPage: React.FC = () => {
  const { members, reload, activeId, setActive } = useActiveProfile();
  const { showToast } = useToast();
  const [editing, setEditing] = useState<FamilyMember | 'new' | null>(null);
  const [form, setForm] = useState<Partial<FamilyMemberInput>>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FamilyMember | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const openForm = (m: FamilyMember | 'new') => {
    setEditing(m);
    setError(null);
    setForm(m === 'new' ? EMPTY : { ...m, known_allergies: m.known_allergies === NONE_REPORTED ? '' : m.known_allergies });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { ...form, date_of_birth: form.date_of_birth || null, known_allergies: form.known_allergies?.trim() || NONE_REPORTED };
    try {
      if (editing === 'new') {
        await familyApi.create(body);
        showToast(t('{0} added.', form.full_name));
      } else if (editing) {
        await familyApi.update(editing.id, body);
        showToast(t('Profile updated.'));
      }
      setEditing(null);
      await reload();
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not save this profile.')));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    setRemoveError(null);
    try {
      await familyApi.remove(removing.id);
      if (activeId === removing.id) setActive(null);
      showToast(t('{0}\'s profile removed.', removing.full_name));
      setRemoving(null);
      await reload();
    } catch (err) {
      const linked = apiErrorInfo(err).body.linked_records as Record<string, number> | undefined;
      setRemoveError(
        linked
          ? t('{0}\nStill linked: {1}.', getApiErrorMessage(err), Object.entries(linked)
              .map(([k, n]) => `${n} ${k.toLowerCase()}`)
              .join(', '))
          : getApiErrorMessage(err, t('Could not remove this profile.')),
      );
    }
  };

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page-title text-slate-900 flex items-center gap-2">
          <UsersRound className="w-6 h-6 text-medivault-primary" /> {t('Family')}
        </h1>
        <button
          onClick={() => openForm('new')}
          disabled={members.length >= MAX_MEMBERS}
          className="flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-50"
        >
          <Plus className="w-4 h-4" /> {t('Add family member')}
        </button>
      </div>
      <p className="text-secondary text-slate-600">
        {t('Manage health records for people you care for. Each profile has its own readings, medicines, records and QR passes — a pass never shares more than one person. Up to {0} profiles.', MAX_MEMBERS)}
      </p>

      {members.length === 0 ? (
        <EmptyState icon={<UsersRound className="w-5 h-5" />} title={t('No family profiles yet')} description={t('Add a child, parent or spouse to keep their records separate from yours.')} />
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {members.map((m) => (
            <li key={m.id} className="bg-white rounded-card border border-slate-200 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-card-title text-slate-900">{m.full_name}</p>
                  <p className="text-caption text-slate-500">
                    {t(RELATIONSHIPS.find(([v]) => v === m.relationship)?.[1] ?? m.relationship)}
                    {age(m.date_of_birth) != null ? t(' · {0} years', age(m.date_of_birth)) : ''} · {genderLabel(m.gender)}
                    {m.blood_group !== 'UNKNOWN' ? ` · ${m.blood_group}` : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openForm(m)} aria-label={t('Edit {0}', m.full_name)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-600">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      setRemoveError(null);
                      setRemoving(m);
                    }}
                    aria-label={t('Remove {0}', m.full_name)}
                    className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-caption text-slate-600">{t('Allergies: {0}', displayAllergies(m.known_allergies))}</p>
              <button
                onClick={() => setActive(m.id)}
                disabled={activeId === m.id}
                className="text-label text-medivault-primaryDark hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {activeId === m.id ? t('Currently viewing') : t('View {0}\'s health', m.full_name.split(' ')[0])}
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal isOpen={!!editing} onClose={() => !saving && setEditing(null)} title={editing === 'new' ? t('Add family member') : t('Edit profile')}>
        <form onSubmit={save} className="space-y-3 text-sm">
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('Full name')}</span>
            <input required value={form.full_name || ''} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Relationship')}</span>
              <select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value as FamilyMember['relationship'] })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                {RELATIONSHIPS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Date of birth')}</span>
              <input type="date" value={form.date_of_birth || ''} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value || null })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Gender')}</span>
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as FamilyMember['gender'] })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                <option value="MALE">{t('Male')}</option>
                <option value="FEMALE">{t('Female')}</option>
                <option value="OTHER">{t('Other')}</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Blood group')}</span>
              <select value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                {BLOOD.map((b) => (
                  <option key={b} value={b}>
                    {b === 'UNKNOWN' ? t('Unknown') : b}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('Known allergies')}</span>
            <input value={form.known_allergies || ''} placeholder={t('e.g. Penicillin — leave empty if none')} onChange={(e) => setForm({ ...form, known_allergies: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
          </label>
          {error && <ErrorRetry message={error} />}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700">
              {t('Cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-50">
              {saving ? t('Saving…') : t('Save')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!removing}
        title={t('Remove {0}\'s profile?', removing?.full_name)}
        confirmLabel={t('Remove profile')}
        tone="danger"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      >
        <p>{t('Only a profile with no health records can be removed, so nothing is moved into your own records.')}</p>
        {removeError && <p className="mt-3 text-secondary text-rose-800 whitespace-pre-line">{removeError}</p>}
      </ConfirmDialog>
    </main>
  );
};
