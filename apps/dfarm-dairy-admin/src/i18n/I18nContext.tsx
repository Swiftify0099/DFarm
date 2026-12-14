import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'

export type SupportedLanguage = 'en' | 'mr'

const STORAGE_KEY = 'dfarm_unified_lang'

const TRANSLATIONS: Record<SupportedLanguage, Record<string, string>> = {
  en: {
    'app.title': 'DFarm Dairy Operations',
    'app.subtitle': 'Unified Multi-Role Dairy Operations & Farmer Portal',
    'nav.overview': 'Overview',
    'nav.dailyOps': 'Daily Dairy Operations',
    'nav.ratesAccounting': 'Rates, Sales & Accounting',
    'nav.governance': 'Governance, Hardware & Support',
    'nav.farmerWorkspace': 'Farmer Self-Service',
    'nav.dashboard': 'Dashboard',
    'nav.liveCollection': 'Live Collection Desk',
    'nav.collections': 'Milk Collection Register',
    'nav.sessions': 'Shift Sessions',
    'nav.milkSales': 'Milk Sales & Bulk Dispatch',
    'nav.advances': 'Advances & Loans',
    'nav.bonus': 'Annual Bonus & Incentives',
    'nav.billing': 'Milk Bills & Statements',
    'nav.payments': 'Payment Register',
    'nav.ledger': 'Customer Ledger / Khata',
    'nav.cashBook': 'Cash & Bank Book',
    'nav.feed': 'Feed & Stock Inventory',
    'nav.rateCharts': 'Rate Charts (FAT / SNF / CLR)',
    'nav.customers': 'Farmer Directory',
    'nav.approvals': 'Pending Approvals',
    'nav.biometrics': 'Face Biometrics',
    'nav.rfid': 'RFID Cards',
    'nav.devices': 'Devices & Hardware',
    'nav.reports': 'Reports Hub',
    'nav.staff': 'Staff & Permissions',
    'nav.audit': 'Audit Trail',
    'nav.profile': 'Dairy Profile & Settings',
    'nav.support': 'Support & Helpdesk',
    'nav.farmerHome': 'Farmer Home',
    'nav.farmerCollections': 'My Milk Diary',
    'nav.farmerLedger': 'My Khata & Advances',
    'nav.farmerBills': 'My Bills & Payouts',
    'nav.farmerBonus': 'My Annual Bonus',
    'login.staffTab': 'Dairy Staff / Admin',
    'login.farmerTab': 'Farmer / Milk Producer',
    'login.mobileLabel': 'Registered Mobile Number',
    'login.sendOtp': 'Send Verification OTP',
    'login.verifyOtp': 'Verify OTP & Sign In',
    'common.printPdf': 'Print / Download PDF',
    'common.exportCsv': 'Export CSV',
    'common.signOut': 'Sign Out',
  },
  mr: {
    'app.title': 'डीफार्म डेअरी ऑपरेशन्स',
    'app.subtitle': 'एकत्रित डेअरी व्यवस्थापन व शेतकरी पोर्टल',
    'nav.overview': 'सारांश',
    'nav.dailyOps': 'दैनिक डेअरी कामकाज',
    'nav.ratesAccounting': 'दर, विक्री व हिशोब',
    'nav.governance': 'प्रशासन, यंत्रसामग्री व मदत',
    'nav.farmerWorkspace': 'शेतकरी खाते पोर्टल',
    'nav.dashboard': 'मुख्य डॅशबोर्ड',
    'nav.liveCollection': 'थेट दूध संकलन केंद्र',
    'nav.collections': 'दूध संकलन नोंदवही',
    'nav.sessions': 'सत्र व शिफ्ट व्यवस्थापन',
    'nav.milkSales': 'दूध विक्री व बल्क डिस्पॅच',
    'nav.advances': 'उचल व कर्ज व्यवस्थापन',
    'nav.bonus': 'वार्षिक बोनस व प्रोत्साहन',
    'nav.billing': 'दूध बिले व स्टेटमेंट',
    'nav.payments': 'पेमेंट रजिस्टर',
    'nav.ledger': 'शेतकरी खातेवही (खतावणी)',
    'nav.cashBook': 'रोख व बँक वही',
    'nav.feed': 'पशुखाद्य व साठा नियंत्रण',
    'nav.rateCharts': 'दूध दर तक्ता (FAT / SNF / CLR)',
    'nav.customers': 'शेतकरी यादी',
    'nav.approvals': 'प्रलंबित मंजुरी',
    'nav.biometrics': 'चेहरा ओळख नोंदणी',
    'nav.rfid': 'RFID कार्ड व्यवस्थापन',
    'nav.devices': 'मशीन व हार्डवेअर स्थिती',
    'nav.reports': 'संपूर्ण अहवाल केंद्र',
    'nav.staff': 'कर्मचारी व अधिकार',
    'nav.audit': 'ऑडिट लॉग नोंद',
    'nav.profile': 'डेअरी प्रोफाइल व सेटिंग्ज',
    'nav.support': 'मदत व तक्रार निवारण',
    'nav.farmerHome': 'शेतकरी मुख्य पान',
    'nav.farmerCollections': 'माझी दूध संकलन नोंद',
    'nav.farmerLedger': 'माझे खाते व उचल',
    'nav.farmerBills': 'माझी बिले व पेमेंट',
    'nav.farmerBonus': 'माझा वार्षिक बोनस',
    'login.staffTab': 'डेअरी कर्मचारी / मालक',
    'login.farmerTab': 'शेतकरी / दूध उत्पादक',
    'login.mobileLabel': 'नोंदणीकृत मोबाईल क्रमांक',
    'login.sendOtp': 'OTP पाठवा',
    'login.verifyOtp': 'OTP तपासा व प्रवेश करा',
    'common.printPdf': 'प्रिंट / PDF डाउनलोड',
    'common.exportCsv': 'CSV डाउनलोड',
    'common.signOut': 'बाहेर पडा (Sign Out)',
  },
}

interface I18nContextValue {
  lang: SupportedLanguage
  setLang: (next: SupportedLanguage) => void
  t: (key: string, fallback?: string) => string
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined)

function getInitialLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'mr' || saved === 'en') return saved
  } catch {
    // Ignore storage unavailability in SSR/tests
  }
  return 'en'
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<SupportedLanguage>(getInitialLanguage)

  const setLang = useCallback((next: SupportedLanguage) => {
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {}
  }, [])

  const t = useCallback(
    (key: string, fallback?: string): string => {
      return TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || fallback || key
    },
    [lang]
  )

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useTranslation(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      t: (key: string, fallback?: string) => TRANSLATIONS.en[key] || fallback || key,
    }
  }
  return ctx
}

export const LanguageSelector: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { lang, setLang } = useTranslation()
  return (
    <div
      className={`inline-flex items-center rounded-xl border border-[#F1E7E0] bg-[#FFF5EE] p-0.5 text-[11px] font-bold ${className}`}
      role="group"
      aria-label="Language selection"
    >
      <button
        type="button"
        onClick={() => setLang('en')}
        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
          lang === 'en' ? 'bg-white text-[#FF6A00] shadow-xs' : 'text-[#817A75] hover:text-[#211B18]'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('mr')}
        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
          lang === 'mr' ? 'bg-white text-[#FF6A00] shadow-xs' : 'text-[#817A75] hover:text-[#211B18]'
        }`}
      >
        मराठी
      </button>
    </div>
  )
}
