import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { apiClient } from '../api/client';

type Language = 'en' | 'bn';

interface LanguageContextType {
  language: Language;
  toggleLanguage: () => void;
  setLanguage: (lang: Language) => void;
  t: (key: string, defaultText?: string) => string;
}

const translations: Record<string, Record<Language, string>> = {
  // Navigation & Common
  app_name: { en: 'MediVault', bn: 'মেডিভল্ট' },
  dashboard: { en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
  patient_portal: { en: 'Patient Portal', bn: 'রোগী পোর্টাল' },
  doctor_chamber: { en: 'Doctor Chamber Desk', bn: 'ডাক্তার চেম্বার ডেস্ক' },
  assistant_desk: { en: 'Assistant Queue Desk', bn: 'সহকারী সিরিয়াল ডেস্ক' },
  waiting_room_display: { en: 'Waiting Room Display', bn: 'ওয়েটিং রুম টিভি ডিসপ্লে' },
  logout: { en: 'Log Out', bn: 'লগ আউট' },
  login: { en: 'Sign In', bn: 'সাইন ইন' },
  phone_number: { en: 'Phone Number', bn: 'মোবাইল নম্বর' },
  verify_otp: { en: 'Verify OTP', bn: 'ওটিপি যাচাই করুন' },

  // Vitals & Health
  vitals: { en: 'Vitals & Health Logs', bn: 'স্বাস্থ্য পরিমাপ ও লক্ষণ' },
  blood_glucose: { en: 'Blood Glucose', bn: 'রক্তের গ্লুকোজ' },
  blood_pressure: { en: 'Blood Pressure', bn: 'রক্তচাপ (BP)' },
  weight_bmi: { en: 'Weight & BMI', bn: 'ওজন ও বিএমআই' },
  fasting: { en: 'Fasting', bn: 'খালি পেটে (Fasting)' },
  post_meal: { en: 'Post Meal (2h)', bn: 'খাওয়ার ২ ঘণ্টা পর' },
  danger_alert: { en: 'Danger Alert', bn: 'বিপদ সতর্কতা' },

  // Documents
  medical_records: { en: 'Medical Vault', bn: 'মেডিকেল ভল্ট ও প্রেসক্রিপশন' },
  upload_document: { en: 'Upload Record / Rx', bn: 'প্রেসক্রিপশন / রিপোর্ট আপলোড' },
  ask_ai: { en: 'Ask AI Clinical Assistant', bn: 'এআই সহকারীকে জিজ্ঞাসা করুন' },
  share_qr: { en: 'Consultation QR', bn: 'পরামর্শ কিউআর কোড' },

  // Medications
  medication_tracker: { en: 'Medication Schedule', bn: 'ঔষধের সময়সূচী' },
  today_doses: { en: "Today's Doses", bn: 'আজকের ঔষধ' },
  mark_taken: { en: 'Taken', bn: 'খেয়েছি' },
  mark_skip: { en: 'Skip', bn: 'বাদ' },
  adherence: { en: 'Adherence', bn: 'নিয়মানুবর্তিতা' },

  // Queue & Chamber
  chamber_queue: { en: 'Chamber Queue', bn: 'চেম্বার সিরিয়াল' },
  call_next: { en: 'Call Next Patient', bn: 'পরবর্তী রোগীকে ডাকুন' },
  start_consultation: { en: 'Start Consultation', bn: 'পরামর্শ শুরু করুন' },
  finish_consultation: { en: 'Finish Consultation', bn: 'পরামর্শ সমাপ্ত' },
  skip_patient: { en: 'Skip / Absent', bn: 'অনুপস্থিত / পরে' },
  current_patient: { en: 'Current Patient in Chamber', bn: 'বর্তমানে চেম্বারে উপস্থিত' },
  waiting_in_lobby: { en: 'Waiting in Lobby', bn: 'লবিতে অপেক্ষমাণ' },
  assign_token: { en: 'Issue Serial Token', bn: 'নতুন সিরিয়াল দিন' },
  daily_summary: { en: 'Daily Summary', bn: 'দৈনিক সারসংক্ষেপ' },

  // App shell navigation (per role)
  nav_home: { en: 'Home', bn: 'হোম' },
  nav_records: { en: 'Records', bn: 'রেকর্ড' },
  nav_medications: { en: 'Medications', bn: 'ঔষধ' },
  nav_ask_ai: { en: 'Ask AI', bn: 'এআই-কে জিজ্ঞাসা' },
  nav_more: { en: 'More', bn: 'আরও' },
  nav_dashboard: { en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
  nav_appointments: { en: 'Appointments', bn: 'অ্যাপয়েন্টমেন্ট' },
  nav_reports: { en: 'Reports', bn: 'রিপোর্ট' },
  nav_queue: { en: 'Chamber', bn: 'চেম্বার' },
  nav_prescriptions: { en: 'Prescriptions', bn: 'প্রেসক্রিপশন' },
  nav_desk: { en: 'Queue desk', bn: 'সিরিয়াল ডেস্ক' },
  nav_tv: { en: 'TV display', bn: 'টিভি ডিসপ্লে' },
  nav_patients: { en: 'Patients', bn: 'রোগী' },
  nav_lab_results: { en: 'Lab results', bn: 'ল্যাব রিপোর্ট' },
  main_navigation: { en: 'Main navigation', bn: 'প্রধান নেভিগেশন' },
  offline_banner: {
    en: 'You are offline. Changes will not be saved until your connection returns.',
    bn: 'আপনি অফলাইনে আছেন। সংযোগ ফিরে না আসা পর্যন্ত পরিবর্তন সংরক্ষণ হবে না।',
  },

  // More / settings
  more_title: { en: 'Account & settings', bn: 'অ্যাকাউন্ট ও সেটিংস' },
  profile: { en: 'Profile', bn: 'প্রোফাইল' },
  language_label: { en: 'Language', bn: 'ভাষা' },
  language_help: {
    en: 'Menus and labels. Your records keep their original wording.',
    bn: 'মেনু ও লেবেল। আপনার রেকর্ড মূল ভাষাতেই থাকবে।',
  },
  active_sharing: { en: 'Active sharing', bn: 'চলমান শেয়ারিং' },
  no_active_shares: { en: 'No doctor currently has access to your records.', bn: 'বর্তমানে কোনো ডাক্তার আপনার রেকর্ড দেখতে পারছেন না।' },
  emergency_note: {
    en: 'MediVault is not an emergency service. If symptoms are severe, seek urgent help — in Bangladesh call 999.',
    bn: 'মেডিভল্ট জরুরি সেবা নয়। উপসর্গ গুরুতর হলে দ্রুত সাহায্য নিন — বাংলাদেশে ৯৯৯-এ কল করুন।',
  },
  logout_title: { en: 'Log out of MediVault?', bn: 'মেডিভল্ট থেকে লগ আউট করবেন?' },
  logout_body: { en: 'This closes your workspace on this device.', bn: 'এই ডিভাইসে আপনার ওয়ার্কস্পেস বন্ধ হবে।' },
  stay_signed_in: { en: 'Stay signed in', bn: 'সাইন ইন থাকুন' },
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      return (localStorage.getItem('medivault_lang') as Language) || 'en';
    } catch {
      return 'en';
    }
  });

  // Persist locally and tell assistive tech / the browser which language the page is in.
  useEffect(() => {
    try {
      localStorage.setItem('medivault_lang', language);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.lang = language;
  }, [language]);

  // The device's choice wins. The account's preferred_language is only *written* (below), not
  // adopted on sign-in yet: new accounts default to 'bn' server-side while most screens are still
  // English-only, which would give a half-translated UI. Adopt it once T10.26 is complete.

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    if (user && lang !== language) {
      // Best effort: the local choice applies immediately even if saving fails.
      apiClient.patch('/auth/profile/', { preferred_language: lang }).catch(() => undefined);
    }
  };

  const toggleLanguage = () => setLanguage(language === 'en' ? 'bn' : 'en');

  const t = (key: string, defaultText?: string): string => {
    if (translations[key] && translations[key][language]) {
      return translations[key][language];
    }
    return defaultText || key;
  };

  return (
    <LanguageContext.Provider value={{ language, toggleLanguage, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

