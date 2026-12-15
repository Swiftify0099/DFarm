import { create } from 'zustand';

export type CustomerLocale = 'en' | 'mr';

interface CustomerLanguageState {
  locale: CustomerLocale;
  setLocale: (locale: CustomerLocale) => void;
  toggleLocale: () => void;
}

export const useCustomerLanguageStore = create<CustomerLanguageState>((set) => ({
  locale: 'en',
  setLocale: (locale) => set({ locale }),
  toggleLocale: () => set((s) => ({ locale: s.locale === 'en' ? 'mr' : 'en' })),
}));

const MESSAGES: Record<string, { en: string; mr: string }> = {
  khataTitle: { en: 'Customer Khata', mr: 'शेतकरी खाते (खतावणी)' },
  khataSubtitle: { en: 'Official Milk Ledger, Advances & Bonus', mr: 'अधिकृत दुग्ध खाते, उचल व बोनस' },
  tabEntries: { en: 'Khata Entries', mr: 'खाते नोंदी' },
  tabAdvances: { en: 'Advances', mr: 'उचल / आगाऊ' },
  tabBonus: { en: 'Annual Bonus', mr: 'वार्षिक बोनस' },
  requestAdvance: { en: 'Request Advance', mr: 'नवीन उचल मागणी' },
  noAdvancesTitle: { en: 'No Advances Recorded', mr: 'कोणतीही उचल नोंद नाही' },
  noAdvancesDesc: {
    en: 'You have no active or historical dairy advances yet. Tap "Request Advance" to submit a request for dairy review.',
    mr: 'तुमची कोणतीही सक्रिय किंवा मागील उचल नाही. नवीन मागणीसाठी "नवीन उचल मागणी" दाबा.',
  },
  noBonusTitle: { en: 'No Annual Bonus Statements', mr: 'वार्षिक बोनस विवरण नाही' },
  noBonusDesc: {
    en: 'Approved and posted annual bonus statements from your dairy will appear here.',
    mr: 'डेअरीने मंजूर केलेला व खात्यात जमा झालेला वार्षिक बोनस येथे दिसेल.',
  },
  profileTitle: { en: 'Account & Biometrics', mr: 'खाते व बायोमेट्रिक' },
  profileSubtitle: { en: 'Farmer Profile, Support & Settings', mr: 'शेतकरी प्रोफाइल, मदत व सेटिंग्ज' },
  supportHeading: { en: 'Dairy Helpdesk & Support', mr: 'डेअरी मदत कक्ष व तक्रार निवारण' },
  createTicket: { en: 'Raise Support Ticket', mr: 'तक्रार / मदत नोंदवा' },
  viewFaq: { en: 'FAQ & Knowledge Base', mr: 'नेहमीचे प्रश्न (FAQ)' },
  languageLabel: { en: 'Language / भाषा', mr: 'भाषा / Language' },
};

export function useCustomerTranslation() {
  const locale = useCustomerLanguageStore((s) => s.locale);
  const setLocale = useCustomerLanguageStore((s) => s.setLocale);
  const toggleLocale = useCustomerLanguageStore((s) => s.toggleLocale);

  const t = (key: keyof typeof MESSAGES): string => {
    const row = MESSAGES[key];
    if (!row) return String(key);
    return row[locale] || row.en;
  };

  return { locale, setLocale, toggleLocale, t };
}
