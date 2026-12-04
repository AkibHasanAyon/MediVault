import React, { useState } from 'react';
import { UsersRound, Plus, Pencil, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { EmptyState, ErrorRetry } from '../../components/common/States';
import { familyApi, FamilyMember, FamilyMemberInput } from '../../api/family';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';

const RELATIONSHIPS: Array<[FamilyMember['relationship'], string]> = [
  ['CHILD', 'Child'],
  ['PARENT', 'Parent'],
  ['SPOUSE', 'Spouse'],
  ['SIBLING', 'Sibling'],
  ['OTHER', 'Other'],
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
    setForm(m === 'new' ? EMPTY : { ...m, known_allergies: m.known_allergies === 'None reported' ? '' : m.known_allergies });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { ...form, date_of_birth: form.date_of_birth || null, known_allergies: form.known_allergies?.trim() || 'None reported' };
    try {
      if (editing === 'new') {
        await familyApi.create(body);
        showToast(`${form.full_name} added.`);
      } else if (editing) {
        await familyApi.update(editing.id, body);
        showToast('Profile updated.');
      }
      setEditing(null);
      await reload();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save this profile.'));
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
      showToast(`${removing.full_name}'s profile removed.`);
      setRemoving(null);
      await reload();
    } catch (err: any) {
      const linked = err?.response?.data?.linked_records as Record<string, number> | undefined;
      setRemoveError(
        linked
          ? `${getApiErrorMessage(err)}\nStill linked: ${Object.entries(linked)
              .map(([k, n]) => `${n} ${k.toLowerCase()}`)
              .join(', ')}.`
          : getApiErrorMessage(err, 'Could not remove this profile.'),
      );
    }
  };

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page-title text-slate-900 flex items-center gap-2">
          <UsersRound className="w-6 h-6 text-medivault-primary" /> Family
        </h1>
        <button
          onClick={() => openForm('new')}
          disabled={members.length >= MAX_MEMBERS}
          className="flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-50"
        >
          <Plus className="w-4 h-4" /> Add family member
        </button>
      </div>
      <p className="text-secondary text-slate-600">
        Manage health records for people you care for. Each profile has its own readings, medicines, records and QR passes
        — a pass never shares more than one person. Up to {MAX_MEMBERS} profiles.
      </p>

      {members.length === 0 ? (
        <EmptyState icon={<UsersRound className="w-5 h-5" />} title="No family profiles yet" description="Add a child, parent or spouse to keep their records separate from yours." />
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {members.map((m) => (
            <li key={m.id} className="bg-white rounded-card border border-slate-200 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-card-title text-slate-900">{m.full_name}</p>
                  <p className="text-caption text-slate-500">
                    {m.relationship.charAt(0) + m.relationship.slice(1).toLowerCase()}
                    {age(m.date_of_birth) != null ? ` · ${age(m.date_of_birth)} years` : ''} · {m.gender.toLowerCase()}
                    {m.blood_group !== 'UNKNOWN' ? ` · ${m.blood_group}` : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openForm(m)} aria-label={`Edit ${m.full_name}`} className="p-2 rounded-lg hover:bg-slate-100 text-slate-600">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      setRemoveError(null);
                      setRemoving(m);
                    }}
                    aria-label={`Remove ${m.full_name}`}
                    className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-caption text-slate-600">Allergies: {m.known_allergies || 'None reported'}</p>
              <button
                onClick={() => setActive(m.id)}
                disabled={activeId === m.id}
                className="text-label text-medivault-primaryDark hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {activeId === m.id ? 'Currently viewing' : `View ${m.full_name.split(' ')[0]}'s health`}
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal isOpen={!!editing} onClose={() => !saving && setEditing(null)} title={editing === 'new' ? 'Add family member' : 'Edit profile'}>
        <form onSubmit={save} className="space-y-3 text-sm">
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">Full name</span>
            <input required value={form.full_name || ''} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">Relationship</span>
              <select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value as FamilyMember['relationship'] })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                {RELATIONSHIPS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">Date of birth</span>
              <input type="date" value={form.date_of_birth || ''} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value || null })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">Gender</span>
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as FamilyMember['gender'] })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">Blood group</span>
              <select value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl">
                {BLOOD.map((b) => (
                  <option key={b} value={b}>
                    {b === 'UNKNOWN' ? 'Unknown' : b}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">Known allergies</span>
            <input value={form.known_allergies || ''} placeholder="e.g. Penicillin — leave empty if none" onChange={(e) => setForm({ ...form, known_allergies: e.target.value })} className="w-full p-2.5 border border-slate-300 rounded-xl" />
          </label>
          {error && <ErrorRetry message={error} />}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!removing}
        title={`Remove ${removing?.full_name}'s profile?`}
        confirmLabel="Remove profile"
        tone="danger"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      >
        <p>Only a profile with no health records can be removed, so nothing is moved into your own records.</p>
        {removeError && <p className="mt-3 text-secondary text-rose-800 whitespace-pre-line">{removeError}</p>}
      </ConfirmDialog>
    </main>
  );
};
