import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { familyApi, FamilyMember } from '../api/family';
import { setActiveFamilyMemberId } from '../api/profile';
import { useAuth } from './AuthContext';

interface ActiveProfileContextType {
  members: FamilyMember[];
  /** null = the account holder. */
  activeId: string | null;
  activeMember: FamilyMember | null;
  setActive: (id: string | null) => void;
  reload: () => Promise<void>;
}

const ActiveProfileContext = createContext<ActiveProfileContextType | undefined>(undefined);
const storageKey = (userId: string) => `medivault_active_profile_${userId}`;

/** Which person a patient is viewing — themselves or a family profile (PRD FAM-1..5). */
export const ActiveProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const isPatient = user?.role === 'PATIENT';
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [activeId, setActiveIdState] = useState<string | null>(() => {
    if (!user || user.role !== 'PATIENT') return null;
    try {
      const saved = localStorage.getItem(storageKey(user.id));
      setActiveFamilyMemberId(saved || null); // before any page fetches
      return saved || null;
    } catch {
      return null;
    }
  });

  const setActive = useCallback(
    (id: string | null) => {
      setActiveFamilyMemberId(id); // synchronously, so remounted pages fetch for the new person
      setActiveIdState(id);
      if (user) {
        try {
          if (id) localStorage.setItem(storageKey(user.id), id);
          else localStorage.removeItem(storageKey(user.id));
        } catch {
          /* storage unavailable */
        }
      }
    },
    [user],
  );

  const reload = useCallback(async () => {
    if (!isPatient) return;
    try {
      const list = await familyApi.list();
      setMembers(list);
      // A remembered profile that no longer exists falls back to the account holder.
      setActiveIdState((cur) => {
        if (cur && !list.some((m) => m.id === cur)) {
          setActiveFamilyMemberId(null);
          return null;
        }
        return cur;
      });
    } catch {
      setMembers([]);
    }
  }, [isPatient]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Never carry a profile across accounts.
  useEffect(() => {
    if (!isPatient) setActiveFamilyMemberId(null);
  }, [isPatient]);

  const activeMember = members.find((m) => m.id === activeId) || null;
  return (
    <ActiveProfileContext.Provider value={{ members, activeId, activeMember, setActive, reload }}>
      {children}
    </ActiveProfileContext.Provider>
  );
};

export const useActiveProfile = () => {
  const ctx = useContext(ActiveProfileContext);
  if (!ctx) throw new Error('useActiveProfile must be used within an ActiveProfileProvider');
  return ctx;
};
