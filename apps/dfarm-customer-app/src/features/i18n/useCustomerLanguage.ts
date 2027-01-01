import { create } from 'zustand';

export type CustomerLocale = 'en' | 'mr' | 'kn';

interface PreferredLocaleStorage {
  setPreferredLocale?: (val: CustomerLocale) => Promise<void>;
  getPreferredLocale?: () => Promise<CustomerLocale | null>;
}

function getPreferredLocaleStorage(): PreferredLocaleStorage | null {
  try {
    // Resolve lazily so component unit tests without an expo-secure-store Jest mock do not fail at module load.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../../services/secure-storage') as {
      secureStorage?: PreferredLocaleStorage;
    };
    return mod?.secureStorage ?? null;
  } catch {
    return null;
  }
}

const observedMissingTranslationKeys = new Set<string>();

function persistPreferredLocaleSafely(locale: CustomerLocale): void {
  try {
    const fn = getPreferredLocaleStorage()?.setPreferredLocale;
    if (typeof fn === 'function') {
      void fn(locale).catch(() => {
        // Non-fatal in minimal test mocks or transient storage issues
      });
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function normalizeCustomerLocale(value: unknown): CustomerLocale {
  if (value === 'mr' || value === 'kn' || value === 'en') {
    return value;
  }
  return 'en';
}

interface CustomerLanguageState {
  locale: CustomerLocale;
  hasHydratedLocale: boolean;
  setLocale: (locale: CustomerLocale) => void;
  toggleLocale: () => void;
  hydrateLocale: () => Promise<CustomerLocale>;
}

export const useCustomerLanguageStore = create<CustomerLanguageState>((set, get) => ({
  locale: 'en',
  hasHydratedLocale: false,
  setLocale: (locale) => {
    const normalized = normalizeCustomerLocale(locale);
    set({ locale: normalized, hasHydratedLocale: true });
    persistPreferredLocaleSafely(normalized);
  },
  toggleLocale: () =>
    set((s) => {
      const next: CustomerLocale =
        s.locale === 'en' ? 'mr' : s.locale === 'mr' ? 'kn' : 'en';
      persistPreferredLocaleSafely(next);
      return { locale: next, hasHydratedLocale: true };
    }),
  hydrateLocale: async (): Promise<CustomerLocale> => {
    try {
      const fn = getPreferredLocaleStorage()?.getPreferredLocale;
      const saved = typeof fn === 'function' ? await fn() : null;
      if (saved === 'en' || saved === 'mr' || saved === 'kn') {
        set({ locale: saved, hasHydratedLocale: true });
        return saved;
      }
    } catch {
      // Non-fatal fallback to active/default locale
    }
    const current = get().locale;
    set({ locale: current, hasHydratedLocale: true });
    return current;
  },
}));

export async function hydrateCustomerLocale(): Promise<CustomerLocale> {
  return useCustomerLanguageStore.getState().hydrateLocale();
}

export function getObservedMissingTranslationKeys(): string[] {
  return Array.from(observedMissingTranslationKeys);
}

export function clearObservedMissingTranslationKeys(): void {
  observedMissingTranslationKeys.clear();
}

const MESSAGES: Record<string, { en: string; mr: string; kn: string }> = {
  // Existing Farmer Khata / Profile translations (preserved + Kannada added)
  khataTitle: {
    en: 'Customer Khata',
    mr: 'शेतकरी खाते (खतावणी)',
    kn: 'ಗ್ರಾಹಕರ ಖಾತೆ (ಲೆಡ್ಜರ್)',
  },
  khataSubtitle: {
    en: 'Official Milk Ledger, Advances & Bonus',
    mr: 'अधिकृत दुग्ध खाते, उचल व बोनस',
    kn: 'ಅಧಿಕೃತ ಹಾಲು ಖಾತೆ, ಮುಂಗಡಗಳು ಮತ್ತು ಬೋನಸ್',
  },
  tabEntries: { en: 'Khata Entries', mr: 'खाते नोंदी', kn: 'ಖಾತೆ ನಮೂದುಗಳು' },
  tabAdvances: { en: 'Advances', mr: 'उचल / आगाऊ', kn: 'ಮುಂಗಡಗಳು' },
  tabBonus: { en: 'Annual Bonus', mr: 'वार्षिक बोनस', kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್' },
  requestAdvance: { en: 'Request Advance', mr: 'नवीन उचल मागणी', kn: 'ಮುಂಗಡ ವಿನಂತಿಸಿ' },
  noAdvancesTitle: { en: 'No Advances Recorded', mr: 'कोणतीही उचल नोंद नाही', kn: 'ಯಾವುದೇ ಮುಂಗಡ ದಾಖಲಾಗಿಲ್ಲ' },
  noAdvancesDesc: {
    en: 'You have no active or historical dairy advances yet. Tap "Request Advance" to submit a request for dairy review.',
    mr: 'तुमची कोणतीही सक्रिय किंवा मागील उचल नाही. नवीन मागणीसाठी "नवीन उचल मागणी" दाबा.',
    kn: 'ನಿಮ್ಮ ಬಳಿ ಯಾವುದೇ ಸಕ್ರಿಯ ಅಥವಾ ಹಳೆಯ ಡೈರಿ ಮುಂಗಡಗಳಿಲ್ಲ. ವಿನಂತಿಸಲು "ಮುಂಗಡ ವಿನಂತಿಸಿ" ಟ್ಯಾಪ್ ಮಾಡಿ.',
  },
  noBonusTitle: {
    en: 'No Annual Bonus Statements',
    mr: 'वार्षिक बोनस विवरण नाही',
    kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿವರಗಳಿಲ್ಲ',
  },
  noBonusDesc: {
    en: 'Approved and posted annual bonus statements from your dairy will appear here.',
    mr: 'डेअरीने मंजूर केलेला व खात्यात जमा झालेला वार्षिक बोनस येथे दिसेल.',
    kn: 'ನಿಮ್ಮ ಡೈರಿಯಿಂದ ಅನುಮೋದಿಸಲಾದ ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.',
  },
  bonusSummaryTitle: {
    en: 'Annual Bonus Summary',
    mr: 'वार्षिक बोनस सारांश',
    kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ಸಾರಾಂಶ',
  },
  currentCycleBonus: {
    en: 'Latest Cycle Bonus',
    mr: 'नवीनतम बोनस हंगाम',
    kn: 'ಇತ್ತೀಚಿನ ಬೋನಸ್',
  },
  totalEarnedBonus: {
    en: 'Total Approved / Credited',
    mr: 'एकूण मंजूर / जमा बोनस',
    kn: 'ಒಟ್ಟು ಅನುಮೋದಿತ / ಜಮಾ ಬೋನಸ್',
  },
  bonusHistoryHeading: {
    en: 'Previous Period History',
    mr: 'मागील हंगाम इतिहास',
    kn: 'ಹಿಂದಿನ ಅವಧಿಯ ಇತಿಹಾಸ',
  },
  quantityQualityBasis: {
    en: 'Quantity & Quality Basis',
    mr: 'दूध प्रमाण व गुणवत्ता आधार',
    kn: 'ಪ್ರಮಾಣ ಮತ್ತು ಗುಣಮಟ್ಟದ ಆಧಾರ',
  },
  calculationExplanation: {
    en: 'Calculation Explanation',
    mr: 'गणना स्पष्टीकरण',
    kn: 'ಲೆಕ್ಕಾಚಾರದ ವಿವರಣೆ',
  },
  ledgerCreditRef: {
    en: 'Posted Ledger Credit',
    mr: 'खात्यात जमा संदर्भ',
    kn: 'ಖಾತೆ ಜಮಾ ಉಲ್ಲೇಖ',
  },
  downloadBonusPdf: {
    en: 'Download / Print Statement',
    mr: 'बोनस पत्रक डाउनलोड / प्रिंट करा',
    kn: 'ಬೋನಸ್ ಹೇಳಿಕೆ ಡೌನ್‌ಲೋಡ್ / ಪ್ರಿಂಟ್ ಮಾಡಿ',
  },
  bonusDetailTitle: {
    en: 'Bonus Statement Details',
    mr: 'बोनस विवरण तपशील',
    kn: 'ಬೋನಸ್ ವಿವರಗಳು',
  },
  profileTitle: {
    en: 'Account & Biometrics',
    mr: 'खाते व बायोमेट्रिक',
    kn: 'ಖಾತೆ ಮತ್ತು ಬಯೋಮೆಟ್ರಿಕ್ಸ್',
  },
  profileSubtitle: {
    en: 'Farmer Profile, Support & Settings',
    mr: 'शेतकरी प्रोफाइल, मदत व सेटिंग्ज',
    kn: 'ರೈತ ಪ್ರೊಫೈಲ್, ಸಹಾಯ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  },
  supportHeading: {
    en: 'Dairy Helpdesk & Support',
    mr: 'डेअरी मदत कक्ष व तक्रार निवारण',
    kn: 'ಡೈರಿ ಸಹಾಯ ಕೇಂದ್ರ ಮತ್ತು ಬೆಂಬಲ',
  },
  createTicket: { en: 'Raise Support Ticket', mr: 'तक्रार / मदत नोंदवा', kn: 'ದೂರು / ಸಹಾಯ ಸಲ್ಲಿಸಿ' },
  viewFaq: { en: 'FAQ & Knowledge Base', mr: 'नेहमीचे प्रश्न (FAQ)', kn: 'ಪ್ರಶ್ನೋತ್ತರಗಳು (FAQ)' },
  languageLabel: { en: 'Language / भाषा / ಭಾಷೆ', mr: 'भाषा / Language', kn: 'ಭಾಷೆ / Language' },

  // DDFarm Unified Login & OTP translations
  appBrandName: { en: 'DDFarm', mr: 'DDFarm', kn: 'DDFarm' },
  unifiedBrandTagline: {
    en: 'Unified Dairy Platform for Farmers & Staff',
    mr: 'शेतकरी आणि डेअरी कर्मचाऱ्यांसाठी एकच व्यासपीठ',
    kn: 'ರೈತರು ಮತ್ತು ಡೈರಿ ಸಿಬ್ಬಂದಿಗೆ ಏಕೀಕೃತ ಡೈರಿ ವೇದಿಕೆ',
  },
  loginHeroTitle: {
    en: 'Sign in with Mobile Number',
    mr: 'मोबाईल नंबरने लॉगिन करा',
    kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ',
  },
  loginHeroSubtitle: {
    en: 'One secure login automatically finds your Farmer and authorized Dairy Staff accounts.',
    mr: 'एका सुरक्षित लॉगिनद्वारे तुमची शेतकरी व अधिकृत डेअरी कर्मचारी खाती आपोआप शोधली जातात.',
    kn: 'ಒಂದು ಸುರಕ್ಷಿತ ಲಾಗಿನ್ ನಿಮ್ಮ ರೈತ ಮತ್ತು ಅಧಿಕೃತ ಡೈರಿ ಸಿಬ್ಬಂದಿ ಖಾತೆಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಗುರುತಿಸುತ್ತದೆ.',
  },
  mobileNumberLabel: {
    en: 'Registered 10-Digit Mobile Number',
    mr: 'नोंदणीकृत १० अंकी मोबाईल नंबर',
    kn: 'ನೋಂದಾಯಿತ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
  },
  mobileNumberHint: {
    en: 'OTP will be sent via SMS · Maximum 2 active personal devices per person',
    mr: 'SMS द्वारे OTP पाठवला जाईल · एका व्यक्तीसाठी कमाल २ सक्रिय वैयक्तिक मोबाईल उपकरणे',
    kn: 'SMS ಮೂಲಕ OTP ಕಳುಹಿಸಲಾಗುತ್ತದೆ · ಒಬ್ಬ ವ್ಯಕ್ತಿಗೆ ಗರಿಷ್ಠ 2 ಸಕ್ರಿಯ ವೈಯಕ್ತಿಕ ಮೊಬೈಲ್ ಸಾಧನಗಳು',
  },
  sendOtpBtn: {
    en: 'Send Verification OTP',
    mr: 'पडताळणी OTP पाठवा',
    kn: 'ಪರಿಶೀಲನಾ OTP ಕಳುಹಿಸಿ',
  },
  invalidMobileError: {
    en: 'Please enter a valid 10-digit Indian mobile number starting with 6-9.',
    mr: 'कृपया ६ ते ९ ने सुरू होणारा वैध १० अंकी मोबाईल नंबर टाका.',
    kn: 'ದಯವಿಟ್ಟು 6-9 ರಿಂದ ಪ್ರಾರಂಭವಾಗುವ ಮಾನ್ಯ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
  },
  lostPrimaryLink: {
    en: 'Lost your Primary device? Recover access safely',
    mr: 'मुख्य (Primary) मोबाईल हरवला आहे? खाते सुरक्षित परत मिळवा',
    kn: 'ನಿಮ್ಮ ಪ್ರಾಥಮಿಕ ಸಾಧನ ಕಳೆದುಹೋಗಿದೆಯೇ? ಪ್ರವೇಶವನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಮರುಪಡೆಯಿರಿ',
  },
  staffInviteLink: {
    en: 'Have a Staff Activation Token?',
    mr: 'कर्मचारी सक्रियकरण टोकन आहे का?',
    kn: 'ಸಿಬ್ಬಂದಿ ಸಕ್ರಿಯಗೊಳಿಸುವ ಟೋಕನ್ ಇದೆಯೇ?',
  },
  privacyDisclaimer: {
    en: 'Your mobile number, ledger, and personal device security stay encrypted and private.',
    mr: 'तुमचा मोबाईल नंबर, खाते व वैयक्तिक डिव्हाइस सुरक्षा पूर्णपणे गोपनीय व सुरक्षित राहते.',
    kn: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಖಾತೆ ಮತ್ತು ವೈಯಕ್ತಿಕ ಸಾಧನದ ಭದ್ರತೆ ಸಂಪೂರ್ಣವಾಗಿ ಸುರಕ್ಷಿತವಾಗಿದೆ.',
  },

  // OTP Verification
  verifyTitle: { en: 'Verify OTP', mr: 'OTP पडताळणी', kn: 'OTP ಪರಿಶೀಲಿಸಿ' },
  verifySubtitle: {
    en: 'Enter the 6-digit verification code sent to',
    mr: 'खालील नंबरवर पाठवलेला ६ अंकी OTP टाका',
    kn: 'ಈ ಸಂಖ್ಯೆಗೆ ಕಳುಹಿಸಿದ 6-ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ',
  },
  verifyAndContinueBtn: {
    en: 'Verify & Continue',
    mr: 'पडताळा आणि पुढे जा',
    kn: 'ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಮುಂದುವರಿಯಿರಿ',
  },
  invalidOtpLengthError: {
    en: 'Please enter all 6 digits of your verification code.',
    mr: 'कृपया सर्व ६ अंकांचा OTP टाका.',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪರಿಶೀಲನಾ ಕೋಡ್‌ನ ಎಲ್ಲಾ 6 ಅಂಕೆಗಳನ್ನು ನಮೂದಿಸಿ.',
  },
  resendInPrefix: { en: 'Resend code in', mr: 'पुन्हा OTP पाठवा:', kn: 'ಮರುಕಳುಹಿಸಿ:' },
  resendOtpBtn: { en: 'Resend OTP', mr: 'OTP पुन्हा पाठवा', kn: 'OTP ಮರುಕಳುಹಿಸಿ' },

  // Account Context Chooser & Staff Dairy Select
  chooseContextTitle: {
    en: 'Choose Account Context',
    mr: 'खाते व भूमिका निवडा',
    kn: 'ಖಾತೆ ಸಂದರ್ಭವನ್ನು ಆಯ್ಕೆಮಾಡಿ',
  },
  chooseContextSubtitle: {
    en: 'Multiple verified DDFarm accounts are linked to your mobile number. Select where you want to work:',
    mr: 'तुमच्या मोबाईल नंबरशी एकापेक्षा जास्त DDFarm खाती जोडलेली आहेत. कृपया पुढील भूमिका निवडा:',
    kn: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಹಲವು ಪರಿಶೀಲಿತ DDFarm ಖಾತೆಗಳು ಲಿಂಕ್ ಆಗಿವೆ. ದಯವಿಟ್ಟು ಆಯ್ಕೆಮಾಡಿ:',
  },
  chooseStaffDairyTitle: {
    en: 'Select Dairy Organization',
    mr: 'डेअरी संस्था निवडा',
    kn: 'ಡೈರಿ ಸಂಸ್ಥೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ',
  },
  chooseStaffDairySubtitle: {
    en: 'Your staff profile is active across multiple dairies. Choose the dairy you want to manage right now:',
    mr: 'तुमची कर्मचारी भूमिका एकापेक्षा जास्त डेअरींमध्ये सक्रिय आहे. आत्ता काम करण्यासाठी डेअरी निवडा:',
    kn: 'ನಿಮ್ಮ ಸಿಬ್ಬಂದಿ ಪ್ರೊಫೈಲ್ ಹಲವು ಡೈರಿಗಳಲ್ಲಿ ಸಕ್ರಿಯವಾಗಿದೆ. ಈಗ ಕಾರ್ಯನಿರ್ವಹಿಸಲು ಡೈರಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ:',
  },
  farmerContextBadge: { en: 'FARMER', mr: 'शेतकरी', kn: 'ರೈತ' },
  staffContextBadge: { en: 'DAIRY STAFF', mr: 'डेअरी कर्मचारी', kn: 'ಡೈರಿ ಸಿಬ್ಬಂದಿ' },
  buyerContextBadge: { en: 'MILK BUYER', mr: 'दूध खरेदीदार', kn: 'ಹಾಲು ಖರೀದಿದಾರರು' },
  roleMilkBuyerLabel: { en: 'Milk Buyer', mr: 'दूध खरेदीदार', kn: 'ಹಾಲು ಖರೀದಿದಾರರು' },
  buyerPlaceholderTitle: {
    en: 'Milk Buyer Account',
    mr: 'दूध खरेदीदार खाते',
    kn: 'ಹಾಲು ಖರೀದಿದಾರರ ಖಾತೆ',
  },
  buyerPlaceholderSubtitle: {
    en: 'Your Milk Buyer identity is active and connected. Shopping features will be available in an upcoming phase.',
    mr: 'तुमची दूध खरेदीदार ओळख सक्रिय व जोडलेली आहे. खरेदी सुविधा पुढील टप्प्यात उपलब्ध होतील.',
    kn: 'ನಿಮ್ಮ ಹಾಲು ಖರೀದಿದಾರರ ಗುರುತು ಸಕ್ರಿಯವಾಗಿದೆ ಮತ್ತು ಸಂಪರ್ಕಗೊಂಡಿದೆ. ಶಾಪಿಂಗ್ ಸೌಲಭ್ಯಗಳು ಮುಂದಿನ ಹಂತದಲ್ಲಿ ಲಭ್ಯವಿರುತ್ತವೆ.',
  },
  buyerPlaceholderStatusLabel: {
    en: 'Account Status',
    mr: 'खाते स्थिती',
    kn: 'ಖಾತೆ ಸ್ಥಿತಿ',
  },
  buyerPlaceholderDairyLabel: {
    en: 'Connected Dairy',
    mr: 'जोडलेली डेअरी',
    kn: 'ಸಂಪರ್ಕಿತ ಡೈರಿ',
  },
  buyerPlaceholderSignOutBtn: {
    en: 'Sign Out',
    mr: 'लॉग आउट',
    kn: 'ಸೈನ್ ಔಟ್',
  },
  buyerTabHome: {
    en: 'Home',
    mr: 'मुख्य',
    kn: 'ಮುಖಪುಟ',
  },
  buyerTabExplore: {
    en: 'Categories',
    mr: 'वर्ग',
    kn: 'ವರ್ಗಗಳು',
  },
  buyerTabCart: {
    en: 'Cart',
    mr: 'कार्ट',
    kn: 'ಕಾರ್ಟ್',
  },
  buyerTabOrders: {
    en: 'Orders',
    mr: 'ऑर्डर्स',
    kn: 'ಆರ್ಡರ್‌ಗಳು',
  },
  buyerTabProfile: {
    en: 'Profile',
    mr: 'प्रोफाइल',
    kn: 'ಪ್ರೊಫೈಲ್',
  },
  continueWithContextBtn: {
    en: 'Continue to Selected Account',
    mr: 'निवडलेल्या खात्यात पुढे जा',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಖಾತೆಗೆ ಮುಂದುವರಿಯಿರಿ',
  },
  switchContextAction: {
    en: 'Switch Account / Role',
    mr: 'खाते किंवा भूमिका बदला',
    kn: 'ಖಾತೆ / ಪಾತ್ರ ಬದಲಾಯಿಸಿ',
  },

  // Blocked / Super Admin / Suspended Errors
  errorPortalBlocked: {
    en: 'Platform Super Admin and Platform Operator accounts must sign in using the dedicated Super Admin web portal.',
    mr: 'सुपर अ‍ॅडमिन आणि प्लॅटफॉर्म ऑपरेटर खाती फक्त समर्पित वेब पोर्टलवरूनच लॉगिन करू शकतात.',
    kn: 'ಸೂಪರ್ ಅಡ್ಮಿನ್ ಮತ್ತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಆಪರೇಟರ್ ಖಾತೆಗಳು ಪ್ರತ್ಯೇಕ ವೆಬ್ ಪೋರ್ಟಲ್ ಮೂಲಕ ಮಾತ್ರ ಲಾಗಿನ್ ಆಗಬೇಕು.',
  },
  errorAccountSuspended: {
    en: 'Your staff account or dairy organization is currently inactive or suspended. Please contact your Dairy Administrator.',
    mr: 'तुमचे कर्मचारी खाते किंवा डेअरी सध्या निष्क्रिय किंवा निलंबित आहे. कृपया डेअरी प्रशासकांशी संपर्क साधा.',
    kn: 'ನಿಮ್ಮ ಸಿಬ್ಬಂದಿ ಖಾತೆ ಅಥವಾ ಡೈರಿ ಪ್ರಸ್ತುತ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ ಅಥವಾ ಅಮಾನತುಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ಡೈರಿ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  },
  errorMembershipBlocked: {
    en: 'Your dairy farmer membership application was rejected or suspended. Please contact the dairy center.',
    mr: 'तुमची शेतकरी सभासदत्व नोंदणी नाकारली किंवा निलंबित केली आहे. कृपया डेअरी केंद्राशी संपर्क साधा.',
    kn: 'ನಿಮ್ಮ ರೈತ ಸದಸ್ಯತ್ವ ಅರ್ಜಿಯನ್ನು ತಿರಸ್ಕರಿಸಲಾಗಿದೆ ಅಥವಾ ಅಮಾನತುಗೊಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಡೈರಿ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  },
  errorDeviceLimitTitle: {
    en: '2-Device Limit Reached',
    mr: '२ मोबाईल उपकरणांची मर्यादा पूर्ण झाली',
    kn: '2 ಸಾಧನಗಳ ಮಿತಿ ಪೂರ್ಣಗೊಂಡಿದೆ',
  },
  errorDeviceLimitDesc: {
    en: 'Each verified person can have a maximum of 2 active personal mobile devices (1 Primary + 1 Secondary). Revoke an existing device or recover a lost Primary phone to continue.',
    mr: 'एका सत्यापित व्यक्तीसाठी कमाल २ सक्रिय वैयक्तिक मोबाईल उपकरणे (१ मुख्य + १ दुय्यम) अनुमत आहेत. पुढे जाण्यासाठी जुने उपकरण काढा किंवा मुख्य फोन रिकव्हर करा.',
    kn: 'ಪ್ರತಿ ಪರಿಶೀಲಿತ ವ್ಯಕ್ತಿಗೆ ಗರಿಷ್ಠ 2 ಸಕ್ರಿಯ ಮೊಬೈಲ್ ಸಾಧನಗಳಿಗೆ (1 ಪ್ರಾಥಮಿಕ + 1 ದ್ವಿತೀಯ) ಅನುಮತಿ ಇದೆ. ಮುಂದುವರಿಯಲು ಹಳೆಯ ಸಾಧನವನ್ನು ತೆಗೆದುಹಾಕಿ ಅಥವಾ ಪ್ರಾಥಮಿಕ ಫೋನ್ ಮರುಪಡೆಯಿರಿ.',
  },

  // Account Security & Device Management
  accountSecurityTitle: {
    en: 'Account & Device Security',
    mr: 'खाते आणि डिव्हाइस सुरक्षा',
    kn: 'ಖಾತೆ ಮತ್ತು ಸಾಧನ ಭದ್ರತೆ',
  },
  accountSecuritySubtitle: {
    en: 'Manage your trusted personal DDFarm mobile installations',
    mr: 'तुमची विश्वासार्ह वैयक्तिक DDFarm मोबाईल उपकरणे व्यवस्थापित करा',
    kn: 'ನಿಮ್ಮ ವಿಶ್ವಾಸಾರ್ಹ ವೈಯಕ್ತಿಕ DDFarm ಮೊಬೈಲ್ ಸಾಧನಗಳನ್ನು ನಿರ್ವಹಿಸಿ',
  },
  primaryDeviceSlot: { en: 'PRIMARY DEVICE', mr: 'मुख्य डिव्हाइस (PRIMARY)', kn: 'ಪ್ರಾಥಮಿಕ ಸಾಧನ' },
  secondaryDeviceSlot: { en: 'SECONDARY DEVICE', mr: 'दुय्यम डिव्हाइस (SECONDARY)', kn: 'ದ್ವಿತೀಯ ಸಾಧನ' },
  thisDeviceBadge: { en: 'THIS PHONE', mr: 'हा मोबाईल', kn: 'ಈ ಫೋನ್' },
  registeredOnLabel: { en: 'Registered:', mr: 'नोंदणी तारीख:', kn: 'ನೋಂದಾಯಿತ ದಿನಾಂಕ:' },
  lastActiveLabel: { en: 'Last Active:', mr: 'शेवटचा वापर:', kn: 'ಕೊನೆಯ ಸಕ್ರಿಯ:' },
  deviceLimitPolicyExplain: {
    en: 'Person-Wide Limit: You can stay logged into at most 2 personal phones across all your Farmer and Dairy Staff memberships. Removing a device never deletes your farmer profile, milk ledger, or bills.',
    mr: 'व्यक्तिनिहाय मर्यादा: तुमच्या सर्व शेतकरी आणि कर्मचारी खात्यांसाठी कमाल २ वैयक्तिक फोन वापरता येतात. डिव्हाइस काढल्यास तुमचे खाते, दूध नोंदी किंवा बिले कधीही नष्ट होत नाहीत.',
    kn: 'ವ್ಯಕ್ತಿ-ವ್ಯಾಪಿ ಮಿತಿ: ನಿಮ್ಮ ಎಲ್ಲಾ ರೈತ ಮತ್ತು ಸಿಬ್ಬಂದಿ ಖಾತೆಗಳಲ್ಲಿ ಗರಿಷ್ಠ 2 ಫೋನ್‌ಗಳನ್ನು ಬಳಸಬಹುದು. ಸಾಧನವನ್ನು ತೆಗೆದುಹಾಕುವುದರಿಂದ ನಿಮ್ಮ ಖಾತೆ, ಹಾಲಿನ ಲೆಕ್ಕ ಅಥವಾ ಬಿಲ್‌ಗಳು ಅಳಿಸಲ್ಪಡುವುದಿಲ್ಲ.',
  },
  revokeSecondaryBtn: {
    en: 'Revoke Secondary Device',
    mr: 'दुय्यम डिव्हाइस काढून टाका',
    kn: 'ದ್ವಿತೀಯ ಸಾಧನವನ್ನು ರದ್ದುಗೊಳಿಸಿ',
  },
  recoverPrimaryBtn: {
    en: 'Lost Primary Phone? Start Recovery',
    mr: 'मुख्य फोन हरवला? सुरक्षित रिकव्हरी सुरू करा',
    kn: 'ಪ್ರಾಥಮಿಕ ಫೋನ್ ಕಳೆದುಹೋಗಿದೆಯೇ? ಮರುಪಡೆಯುವಿಕೆ ಪ್ರಾರಂಭಿಸಿ',
  },
  recoveryScreenTitle: {
    en: 'Primary Device Recovery',
    mr: 'मुख्य डिव्हाइस रिकव्हरी',
    kn: 'ಪ್ರಾಥಮಿಕ ಸಾಧನ ಮರುಪಡೆಯುವಿಕೆ',
  },
  recoveryScreenSubtitle: {
    en: 'Verify your mobile number via OTP to revoke a lost Primary phone and protect your DDFarm account.',
    mr: 'हरवलेला मुख्य फोन बंद करण्यासाठी व खाते सुरक्षित ठेवण्यासाठी OTP द्वारे मोबाईल नंबर पडताळा.',
    kn: 'ಕಳೆದುಹೋದ ಪ್ರಾಥಮಿಕ ಫೋನ್ ರದ್ದುಗೊಳಿಸಲು ಮತ್ತು ಖಾತೆ ರಕ್ಷಿಸಲು OTP ಮೂಲಕ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ.',
  },
  recoveryReasonLabel: {
    en: 'Recovery Reason (Required for Audit)',
    mr: 'रिकव्हरीचे कारण (ऑडिटसाठी आवश्यक)',
    kn: 'ಮರುಪಡೆಯುವಿಕೆಯ ಕಾರಣ (ಆಡಿಟ್‌ಗಾಗಿ ಅಗತ್ಯವಿದೆ)',
  },
  completeRecoveryBtn: {
    en: 'Verify OTP & Revoke Lost Primary Device',
    mr: 'OTP पडताळून हरवलेले मुख्य डिव्हाइस बंद करा',
    kn: 'OTP ಪರಿಶೀಲಿಸಿ ಕಳೆದ ಪ್ರಾಥಮಿಕ ಸಾಧನ ರದ್ದುಗೊಳಿಸಿ',
  },
  newDeviceAlertsTitle: {
    en: 'Recent Device Security Alerts',
    mr: 'नवीन डिव्हाइस सुरक्षा सूचना',
    kn: 'ಇತ್ತೀಚಿನ ಸಾಧನ ಭದ್ರತಾ ಎಚ್ಚರಿಕೆಗಳು',
  },
  dismissAlertBtn: { en: 'Mark Read', mr: 'वाचले म्हणून खूण करा', kn: 'ಓದಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಿ' },

  // Staff Home & Unified Shell (Gate 4.2 EN/MR/KN)
  staffDashboardTitle: {
    en: 'DDFarm Operations',
    mr: 'DDFarm डेअरी कामकाज',
    kn: 'DDFarm ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ',
  },
  staffBrandTagline: {
    en: 'Smart Dairy. Prosperous Farmers.',
    mr: 'स्मार्ट डेअरी. समृद्ध शेतकरी.',
    kn: 'ಸ್ಮಾರ್ಟ್ ಡೈರಿ. ಸಮೃದ್ಧ ರೈತರು.',
  },
  staffScopeLabel: { en: 'Authorized Scope', mr: 'अधिकृत कार्यक्षेत्र', kn: 'ಅಧಿಕೃತ ವ್ಯಾಪ್ತಿ' },
  staffAllCentersScope: {
    en: 'All Authorized Centers',
    mr: 'सर्व अधिकृत संकलन केंद्रे',
    kn: 'ಎಲ್ಲಾ ಅಧಿಕೃತ ಕೇಂದ್ರಗಳು',
  },
  staffPermissionsHeading: { en: 'Active Staff Permissions', mr: 'सक्रिय कर्मचारी अधिकार', kn: 'ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿ ಅನುಮತಿಗಳು' },
  logoutBtnLabel: { en: 'Secure Logout', mr: 'सुरक्षित लॉगआउट', kn: 'ಸುರಕ್ಷಿತ ಲಾಗ್‌ಔಟ್' },

  // Bottom Navigation (5 positions)
  tabHome: { en: 'Home', mr: 'होम', kn: 'ಮುಖಪುಟ' },
  tabAnalytics: { en: 'Analytics', mr: 'विश्लेषण', kn: 'ವಿಶ್ಲೇಷಣೆ' },
  tabScan: { en: 'Scan / Collect', mr: 'स्कॅन / संकलन', kn: 'ಸ್ಕ್ಯಾನ್ / ಸಂಗ್ರಹ' },
  tabNotifications: { en: 'Alerts', mr: 'सूचना', kn: 'ಸೂಚನೆಗಳು' },
  tabMore: { en: 'More', mr: 'अधिक', kn: 'ಇನ್ನಷ್ಟು' },
  tabProfile: { en: 'Profile', mr: 'प्रोफाइल', kn: 'ಪ್ರೊಫೈಲ್' },
  staffProfTitle: { en: 'Profile & Account', mr: 'प्रोफाइल व खाते', kn: 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಖಾತೆ' },
  staffProfSubtitle: {
    en: 'Identity, active dairy, device & preferences',
    mr: 'ओळख, सक्रिय डेअरी, उपकरण व पसंती',
    kn: 'ಗುರುತು, ಸಕ್ರಿಯ ಡೈರಿ, ಸಾಧನ ಮತ್ತು ಆದ್ಯತೆಗಳು',
  },
  staffProfIdentityTitle: { en: 'Profile Identity', mr: 'प्रोफाइल ओळख', kn: 'ಪ್ರೊಫೈಲ್ ಗುರುತು' },
  staffProfFullNameLabel: { en: 'Full Name', mr: 'पूर्ण नाव', kn: 'ಪೂರ್ಣ ಹೆಸರು' },
  staffProfRoleLabel: { en: 'Current Role', mr: 'सध्याचे पद', kn: 'ಪ್ರಸ್ತುತ ಪಾತ್ರ' },
  staffProfMobileLabel: { en: 'Mobile', mr: 'मोबाईल', kn: 'ಮೊಬೈಲ್' },
  staffProfDairyCardTitle: { en: 'Current Dairy Account', mr: 'सध्याचे डेअरी खाते', kn: 'ಪ್ರಸ್ತುತ ಡೈರಿ ಖಾತೆ' },
  staffProfDairyLabel: { en: 'Active Dairy', mr: 'सक्रिय डेअरी', kn: 'ಸಕ್ರಿಯ ಡೈರಿ' },
  staffProfCenterLabel: { en: 'Active Center', mr: 'सक्रिय केंद्र', kn: 'ಸಕ್ರಿಯ ಕೇಂದ್ರ' },
  staffProfAccountScopeLabel: { en: 'Access Scope', mr: 'प्रवेश व्याप्ती', kn: 'ಪ್ರವೇಶ ವ್ಯಾಪ್ತಿ' },
  staffProfSwitchTitle: { en: 'Switch Account', mr: 'खाते बदला', kn: 'ಖಾತೆ ಬದಲಾಯಿಸಿ' },
  staffProfSwitchDesc: {
    en: '{count} authorized accounts are linked to your mobile number.',
    mr: 'तुमच्या मोबाईल क्रमांकाशी {count} अधिकृत खाती जोडलेली आहेत.',
    kn: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ {count} ಅಧಿಕೃತ ಖಾತೆಗಳು ಜೋಡಿಸಲ್ಪಟ್ಟಿವೆ.',
  },
  staffProfDeviceTitle: {
    en: 'Current Device & Security',
    mr: 'सध्याचे डिव्हाइस व सुरक्षा',
    kn: 'ಪ್ರಸ್ತುತ ಸಾಧನ ಮತ್ತು ಭದ್ರತೆ',
  },
  staffProfDeviceModelLabel: { en: 'Model', mr: 'मॉडेल', kn: 'ಮಾದರಿ' },
  staffProfDevicePlatformLabel: { en: 'Platform', mr: 'प्लॅटफॉर्म', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್' },
  staffProfDeviceOsLabel: { en: 'OS Version', mr: 'OS आवृत्ती', kn: 'OS ಆವೃತ್ತಿ' },
  staffProfDeviceSlotLabel: { en: 'Device Slot', mr: 'डिव्हाइस स्थान', kn: 'ಸಾಧನ ಸ್ಥಾನ' },
  staffProfDeviceIdLabel: { en: 'Device ID', mr: 'डिव्हाइस ID', kn: 'ಸಾಧನ ID' },
  staffProfDeviceLoading: {
    en: 'Loading device details…',
    mr: 'डिव्हाइस माहिती लोड होत आहे…',
    kn: 'ಸಾಧನ ವಿವರಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ…',
  },
  staffProfDeviceError: {
    en: 'Unable to load device details right now.',
    mr: 'सध्या डिव्हाइस माहिती लोड होऊ शकली नाही.',
    kn: 'ಈಗ ಸಾಧನ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ.',
  },
  staffProfDeviceEmpty: {
    en: 'No bound mobile devices were returned for this account.',
    mr: 'या खात्यासाठी कोणतेही जोडलेले डिव्हाइस आढळले नाही.',
    kn: 'ಈ ಖಾತೆಗೆ ಜೋಡಿಸಲಾದ ಯಾವುದೇ ಸಾಧನಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  staffProfDeviceNotCurrent: {
    en: 'This device could not be matched to an active device record.',
    mr: 'हे डिव्हाइस कोणत्याही सक्रिय नोंदीशी जुळू शकले नाही.',
    kn: 'ಈ ಸಾಧನವನ್ನು ಯಾವುದೇ ಸಕ್ರಿಯ ದಾಖಲೆಯೊಂದಿಗೆ ಹೊಂದಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  staffProfDeviceRevoked: {
    en: 'This device access has been revoked. Manage devices in Account Security.',
    mr: 'या डिव्हाइसचा प्रवेश रद्द करण्यात आला आहे. खाते सुरक्षेमध्ये व्यवस्थापन करा.',
    kn: 'ಈ ಸಾಧನದ ಪ್ರವೇಶವನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಖಾತೆ ಭದ್ರತೆಯಲ್ಲಿ ನಿರ್ವಹಿಸಿ.',
  },
  staffProfConnectivityTitle: {
    en: 'Connectivity & Sync',
    mr: 'कनेक्टिव्हिटी व सिंक',
    kn: 'ಸಂಪರ್ಕ ಮತ್ತು ಸಿಂಕ್',
  },
  staffProfLatencyLabel: { en: 'Latency', mr: 'विलंब', kn: 'ವಿಳಂಬ' },
  staffProfRefreshStatusBtn: { en: 'Check Status', mr: 'स्थिती तपासा', kn: 'ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ' },
  staffProfNotAvailable: { en: 'Not available', mr: 'उपलब्ध नाही', kn: 'ಲಭ್ಯವಿಲ್ಲ' },

  // Role Display Labels (design labels only; authorization strictly from session.permissions)
  roleOwnerLabel: { en: 'Dairy Owner', mr: 'डेअरी मालक', kn: 'ಡೈರಿ ಮಾಲೀಕರು' },
  roleDairyAdminLabel: { en: 'Dairy Admin', mr: 'डेअरी प्रशासक', kn: 'ಡೈರಿ ನಿರ್ವಾಹಕರು' },
  roleCenterManagerLabel: { en: 'Center Manager', mr: 'केंद्र व्यवस्थापक', kn: 'ಕೇಂದ್ರ ವ್ಯವಸ್ಥಾಪಕರು' },
  roleBranchManagerLabel: { en: 'Branch Manager', mr: 'शाखा व्यवस्थापक', kn: 'ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು' },
  roleSupervisorLabel: { en: 'Shift Supervisor', mr: 'शिफ्ट पर्यवेक्षक', kn: 'ಪಾಳಿ ಮೇಲ್ವಿಚಾರಕರು' },
  roleAccountantLabel: { en: 'Accountant', mr: 'लेखापाल', kn: 'ಲೆಕ್ಕಪತ್ರಗಾರರು' },
  roleCollectionOperatorLabel: { en: 'Collection Operator', mr: 'संकलन ऑपरेटर', kn: 'ಸಂಗ್ರಹ ಆಪರೇಟರ್' },
  roleInventoryManagerLabel: { en: 'Storekeeper', mr: 'साठा व्यवस्थापक', kn: 'ದಾಸ್ತಾನು ವ್ಯವಸ್ಥಾಪಕರು' },
  roleRegistrationOfficerLabel: { en: 'Registration Officer', mr: 'नोंदणी अधिकारी', kn: 'ನೋಂದಣಿ ಅಧಿಕಾರಿ' },
  roleCustomStaffLabel: { en: 'Staff Member', mr: 'डेअरी कर्मचारी', kn: 'ಸಿಬ್ಬಂದಿ ಸದಸ್ಯರು' },

  // Connectivity & Sync Status (Truthful server health checks)
  syncStatusOnline: {
    en: 'Server Online',
    mr: 'सर्व्हर जोडलेला',
    kn: 'ಸರ್ವರ್ ಆನ್‌ಲೈನ್',
  },
  syncStatusChecking: {
    en: 'Checking Server…',
    mr: 'संपर्क तपासत आहे…',
    kn: 'ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸುತ್ತಿದೆ…',
  },
  syncStatusOffline: {
    en: 'Server Unreachable',
    mr: 'सर्व्हर संपर्क तुटला',
    kn: 'ಸರ್ವರ್ ಸಂಪರ್ಕವಿಲ್ಲ',
  },
  syncStatusTapRefresh: {
    en: 'Tap to check server status',
    mr: 'सर्व्हर स्थिती तपासण्यासाठी टॅप करा',
    kn: 'ಸರ್ವರ್ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
  },
  syncCheckedPrefix: { en: 'Checked', mr: 'तपासले:', kn: 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ:' },

  // Shell Sections & Actions
  shellWorkspaceEyebrow: {
    en: 'UNIFIED STAFF SHELL',
    mr: 'एकत्रित कर्मचारी पोर्टल',
    kn: 'ಏಕೀಕೃತ ಸಿಬ್ಬಂದಿ ಪೋರ್ಟಲ್',
  },
  shellAuthorizedNavTitle: {
    en: 'Authorized Operations',
    mr: 'अधिकृत कामकाज विभाग',
    kn: 'ಅಧಿಕೃತ ಕಾರ್ಯಾಚರಣೆಗಳು',
  },
  shellAuthorizedNavSubtitle: {
    en: 'Modules filtered strictly by your server-issued permissions',
    mr: 'तुमच्या सर्व्हर-मंजूर अधिकारांनुसारच विभाग दिसत आहेत',
    kn: 'ನಿಮ್ಮ ಸರ್ವರ್ ಅನುಮತಿಗಳ ಆಧಾರದ ಮೇಲೆ ಮಾತ್ರ ವಿಭಾಗಗಳು ಲಭ್ಯವಿವೆ',
  },
  shellNoModulesTitle: {
    en: 'No Operational Modules Granted',
    mr: 'कोणतेही कामकाज विभाग मंजूर नाहीत',
    kn: 'ಯಾವುದೇ ಕಾರ್ಯಾಚರಣೆ ವಿಭಾಗಗಳನ್ನು ಅನುಮತಿಸಲಾಗಿಲ್ಲ',
  },
  shellNoModulesDesc: {
    en: 'Your active staff role currently has no assigned module permissions. Contact your Dairy Owner or Administrator to grant access.',
    mr: 'तुमच्या सक्रिय भूमिकेला अद्याप कोणतेही कामकाज अधिकार दिलेले नाहीत. अधिकारांसाठी डेअरी प्रशासकांशी संपर्क साधा.',
    kn: 'ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಸಿಬ್ಬಂದಿ ಪಾತ್ರಕ್ಕೆ ಯಾವುದೇ ವಿಭಾಗದ ಅನುಮತಿಗಳಿಲ್ಲ. ಪ್ರವೇಶಕ್ಕಾಗಿ ಡೈರಿ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  },
  shellOwnerGate43Note: {
    en: 'Gate 4.2 Shell Active · Owner Command Center KPIs & activity dashboard arrive in Gate 4.3.',
    mr: 'गेट ४.२ शेल सक्रिय · मालक कमांड सेंटर व डॅशबोर्ड पुढील टप्प्यात (गेट ४.३) जोडले जातील.',
    kn: 'ಗೇಟ್ 4.2 ಶೆಲ್ ಸಕ್ರಿಯವಾಗಿದೆ · ಮಾಲೀಕರ ಕಮಾಂಡ್ ಸೆಂಟರ್ ಗೇಟ್ 4.3 ರಲ್ಲಿ ಬರಲಿದೆ.',
  },
  shellAccessDeniedTitle: {
    en: 'Access Restricted',
    mr: 'प्रवेश मर्यादित आहे',
    kn: 'ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ',
  },
  shellAccessDeniedDesc: {
    en: 'Your server-issued permissions do not authorize this destination. No data or actions are accessible here.',
    mr: 'तुमच्या सर्व्हर-मंजूर अधिकारांमध्ये या विभागाचा समावेश नाही.',
    kn: 'ನಿಮ್ಮ ಸರ್ವರ್-ನೀಡಿದ ಅನುಮತಿಗಳಲ್ಲಿ ಈ ವಿಭಾಗಕ್ಕೆ ಪ್ರವೇಶವಿಲ್ಲ.',
  },
  shellBackHomeBtn: {
    en: 'Return to Staff Home',
    mr: 'होम स्क्रीनवर परत जा',
    kn: 'ಸಿಬ್ಬಂದಿ ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ',
  },
  shellUpcomingGateBadge: {
    en: 'Gate 4.5 / Phase 6 Preview',
    mr: 'पुढील टप्पा (गेट ४.५ / टप्पा ६)',
    kn: 'ಗೇಟ್ 4.5 / ಹಂತ 6 ಪೂರ್ವವೀಕ್ಷಣೆ',
  },
  shellTemporaryNotice: {
    en: 'Route and permission gate verified. Interactive transactional workflows will open in Gate 4.5 / Phase 6.',
    mr: 'हा रस्ता व अधिकार तपासणी पूर्ण झाली आहे. प्रत्यक्ष व्यवहार पुढील टप्प्यात उपलब्ध होतील.',
    kn: 'ಮಾರ್ಗ ಮತ್ತು ಅನುಮತಿ ತಪಾಸಣೆ ಪೂರ್ಣವಾಗಿದೆ. ಪೂರ್ಣ ಕಾರ್ಯವಿಧಾನಗಳು ಗೇಟ್ 4.5 / ಹಂತ 6 ರಲ್ಲಿ ಲಭ್ಯವಾಗಲಿವೆ.',
  },
  shellOpenSecurityBtn: {
    en: 'Device & Security Settings',
    mr: 'डिव्हाइस व सुरक्षा सेटिंग्ज',
    kn: 'ಸಾಧನ ಮತ್ತು ಭದ್ರತಾ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  },
  shellOpenSupportBtn: {
    en: 'Support Helpdesk Inbox',
    mr: 'मदत कक्ष (सपोर्ट इनबॉक्स)',
    kn: 'ಬೆಂಬಲ ಸಹಾಯ ಕೇಂದ್ರ',
  },

  // Analytics & Scan Shell Screens
  analyticsTitle: { en: 'Analytics & Reports', mr: 'अहवाल व विश्लेषण', kn: 'ವಿಶ್ಲೇಷಣೆ ಮತ್ತು ವರದಿಗಳು' },
  analyticsSubtitle: {
    en: 'Authorized operational intelligence & audit visibility',
    mr: 'अधिकृत कामकाज अहवाल व ऑडिट माहिती',
    kn: 'ಅಧಿಕೃತ ಕಾರ್ಯಾಚರಣೆ ವರದಿಗಳು ಮತ್ತು ಆಡಿಟ್',
  },
  scanTitle: {
    en: 'Center Scan & Quick Desk',
    mr: 'संकलन स्कॅन व ओळख केंद्र',
    kn: 'ಕೇಂದ್ರ ಸ್ಕ್ಯಾನ್ ಮತ್ತು ಗುರುತಿಸುವಿಕೆ',
  },
  scanSubtitle: {
    en: 'Milk intake & farmer recognition shortcuts permitted for your role',
    mr: 'तुमच्या अधिकारानुसार दूध संकलन व शेतकरी ओळख पर्याय',
    kn: 'ನಿಮ್ಮ ಅನುಮತಿಗೆ ಅನುಗುಣವಾಗಿ ಹಾಲು ಸಂಗ್ರಹ ಮತ್ತು ರೈತ ಗುರುತಿಸುವಿಕೆ',
  },
  scanIntakeActionTitle: {
    en: 'Milk Intake Counter Entry',
    mr: 'दूध संकलन नोंदणी कक्ष',
    kn: 'ಹಾಲು ಸಂಗ್ರಹ ಕೌಂಟರ್',
  },
  scanSessionActionTitle: {
    en: 'Shift Session Controls',
    mr: 'संकलन सत्रांचे व्यवस्थापन',
    kn: 'ಪಾಳಿ ಸೆಷನ್ ನಿಯಂತ್ರಣ',
  },
  scanIdentifyActionTitle: {
    en: 'Farmer Face & RFID Identification',
    mr: 'शेतकरी चेहरा व RFID ओळख',
    kn: 'ರೈತರ ಮುಖ ಮತ್ತು RFID ಗುರುತಿಸುವಿಕೆ',
  },

  // Notifications & More Tabs
  notificationsTitle: { en: 'Notifications & Alerts', mr: 'सूचना व सुरक्षा सतर्कता', kn: 'ಸೂಚನೆಗಳು ಮತ್ತು ಎಚ್ಚರಿಕೆಗಳು' },
  notificationsSubtitle: {
    en: 'Trusted device security alerts & authorized queue updates',
    mr: 'मोबाईल डिव्हाइस सुरक्षा सूचना व अधिकृत माहिती',
    kn: 'ಸಾಧನ ಭದ್ರತಾ ಎಚ್ಚರಿಕೆಗಳು ಮತ್ತು ಅಧಿಕೃತ ನವೀಕರಣಗಳು',
  },
  notificationsEmptyTitle: {
    en: 'All Caught Up',
    mr: 'कोणतीही प्रलंबित सूचना नाही',
    kn: 'ಯಾವುದೇ ಬಾಕಿ ಸೂಚನೆಗಳಿಲ್ಲ',
  },
  notificationsEmptyDesc: {
    en: 'There are no unread device security alerts at this moment.',
    mr: 'सध्या कोणतीही न वाचलेली डिव्हाइस सुरक्षा सूचना नाही.',
    kn: 'ಪ್ರಸ್ತುತ ಓದದಿರುವ ಯಾವುದೇ ಸಾಧನ ಭದ್ರತಾ ಎಚ್ಚರಿಕೆಗಳಿಲ್ಲ.',
  },
  moreTitle: { en: 'Menu & Preferences', mr: 'अधिक पर्याय व सेटिंग्ज', kn: 'ಮೆನು ಮತ್ತು ಆದ್ಯತೆಗಳು' },
  moreSubtitle: {
    en: 'Profile, contexts, language, and permitted tools',
    mr: 'प्रोफाइल, खाते निवड, भाषा व अधिकृत विभाग',
    kn: 'ಪ್ರೊಫೈಲ್, ಖಾತೆ ಆಯ್ಕೆ, ಭಾಷೆ ಮತ್ತು ಅನುಮತಿಸಿದ ವಿಭಾಗಗಳು',
  },

  // Role-Aware Module Directory Labels
  modMilkCollectionTitle: { en: 'Milk Collection', mr: 'दूध संकलन', kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ' },
  modMilkCollectionDesc: {
    en: 'Collection intake, shift sessions & entries',
    mr: 'दैनिक दूध संकलन, सत्रे व नोंदी',
    kn: 'ಹಾಲು ಸಂಗ್ರಹ, ಪಾಳಿಗಳು ಮತ್ತು ನಮೂದುಗಳು',
  },
  modFarmersTitle: { en: 'Farmers', mr: 'शेतकरी व्यवस्थापन', kn: 'ರೈತರು' },
  modFarmersDesc: {
    en: 'Directory, onboarding approvals & profiles',
    mr: 'शेतकरी यादी, नोंदणी व मंजुरी',
    kn: 'ರೈತರ ಪಟ್ಟಿ, ಅನುಮೋದನೆ ಮತ್ತು ವಿವರಗಳು',
  },
  modBiometricsRfidTitle: {
    en: 'Face & RFID Identity',
    mr: 'चेहरा व RFID ओळख',
    kn: 'ಮುಖ ಮತ್ತು RFID ಗುರುತು',
  },
  modBiometricsRfidDesc: {
    en: 'Biometric enrollment & farmer RFID cards',
    mr: 'फेस बायोमेट्रिक व RFID कार्ड व्यवस्थापन',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ನೋಂದಣಿ ಮತ್ತು RFID ಕಾರ್ಡ್‌ಗಳು',
  },
  modBillingTitle: { en: 'Billing & Payments', mr: 'बिले व देयके', kn: 'ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಪಾವತಿ' },
  modBillingDesc: {
    en: 'Farmer bill cycles, payout desk & settlements',
    mr: 'शेतकरी दूध बिले व पेमेंट वितरण',
    kn: 'ರೈತರ ಬಿಲ್‌ಗಳು ಮತ್ತು ಪಾವತಿ ಇತ್ಯರ್ಥ',
  },
  modAdvancesTitle: { en: 'Advances', mr: 'उचल / आगाऊ', kn: 'ಮುಂಗಡಗಳು' },
  modAdvancesDesc: {
    en: 'Advance requests, approvals & recovery',
    mr: 'उचल विनंत्या, मंजुरी व वसुली',
    kn: 'ಮುಂಗಡ ವಿನಂತಿ, ಅನುಮೋದನೆ ಮತ್ತು ವಸೂಲಾತಿ',
  },
  modLedgerTitle: { en: 'Ledger & Cash Book', mr: 'खातेवही व रोख पुस्तक', kn: 'ಲೆಡ್ಜರ್ ಮತ್ತು ನಗದು ಪುಸ್ತಕ' },
  modLedgerDesc: {
    en: 'Khata adjustments, cashbook & expenses',
    mr: 'खाते नोंदी, रोख-बँक व्यवहार व खर्च',
    kn: 'ಖಾತೆ ಹೊಂದಾಣಿಕೆ, ನಗದು ಮತ್ತು ವೆಚ್ಚಗಳು',
  },
  modBonusTitle: { en: 'Bonus & Incentives', mr: 'बोनस व प्रोत्साहन', kn: 'ಬೋನಸ್ ಮತ್ತು ಪ್ರೋತ್ಸಾಹಧನ' },
  modBonusDesc: {
    en: 'Annual bonus rules, calculation & posting',
    mr: 'वार्षिक बोनस गणना व खाते जमा',
    kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ಲೆಕ್ಕಾಚಾರ ಮತ್ತು ಜಮಾ',
  },
  modStockTitle: { en: 'Stock & Inventory', mr: 'साठा व पशुखाद्य', kn: 'ದಾಸ್ತಾನು ಮತ್ತು ಮೇವು' },
  modStockDesc: {
    en: 'Feed inventory, purchases & suppliers',
    mr: 'पशुखाद्य साठा, खरेदी व पुरवठादार',
    kn: 'ಮೇವು ದಾಸ್ತಾನು, ಖರೀದಿ ಮತ್ತು ಪೂರೈಕೆದಾರರು',
  },
  modDairyStoreTitle: {
    en: 'Dairy Store',
    mr: 'डेअरी स्टोअर',
    kn: 'ಡೈರಿ ಸ್ಟೋರ್',
  },
  modDairyStoreDesc: {
    en: 'Manage own shop products, prices & stock',
    mr: 'स्वतःच्या दुकानातील उत्पादने, दर व साठा व्यवस्थापन',
    kn: 'ಸ್ವಂತ ಅಂಗಡಿಯ ಉತ್ಪನ್ನಗಳು, ದರ ಮತ್ತು ದಾಸ್ತಾನು ನಿರ್ವಹಣೆ',
  },
  modDispatchTitle: { en: 'Retail & Dispatch', mr: 'विक्री व दूध पाठवणी', kn: 'ಚಿಲ್ಲರೆ ಮತ್ತು ರವಾನೆ' },
  modDispatchDesc: {
    en: 'Retail POS milk/feed sales & tanker dispatch',
    mr: 'किरकोळ दूध/खाद्य विक्री व टँकर डिस्पॅच',
    kn: 'ಚಿಲ್ಲರೆ ಹಾಲು/ಮೇವು ಮಾರಾಟ ಮತ್ತು ರವಾನೆ',
  },
  modRateChartsTitle: { en: 'Rate Charts', mr: 'दरपत्रके', kn: 'ದರ ಪಟ್ಟಿಗಳು' },
  modRateChartsDesc: {
    en: 'Cow & Buffalo milk fat/SNF rate matrices',
    mr: 'गाय व म्हैस फॅट/SNF दरपत्रके',
    kn: 'ಹಸು ಮತ್ತು ಎಮ್ಮೆ ಹಾಲಿನ ದರ ಪಟ್ಟಿಗಳು',
  },
  modReportsTitle: { en: 'Reports', mr: 'अहवाल', kn: 'ವರದಿಗಳು' },
  modReportsDesc: {
    en: 'Dairy operational, finance & audit reports',
    mr: 'डेअरी कामकाज, आर्थिक व ऑडिट अहवाल',
    kn: 'ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ ಮತ್ತು ಹಣಕಾಸು ವರದಿಗಳು',
  },
  modSupportTitle: { en: 'Support', mr: 'मदत कक्ष', kn: 'ಸಹಾಯ ಕೇಂದ್ರ' },
  modSupportDesc: {
    en: 'Authorized helpdesk ticket inbox & SLA queue',
    mr: 'अधिकृत तक्रार निवारण व मदत कक्ष',
    kn: 'ಅಧಿಕೃತ ಸಹಾಯ ಟಿಕೆಟ್ ಇನ್‌ಬಾಕ್ಸ್',
  },
  modSettingsTitle: { en: 'Settings', mr: 'सेटिंग्ज व प्रशासन', kn: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು' },
  modSettingsDesc: {
    en: 'Staff permissions, formulas & dairy setup',
    mr: 'कर्मचारी अधिकार, SNF सूत्रे व डेअरी सेटिंग्ज',
    kn: 'ಸಿಬ್ಬಂದಿ ಅನುಮತಿಗಳು ಮತ್ತು ಡೈರಿ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  },

  // Gate 4.3 Owner Command Center Dashboard
  dashboardWelcomeBack: {
    en: 'Welcome Back!',
    mr: 'पुन्हा स्वागत आहे!',
    kn: 'ಮತ್ತೆ ಸ್ವಾಗತ!',
  },
  dashboardKpiMilkLabel: {
    en: "Today's Milk Qty",
    mr: 'आजचे दूध प्रमाण',
    kn: 'ಇಂದಿನ ಹಾಲಿನ ಪ್ರಮಾಣ',
  },
  dashboardKpiValueLabel: {
    en: "Today's Collection",
    mr: 'आजचे संकलन',
    kn: 'ಇಂದಿನ ಸಂಗ್ರಹ',
  },
  dashboardKpiFarmersLabel: {
    en: 'Active Farmers',
    mr: 'सक्रिय शेतकरी',
    kn: 'ಸಕ್ರಿಯ ರೈತರು',
  },
  dashboardKpiEntriesSuffix: {
    en: 'entries',
    mr: 'नोंदी',
    kn: 'ದಾಖಲೆಗಳು',
  },
  dashboardKpiDeliveredLabel: {
    en: 'delivered',
    mr: 'संकलन पूर्ण',
    kn: 'ನೀಡಿದ್ದಾರೆ',
  },
  dashboardKpiCowShort: {
    en: 'Cow',
    mr: 'गाय',
    kn: 'ಹಸು',
  },
  dashboardKpiBuffaloShort: {
    en: 'Buf',
    mr: 'म्हैस',
    kn: 'ಎಮ್ಮೆ',
  },
  dashboardKpiRestricted: {
    en: 'Restricted',
    mr: 'मर्यादित',
    kn: 'ನಿರ್ಬಂಧಿತ',
  },
  dashboardKpiRestrictedHint: {
    en: 'By role grants',
    mr: 'अधिकारांनुसार',
    kn: 'ಅನುಮತಿ ಆಧಾರಿತ',
  },
  dashboardKpiUnavailable: {
    en: 'Unavailable',
    mr: 'अनुपलब्ध',
    kn: 'ಲಭ್ಯವಿಲ್ಲ',
  },
  dashboardKpiMixedUnitsValue: {
    en: 'Mixed units',
    mr: 'मिश्र एकके',
    kn: 'ಮಿಶ್ರ ಘಟಕಗಳು',
  },
  dashboardKpiMixedUnitsSub: {
    en: 'Total unavailable',
    mr: 'एकूण उपलब्ध नाही',
    kn: 'ಒಟ್ಟು ಲಭ್ಯವಿಲ್ಲ',
  },
  dashboardMixedUnitsNotice: {
    en: 'Mixed units — total unavailable. Showing verified entry count and collection value.',
    mr: 'मिश्र एकके — एकूण प्रमाण उपलब्ध नाही. अचूक नोंदी व संकलन रक्कम दर्शवली आहे.',
    kn: 'ಮಿಶ್ರ ಘಟಕಗಳು — ಒಟ್ಟು ಪ್ರಮಾಣ ಲಭ್ಯವಿಲ್ಲ. ಪರಿಶೀಲಿಸಿದ ದಾಖಲೆಗಳು ಮತ್ತು ಸಂಗ್ರಹ ಮೊತ್ತ ತೋರಿಸಲಾಗಿದೆ.',
  },
  dashboardKpiRetryHint: {
    en: 'Tap Refresh Status',
    mr: 'स्थिती रिफ्रेश टॅप करा',
    kn: 'ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಟ್ಯಾಪ್ ಮಾಡಿ',
  },
  dashboardModulesTitle: {
    en: 'Dairy Modules',
    mr: 'डेअरी कामकाज विभाग',
    kn: 'ಡೈರಿ ವಿಭಾಗಗಳು',
  },
  cmdTileDispatchTitle: {
    en: 'Retail & Bulk Dispatch',
    mr: 'किरकोळ व घाऊक पाठवणी',
    kn: 'ಚಿಲ್ಲರೆ ಮತ್ತು ಬೃಹತ್ ರವಾನೆ',
  },
  cmdTileLedgerTitle: {
    en: 'Ledger',
    mr: 'खातेवही',
    kn: 'ಲೆಡ್ಜರ್',
  },
  cmdTileHelpCenterTitle: {
    en: 'Help Center',
    mr: 'मदत केंद्र',
    kn: 'ಸಹಾಯ ಕೇಂದ್ರ',
  },
  dashboardSafeSecureTitle: {
    en: 'Your Data is Safe & Secure',
    mr: 'तुमचा डेटा पूर्णपणे सुरक्षित आहे',
    kn: 'ನಿಮ್ಮ ಡೇಟಾ ಸುರಕ್ಷಿತವಾಗಿದೆ',
  },
  dashboardSafeSecureSubtitlePrefix: {
    en: 'Protected dairy records',
    mr: 'सुरक्षित डेअरी नोंदी',
    kn: 'ಸುರಕ್ಷಿತ ಡೈರಿ ದಾಖಲೆಗಳು',
  },
  dashboardRefreshStatusBtn: {
    en: 'Refresh Status',
    mr: 'स्थिती रिफ्रेश करा',
    kn: 'ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಮಾಡಿ',
  },
  dashboardCheckingStatusBtn: {
    en: 'Checking…',
    mr: 'तपासत आहे…',
    kn: 'ಪರಿಶೀಲಿಸುತ್ತಿದೆ…',
  },
  dashboardUpcomingTitle: {
    en: 'Upcoming Activities',
    mr: 'पुढील कामकाज व उपक्रम',
    kn: 'ಮುಂಬರುವ ಚಟುವಟಿಕೆಗಳು',
  },
  dashboardViewAllLink: {
    en: 'View All',
    mr: 'सर्व पहा',
    kn: 'ಎಲ್ಲಾ ನೋಡಿ',
  },
  dashboardActivityOpenShift: {
    en: 'Open Shift',
    mr: 'सुरू संकलन सत्र',
    kn: 'ತೆರೆದ ಪಾಳಿ',
  },
  dashboardActivityLatestShift: {
    en: 'Collection Shift',
    mr: 'संकलन सत्र',
    kn: 'ಸಂಗ್ರಹ ಪಾಳಿ',
  },
  dashboardActivityPendingFarmers: {
    en: 'Pending Farmer Approvals',
    mr: 'प्रलंबित शेतकरी मंजुरी',
    kn: 'ಬಾಕಿ ರೈತ ಅನುಮೋದನೆಗಳು',
  },
  dashboardActivityPayables: {
    en: 'Farmer Settlement Payable',
    mr: 'शेतकरी देयक शिल्लक',
    kn: 'ರೈತರಿಗೆ ಪಾವತಿ ಬಾಕಿ',
  },
  dashboardActivityLowStock: {
    en: 'Low Feed Stock Alerts',
    mr: 'कमी पशुखाद्य साठा सूचना',
    kn: 'ಕಡಿಮೆ ಮೇವು ದಾಸ್ತಾನು ಎಚ್ಚರಿಕೆ',
  },
  dashboardActivityDevicesNotOnline: {
    en: 'Devices Not Online',
    mr: 'ऑनलाइन नसलेली उपकरणे',
    kn: 'ಆನ್‌ಲೈನ್ ಇಲ್ಲದ ಸಾಧನಗಳು',
  },
  dashboardActivityEmptyTitle: {
    en: 'No open shifts or pending operational tasks right now',
    mr: 'सध्या कोणतेही खुले सत्र किंवा प्रलंबित काम नाही',
    kn: 'ಪ್ರಸ್ತುತ ಯಾವುದೇ ತೆರೆದ ಪಾಳಿ ಅಥವಾ ಬಾಕಿ ಕಾರ್ಯಗಳಿಲ್ಲ',
  },
  dashboardActivityRestrictedDesc: {
    en: 'Live metrics & schedules require reports or session permissions',
    mr: 'थेट आकडेवारी व सत्रांसाठी अहवाल किंवा सत्र अधिकार आवश्यक आहेत',
    kn: 'ನೇರ ಅಂಕಿಅಂಶಗಳಿಗೆ ವರದಿ ಅಥವಾ ಪಾಳಿ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ',
  },
  dashboardActivityErrorDesc: {
    en: 'Unable to load live activity summary right now',
    mr: 'सध्या थेट कामकाज माहिती लोड होऊ शकली नाही',
    kn: 'ಪ್ರಸ್ತುತ ಚಟುವಟಿಕೆ ಮಾಹಿತಿ ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ',
  },
  dashboardRetryBtn: {
    en: 'Retry',
    mr: 'पुन्हा प्रयत्न',
    kn: 'ಮರುಪ್ರಯತ್ನಿಸಿ',
  },
  dashboardMetricsErrorBanner: {
    en: 'Live dairy metrics could not be loaded. Tap Refresh Status or Retry.',
    mr: 'थेट डेअरी आकडेवारी लोड होऊ शकली नाही. स्थिती रिफ्रेश करा किंवा पुन्हा प्रयत्न करा.',
    kn: 'ನೇರ ಡೈರಿ ಅಂಕಿಅಂಶಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಮಾಡಿ ಅಥವಾ ಮರುಪ್ರಯತ್ನಿಸಿ.',
  },
  dashboardTodayTag: {
    en: 'Today',
    mr: 'आज',
    kn: 'ಇಂದು',
  },
  dashboardActionTag: {
    en: 'Review',
    mr: 'तपासा',
    kn: 'ಪರಿಶೀಲಿಸಿ',
  },
  dashboardActiveTag: {
    en: 'Open',
    mr: 'सुरू',
    kn: 'ತೆರೆದಿದೆ',
  },
  roleHomeManagerGreeting: {
    en: 'Center Operations',
    mr: 'केंद्र कामकाज',
    kn: 'ಕೇಂದ್ರ ಕಾರ್ಯಾಚರಣೆ',
  },
  roleHomeManagerKpiApprovals: {
    en: 'Pending Approvals',
    mr: 'प्रलंबित मंजुरी',
    kn: 'ಬಾಕಿ ಅನುಮೋದನೆ',
  },
  roleHomeManagerKpiOpenShifts: {
    en: 'Open Shifts',
    mr: 'सुरू पाळ्या',
    kn: 'ತೆರೆದ ಪಾಳಿಗಳು',
  },
  roleHomeManagerNoPending: {
    en: 'None pending',
    mr: 'कोणतेही प्रलंबित नाही',
    kn: 'ಬಾಕಿ ಇಲ್ಲ',
  },
  roleHomeManagerCenterSummaryTitle: {
    en: 'Center Operations Summary',
    mr: 'केंद्र कामकाज सारांश',
    kn: 'ಕೇಂದ್ರ ಕಾರ್ಯಾಚರಣೆ ಸಾರಾಂಶ',
  },
  roleHomeManagerPriorityModules: {
    en: 'Center Priority Operations',
    mr: 'केंद्र प्राधान्य कामे',
    kn: 'ಕೇಂದ್ರ ಆದ್ಯತಾ ಕಾರ್ಯಗಳು',
  },
  roleHomeSupervisorGreeting: {
    en: 'Shift Supervision',
    mr: 'पाळी देखरेख',
    kn: 'ಪಾಳಿ ಮೇಲ್ವಿಚಾರಣೆ',
  },
  roleHomeSupervisorKpiShiftStatus: {
    en: 'Shift Status',
    mr: 'पाळी स्थिती',
    kn: 'ಪಾಳಿ ಸ್ಥಿತಿ',
  },
  roleHomeSupervisorKpiEntries: {
    en: 'Shift Entries',
    mr: 'पाळी नोंदी',
    kn: 'ಪಾಳಿ ದಾಖಲೆಗಳು',
  },
  roleHomeSupervisorStatusOpen: {
    en: 'Open',
    mr: 'सुरू आहे',
    kn: 'ತೆರೆದಿದೆ',
  },
  roleHomeSupervisorStatusClosed: {
    en: 'Closed',
    mr: 'बंद आहे',
    kn: 'ಮುಚ್ಚಿದೆ',
  },
  roleHomeSupervisorPanelTitle: {
    en: 'Shift Collection Supervision',
    mr: 'पाळी संकलन देखरेख',
    kn: 'ಪಾಳಿ ಸಂಗ್ರಹ ಮೇಲ್ವಿಚಾರಣೆ',
  },
  roleHomeSupervisorGapNote: {
    en: 'Detailed quality & manual-review queues open inside Milk Collection & Farmers when permitted.',
    mr: 'तपशीलवार गुणवत्ता व तपासणी नोंदी अधिकारानुसार दूध संकलन व शेतकरी विभागात उपलब्ध आहेत.',
    kn: 'ವಿವರವಾದ ಗುಣಮಟ್ಟ ಮತ್ತು ತಪಾಸಣೆ ವಿವರಗಳು ಅನುಮತಿಯ ಪ್ರಕಾರ ಹಾಲು ಸಂಗ್ರಹ ಮತ್ತು ರೈತ ವಿಭಾಗದಲ್ಲಿ ಲಭ್ಯವಿವೆ.',
  },
  roleHomeSupervisorQuickOps: {
    en: 'Shift Quick Operations',
    mr: 'पाळी त्वरित कामे',
    kn: 'ಪಾಳಿ ತ್ವರಿತ ಕಾರ್ಯಗಳು',
  },
  roleHomeAccountantGreeting: {
    en: 'Finance & Billing Desk',
    mr: 'वित्त व देयक कक्ष',
    kn: 'ಹಣಕಾಸು ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ವಿಭಾಗ',
  },
  roleHomeAccountantKpiCashBank: {
    en: 'Cash & Bank Net',
    mr: 'रोख व बँक शिल्लक',
    kn: 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಬಾಕಿ',
  },
  roleHomeAccountantKpiPayables: {
    en: 'Farmer Payables',
    mr: 'शेतकरी देयके',
    kn: 'ರೈತ ಪಾವತಿ ಬಾಕಿ',
  },
  roleHomeAccountantKpiBatches: {
    en: 'Pending Batches',
    mr: 'प्रलंबित देयक गट',
    kn: 'ಬಾಕಿ ಪಾವತಿ ಬ್ಯಾಚ್',
  },
  roleHomeAccountantCashLabel: {
    en: 'Cash',
    mr: 'रोख',
    kn: 'ನಗದು',
  },
  roleHomeAccountantBankLabel: {
    en: 'Bank',
    mr: 'बँक',
    kn: 'ಬ್ಯಾಂಕ್',
  },
  roleHomeAccountantAdvancesLabel: {
    en: 'Active Farmer Advances',
    mr: 'सक्रिय शेतकरी आगाऊ रक्कम',
    kn: 'ಸಕ್ರಿಯ ರೈತ ಮುಂಗಡ',
  },
  roleHomeAccountantBatchesSub: {
    en: 'Total batches',
    mr: 'एकूण देयक गट',
    kn: 'ಒಟ್ಟು ಬ್ಯಾಚ್‌ಗಳು',
  },
  roleHomeAccountantPanelTitle: {
    en: 'Authorized Ledger Position',
    mr: 'अधिकृत खातेवही स्थिती',
    kn: 'ಅಧಿಕೃತ ಲೆಡ್ಜರ್ ಸ್ಥಿತಿ',
  },
  roleHomeAccountantSettlementNote: {
    en: 'Payout release and ledger edits execute inside Billing & Ledger modules.',
    mr: 'प्रत्यक्ष देयक वाटप व नोंदी देयक आणि खातेवही विभागात पूर्ण होतात.',
    kn: 'ಪಾವತಿ ಬಿಡುಗಡೆ ಮತ್ತು ಲೆಡ್ಜರ್ ಬದಲಾವಣೆಗಳು ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಲೆಡ್ಜರ್ ವಿಭಾಗದಲ್ಲಿ ನಡೆಯುತ್ತವೆ.',
  },
  roleHomeAccountantQuickModules: {
    en: 'Finance & Billing Tools',
    mr: 'वित्त व देयक साधने',
    kn: 'ಹಣಕಾಸು ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ಸಾಧನಗಳು',
  },
  roleHomeOperatorGreeting: {
    en: 'Collection Desk',
    mr: 'संकलन कक्ष',
    kn: 'ಸಂಗ್ರಹ ಕೇಂದ್ರ',
  },
  roleHomeOperatorStartBtn: {
    en: 'Start Milk Collection',
    mr: 'दूध संकलन सुरू करा',
    kn: 'ಹಾಲು ಸಂಗ್ರಹ ಪ್ರಾರಂಭಿಸಿ',
  },
  roleHomeOperatorScanBtn: {
    en: 'Open Center Scan',
    mr: 'केंद्र स्कॅन उघडा',
    kn: 'ಕೇಂದ್ರ ಸ್ಕ್ಯಾನ್ ತೆರೆಯಿರಿ',
  },
  roleHomeOperatorNextWindow: {
    en: 'Next shift window',
    mr: 'पुढील संकलन वेळ',
    kn: 'ಮುಂದಿನ ಪಾಳಿ ಸಮಯ',
  },
  roleHomeOperatorNoShift: {
    en: 'No open collection shift right now',
    mr: 'सध्या कोणतीही खुली संकलन पाळी नाही',
    kn: 'ಪ್ರಸ್ತುತ ತೆರೆದ ಸಂಗ್ರಹ ಪಾಳಿ ಇಲ್ಲ',
  },
  roleHomeOperatorRestrictedNote: {
    en: 'Dairy-wide totals and finance metrics stay restricted to authorized billing or admin roles.',
    mr: 'संपूर्ण डेअरी व आर्थिक आकडेवारी केवळ अधिकृत देयक किंवा प्रशासन भूमिकांपुरती मर्यादित आहे.',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ಮತ್ತು ಹಣಕಾಸು ಅಂಕಿಅಂಶಗಳು ಅಧಿಕೃತ ಬಿಲ್ಲಿಂಗ್ ಅಥವಾ ಆಡಳಿತ ಪಾತ್ರಗಳಿಗೆ ಸೀಮಿತವಾಗಿವೆ.',
  },
  roleHomeOperatorQuickActions: {
    en: 'Collection Desk Shortcuts',
    mr: 'संकलन जलद पर्याय',
    kn: 'ಸಂಗ್ರಹ ತ್ವರಿತ ಕಾರ್ಯಗಳು',
  },
  roleHomeInventoryGreeting: {
    en: 'Feed & Stock Room',
    mr: 'पशुखाद्य व साठा कक्ष',
    kn: 'ಮೇವು ಮತ್ತು ದಾಸ್ತಾನು ವಿಭಾಗ',
  },
  roleHomeInventoryKpiProducts: {
    en: 'Total Products',
    mr: 'एकूण उत्पादने',
    kn: 'ಒಟ್ಟು ಉತ್ಪನ್ನಗಳು',
  },
  roleHomeInventoryKpiLowStock: {
    en: 'Low Stock Alerts',
    mr: 'कमी साठा सूचना',
    kn: 'ಕಡಿಮೆ ದಾಸ್ತಾನು ಎಚ್ಚರಿಕೆ',
  },
  roleHomeInventoryKpiValue: {
    en: 'Stock Value',
    mr: 'साठा मूल्य',
    kn: 'ದಾಸ್ತಾನು ಮೌಲ್ಯ',
  },
  roleHomeInventoryWatchlistTitle: {
    en: 'Low Stock Watchlist',
    mr: 'कमी साठा यादी',
    kn: 'ಕಡಿಮೆ ದಾಸ್ತಾನು ಪಟ್ಟಿ',
  },
  roleHomeInventoryWatchlistEmpty: {
    en: 'All feed products are above minimum stock levels',
    mr: 'सर्व पशुखाद्य उत्पादने किमान साठा पातळीपेक्षा वर आहेत',
    kn: 'ಎಲ್ಲಾ ಮೇವು ಉತ್ಪನ್ನಗಳು ಕನಿಷ್ಠ ದಾಸ್ತಾನು ಮಟ್ಟಕ್ಕಿಂತ ಹೆಚ್ಚಿವೆ',
  },
  roleHomeInventorySupplierPayable: {
    en: 'Supplier Payables',
    mr: 'पुरवठादार देयके',
    kn: 'ಪೂರೈಕೆದಾರರ ಬಾಕಿ',
  },
  roleHomeInventoryCustomerDue: {
    en: 'Farmer Feed Due',
    mr: 'शेतकरी खाद्य उधारी',
    kn: 'ರೈತ ಮೇವು ಬಾಕಿ',
  },
  roleHomeInventoryMinLabel: {
    en: 'Min',
    mr: 'किमान',
    kn: 'ಕನಿಷ್ಠ',
  },
  roleHomeInventoryQuickActions: {
    en: 'Inventory & Store Actions',
    mr: 'साठा व विक्री कामे',
    kn: 'ದಾಸ್ತಾನು ಮತ್ತು ಮಾರಾಟ ಕಾರ್ಯಗಳು',
  },
  roleHomeRegGreeting: {
    en: 'Farmer Registration Desk',
    mr: 'शेतकरी नोंदणी कक्ष',
    kn: 'ರೈತ ನೋಂದಣಿ ಕೇಂದ್ರ',
  },
  roleHomeRegKpiPending: {
    en: 'Pending Approvals',
    mr: 'प्रलंबित मंजुरी',
    kn: 'ಬಾಕಿ ಅನುಮೋದನೆ',
  },
  roleHomeRegKpiDirectory: {
    en: 'Registered Farmers',
    mr: 'नोंदणीकृत शेतकरी',
    kn: 'ನೋಂದಾಯಿತ ರೈತರು',
  },
  roleHomeRegKpiIdentity: {
    en: 'Identity Tools',
    mr: 'ओळख साधने',
    kn: 'ಗುರುತಿನ ಸಾಧನಗಳು',
  },
  roleHomeRegFaceRfidReady: {
    en: 'Face & RFID',
    mr: 'चेहरा व RFID',
    kn: 'ಮುಖ ಮತ್ತು RFID',
  },
  roleHomeRegLookupOnly: {
    en: 'Lookup Only',
    mr: 'फक्त शोध',
    kn: 'ಹುಡುಕಾಟ ಮಾತ್ರ',
  },
  roleHomeRegQueueTitle: {
    en: 'Pending Registration Queue',
    mr: 'प्रलंबित नोंदणी यादी',
    kn: 'ಬಾಕಿ ನೋಂದಣಿ ಪಟ್ಟಿ',
  },
  roleHomeRegQueueEmpty: {
    en: 'No pending farmer registrations right now',
    mr: 'सध्या कोणतीही प्रलंबित शेतकरी नोंदणी नाही',
    kn: 'ಪ್ರಸ್ತುತ ಬಾಕಿ ರೈತ ನೋಂದಣಿಗಳಿಲ್ಲ',
  },
  roleHomeRegQuickActions: {
    en: 'Registration & Identity Tools',
    mr: 'नोंदणी व ओळख साधने',
    kn: 'ನೋಂದಣಿ ಮತ್ತು ಗುರುತಿನ ಸಾಧನಗಳು',
  },
  roleHomeCustomGreeting: {
    en: 'Permission-Driven Workspace',
    mr: 'अधिकार-आधारित कार्यक्षेत्र',
    kn: 'ಅನುಮತಿ-ಆಧಾರಿತ ಕಾರ್ಯಕ್ಷೇತ್ರ',
  },
  roleHomeCustomPermDesc: {
    en: 'Only modules and summaries granted by your active server permissions appear below.',
    mr: 'खाली फक्त तुमच्या सक्रिय सर्व्हर अधिकारांनुसार मंजूर विभाग व माहिती दर्शवली जाते.',
    kn: 'ಕೆಳಗೆ ನಿಮ್ಮ ಸಕ್ರಿಯ ಸರ್ವರ್ ಅನುಮತಿಗಳಿಗೆ ತಕ್ಕ ವಿಭಾಗಗಳು ಮತ್ತು ಮಾಹಿತಿ ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತದೆ.',
  },
  roleHomeOnlineCheckNote: {
    en: 'Live check only · Offline queue in Phase 5',
    mr: 'फक्त थेट तपासणी · ऑफलाइन रांग टप्पा ५ मध्ये',
    kn: 'ನೇರ ಪರಿಶೀಲನೆ ಮಾತ್ರ · ಆಫ್‌ಲೈನ್ ಸರದಿ ಹಂತ 5 ರಲ್ಲಿ',
  },
  roleHomeActiveCountLabel: {
    en: 'Active',
    mr: 'सक्रिय',
    kn: 'ಸಕ್ರಿಯ',
  },
  roleHomeTotalCountLabel: {
    en: 'Total',
    mr: 'एकूण',
    kn: 'ಒಟ್ಟು',
  },
  roleHomeCenterScopeRestricted: {
    en: 'Center Scoped',
    mr: 'केंद्र मर्यादित',
    kn: 'ಕೇಂದ್ರ ಸೀಮಿತ',
  },
  roleHomeCenterScopeKpiValue: {
    en: 'By Center',
    mr: 'केंद्रानुसार',
    kn: 'ಕೇಂದ್ರ ಸೀಮಿತ',
  },
  roleHomeCenterScopeHint: {
    en: 'Org-wide metrics hidden',
    mr: 'संपूर्ण डेअरी आकडेवारी मर्यादित',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ಅಂಕಿಅಂಶಗಳು ನಿರ್ಬಂಧಿತ',
  },
  roleHomeMissingCenterTitle: {
    en: 'Center Context Required',
    mr: 'केंद्र संदर्भ आवश्यक',
    kn: 'ಕೇಂದ್ರದ ಮಾಹಿತಿ ಅಗತ್ಯವಿದೆ',
  },
  roleHomeMissingCenterDesc: {
    en: 'Assigned collection center context is unavailable or inconsistent. Unscoped center queries stay disabled.',
    mr: 'नियुक्त संकलन केंद्राची माहिती उपलब्ध नाही किंवा विसंगत आहे. अमर्यादित केंद्र शोध बंद ठेवले आहेत.',
    kn: 'ನಿಯೋಜಿತ ಸಂಗ್ರಹ ಕೇಂದ್ರದ ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ ಅಥವಾ ಅಸಮಂಜಸವಾಗಿದೆ. ಮಿತಿಯಿಲ್ಲದ ಪ್ರಶ್ನೆಗಳನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.',
  },
  roleHomePendingQueueCenterRestrictedDesc: {
    en: 'Organization-wide pending approvals remain restricted for center-scoped staff until a server-filtered center queue is enabled.',
    mr: 'केंद्र-मर्यादित कर्मचाऱ्यांसाठी सर्व डेअरी प्रलंबित मंजुरी यादी प्रतिबंधित आहे.',
    kn: 'ಕೇಂದ್ರ-ಸೀಮಿತ ಸಿಬ್ಬಂದಿಗೆ ಸಂಪೂರ್ಣ ಡೈರಿ ಬಾಕಿ ಅನುಮೋದನೆ ಪಟ್ಟಿ ನಿರ್ಬಂಧಿತವಾಗಿದೆ.',
  },
  // Phase 4.5 Staff Module Shells (EN / MR / KN)
  modShellReadOnlyBadge: {
    en: 'Read-Only Shell',
    mr: 'फक्त पाहण्यासाठी',
    kn: 'ಓದಲು-ಮಾತ್ರ',
  },
  modShellReadOnlyNote: {
    en: 'Phase 4.5 workspace preview. Operational writes, offline sync & hardware integration unlock in Phases 5–6.',
    mr: 'टप्पा ४.५ कार्यक्षेत्र पूर्वावलोकन. थेट नोंदी, ऑफलाइन सिंक व हार्डवेअर जोडणी टप्पा ५–६ मध्ये उपलब्ध होईल.',
    kn: 'ಹಂತ 4.5 ಕಾರ್ಯಕ್ಷೇತ್ರ ಪೂರ್ವವೀಕ್ಷಣೆ. ನೇರ ನಮೂದುಗಳು, ಆಫ್‌ಲೈನ್ ಸಿಂಕ್ ಮತ್ತು ಹಾರ್ಡ್‌ವೇರ್ ಜೋಡಣೆ ಹಂತ 5–6 ರಲ್ಲಿ ಬರಲಿವೆ.',
  },
  modShellScopeOrgWide: {
    en: 'Organization-Wide View',
    mr: 'संपूर्ण डेअरी स्तर',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ಮಟ್ಟ',
  },
  modShellScopeCenterBound: {
    en: 'Center-Scoped View',
    mr: 'केंद्र-मर्यादित स्तर',
    kn: 'ಕೇಂದ್ರ-ಸೀಮಿತ ನೋಟ',
  },
  modShellScopeRestrictedTitle: {
    en: 'Organization-Wide Access Required',
    mr: 'संपूर्ण डेअरी अधिकार आवश्यक',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ',
  },
  modShellScopeRestrictedDesc: {
    en: 'This dataset aggregates across centers and remains restricted for center-scoped staff to enforce cross-center isolation.',
    mr: 'ही माहिती सर्व केंद्रांची एकत्रित आहे; केंद्र-मर्यादित कर्मचाऱ्यांसाठी सुरक्षिततेमुळे ती प्रतिबंधित ठेवली आहे.',
    kn: 'ಈ ಮಾಹಿತಿ ಎಲ್ಲಾ ಕೇಂದ್ರಗಳ ಒಟ್ಟು ಡೇಟಾವಾಗಿದೆ; ಅಂತರ-ಕೇಂದ್ರ ಸುರಕ್ಷತೆಗಾಗಿ ಕೇಂದ್ರ-ಸೀಮಿತ ಸಿಬ್ಬಂದಿಗೆ ಇದನ್ನು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.',
  },
  modShellPermissionRestrictedDesc: {
    en: 'Your active server-issued permissions do not grant read access to this summary.',
    mr: 'तुमच्या सध्याच्या सर्व्हर अधिकारांमध्ये हा सारांश पाहण्याचा अधिकार नाही.',
    kn: 'ನಿಮ್ಮ ಸಕ್ರಿಯ ಸರ್ವರ್ ಅನುಮತಿಗಳಲ್ಲಿ ಈ ಸಾರಾಂಶವನ್ನು ನೋಡುವ ಅನುಮತಿ ಇಲ್ಲ.',
  },
  modShellLoadingData: {
    en: 'Loading authorized records...',
    mr: 'अधिकृत नोंदी लोड होत आहेत...',
    kn: 'ಅಧಿಕೃತ ದಾಖಲೆಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ...',
  },
  modShellRetryBtn: {
    en: 'Refresh View',
    mr: 'पुन्हा तपासा',
    kn: 'ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ',
  },
  modShellErrorTitle: {
    en: 'Could not load module summary',
    mr: 'विभाग सारांश लोड होऊ शकला नाही',
    kn: 'ವಿಭಾಗದ ಸಾರಾಂಶ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
  },
  modMilkWorkspaceTitle: {
    en: 'Collection Workspace',
    mr: 'संकलन कार्यक्षेत्र',
    kn: 'ಸಂಗ್ರಹ ಕಾರ್ಯಕ್ಷೇತ್ರ',
  },
  modMilkActiveShiftHeading: {
    en: 'Active Shift Status',
    mr: 'सक्रिय पाळी स्थिती',
    kn: 'ಸಕ್ರಿಯ ಪಾಳಿ ಸ್ಥಿತಿ',
  },
  modMilkOpenScanWorkspace: {
    en: 'Open Center Scan / Intake Entry',
    mr: 'स्कॅन / संकलन उघडा',
    kn: 'ಸ್ಕ್ಯಾನ್ / ಸಂಗ್ರಹ ತೆರೆಯಿರಿ',
  },
  modMilkHardwareStatusTitle: {
    en: 'Analyzer, Scale & Printer',
    mr: 'विश्लेषक, काटा व प्रिंटर',
    kn: 'ವಿಶ್ಲೇಷಕ, ತೂಕದ ಯಂತ್ರ ಮತ್ತು ಪ್ರಿಂಟರ್',
  },
  modMilkHardwareUnavailable: {
    en: 'Bluetooth milk analyzer, digital weighing scale & thermal printer pairing remain disabled until Phase 6.',
    mr: 'ब्लूटूथ दूध विश्लेषक, डिजिटल वजन काटा व प्रिंटर जोडणी टप्पा ६ मध्ये उपलब्ध होईल.',
    kn: 'ಬ್ಲೂಟೂತ್ ಹಾಲು ವಿಶ್ಲೇಷಕ, ತೂಕದ ಯಂತ್ರ ಮತ್ತು ಪ್ರಿಂಟರ್ ಜೋಡಣೆ ಹಂತ 6 ರಲ್ಲಿ ಲಭ್ಯವಾಗಲಿದೆ.',
  },
  modMilkRecentEntriesTitle: {
    en: 'Recent Shift Entries',
    mr: 'अलीकडील पाळी नोंदी',
    kn: 'ಇತ್ತೀಚಿನ ಪಾಳಿ ನಮೂದುಗಳು',
  },
  modMilkNoRecentEntries: {
    en: 'No collection entries returned in your current view.',
    mr: 'सध्याच्या दृश्यात कोणत्याही संकलन नोंदी उपलब्ध नाहीत.',
    kn: 'ಪ್ರಸ್ತುತ ನೋಟದಲ್ಲಿ ಯಾವುದೇ ಸಂಗ್ರಹ ನಮೂದುಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  modMilkUnitGuardNote: {
    en: 'Per-entry units are displayed individually; mixed kg and liter rows are never combined.',
    mr: 'प्रत्येक नोंदीचे एकक स्वतंत्र दर्शवले जाते; किलो व लिटरची एकत्र बेरीज केली जात नाही.',
    kn: 'ಪ್ರತಿ ನಮೂದಿನ ಘಟಕವನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ತೋರಿಸಲಾಗುತ್ತದೆ; ಕೆಜಿ ಮತ್ತು ಲೀಟರ್ ಮೊತ್ತವನ್ನು ಸೇರಿಸಲಾಗುವುದಿಲ್ಲ.',
  },
  modFarmersSearchPlaceholder: {
    en: 'Search farmer name or code...',
    mr: 'शेतकरी नाव किंवा कोड शोधा...',
    kn: 'ರೈತರ ಹೆಸರು ಅಥವಾ ಕೋಡ್ ಹುಡುಕಿ...',
  },
  modFarmersDirectoryTitle: {
    en: 'Registered Farmer Directory',
    mr: 'नोंदणीकृत शेतकरी यादी',
    kn: 'ನೋಂದಾಯಿತ ರೈತರ ಪಟ್ಟಿ',
  },
  modFarmersEmptyDirectory: {
    en: 'No farmers matched your current directory search.',
    mr: 'सध्याच्या शोधामध्ये कोणताही शेतकरी आढळला नाही.',
    kn: 'ಪ್ರಸ್ತುತ ಹುಡುಕಾಟದಲ್ಲಿ ಯಾವುದೇ ರೈತರು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  modFarmersMaskedPhoneLabel: {
    en: 'Phone (Masked)',
    mr: 'मोबाईल (सुरक्षित)',
    kn: 'ಫೋನ್ (ಮರೆಮಾಡಿದ)',
  },
  modFarmersPendingSectionTitle: {
    en: 'Pending Approvals Queue',
    mr: 'प्रलंबित मंजुरी रांग',
    kn: 'ಬಾಕಿ ಅನುಮೋದನೆ ಸರದಿ',
  },
  modFarmersOpenBiometrics: {
    en: 'Face & RFID Identity Desk',
    mr: 'चेहरा व RFID ओळख कक्ष',
    kn: 'ಮುಖ ಮತ್ತು RFID ಗುರುತಿನ ಕೇಂದ್ರ',
  },
  modBillingCyclesTitle: {
    en: 'Billing & Settlement Overview',
    mr: 'बिल व देयक आढावा',
    kn: 'ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಪಾವತಿ ಸಾರಾಂಶ',
  },
  modBillingBillsGenerated: {
    en: 'Generated Farmer Bills',
    mr: 'तयार झालेली शेतकरी बिले',
    kn: 'ರಚಿಸಿದ ರೈತ ಬಿಲ್‌ಗಳು',
  },
  modBillingEmptyBills: {
    en: 'No generated bills found in this dairy view.',
    mr: 'या डेअरी दृश्यात तयार केलेली बिले आढळली नाहीत.',
    kn: 'ಈ ಡೈರಿ ನೋಟದಲ್ಲಿ ಯಾವುದೇ ರಚಿಸಿದ ಬಿಲ್‌ಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  modBillingBatchesTitle: {
    en: 'Payout Batch Pipeline',
    mr: 'देयक गट स्थिती',
    kn: 'ಪಾವತಿ ಬ್ಯಾಚ್ ಸ್ಥಿತಿ',
  },
  modBillingPendingApprovalLabel: {
    en: 'Pending Approval',
    mr: 'मंजुरी प्रलंबित',
    kn: 'ಅನುಮೋದನೆ ಬಾಕಿ',
  },
  modBillingSettledSubmittedLabel: {
    en: 'Submitted / Settled',
    mr: 'सादर / पूर्ण',
    kn: 'ಸಲ್ಲಿಸಿದ / ಪೂರ್ಣಗೊಂಡ',
  },
  modBillingReadOnlyWriteNotice: {
    en: 'Bill generation, payout approval and bank settlement writes unlock in Phase 6.',
    mr: 'बिल निर्मिती, देयक मंजुरी व बँक निपटारा टप्पा ६ मध्ये उपलब्ध होईल.',
    kn: 'ಬಿಲ್ ರಚನೆ, ಪಾವತಿ ಅನುಮೋದನೆ ಮತ್ತು ಬ್ಯಾಂಕ್ ಪಾವತಿ ಹಂತ 6 ರಲ್ಲಿ ಲಭ್ಯವಿರುತ್ತದೆ.',
  },
  modAdvancesSummaryTitle: {
    en: 'Advances Summary',
    mr: 'उचल सारांश',
    kn: 'ಮುಂಗಡಗಳ ಸಾರಾಂಶ',
  },
  modAdvancesDisbursedLabel: {
    en: 'Total Disbursed',
    mr: 'एकूण वितरित',
    kn: 'ಒಟ್ಟು ವಿತರಿಸಿದ',
  },
  modAdvancesRecoveredLabel: {
    en: 'Recovered',
    mr: 'वसूल रक्कम',
    kn: 'ವಸೂಲಾದ ಮೊತ್ತ',
  },
  modAdvancesActiveLoansTitle: {
    en: 'Recent Advance Records',
    mr: 'अलीकडील उचल नोंदी',
    kn: 'ಇತ್ತೀಚಿನ ಮುಂಗಡ ನಮೂದುಗಳು',
  },
  modAdvancesEmptyList: {
    en: 'No advance records found.',
    mr: 'कोणतीही उचल नोंद आढळली नाही.',
    kn: 'ಯಾವುದೇ ಮುಂಗಡ ದಾಖಲೆಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  modLedgerCashBookTitle: {
    en: 'Cash & Bank Book Overview',
    mr: 'रोख व बँक खाते आढावा',
    kn: 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಾರಾಂಶ',
  },
  modLedgerCashBalanceLabel: {
    en: 'Net Cash Position',
    mr: 'निव्वळ रोख शिल्लक',
    kn: 'ನಿವ್ವಳ ನಗದು ಬಾಕಿ',
  },
  modLedgerBankBalanceLabel: {
    en: 'Net Bank Position',
    mr: 'निव्वळ बँक शिल्लक',
    kn: 'ನಿವ್ವಳ ಬ್ಯಾಂಕ್ ಬಾಕಿ',
  },
  modLedgerCreditDebitNote: {
    en: 'Credit and debit books are read-only here. Manual journal vouchers unlock in Phase 6.',
    mr: 'जमा व नावे नोंदी येथे फक्त पाहण्यासाठी आहेत. नवीन खतावणी नोंदी टप्पा ६ मध्ये.',
    kn: 'ಜಮಾ ಮತ್ತು ಖರ್ಚು ಖಾತೆಗಳು ಇಲ್ಲಿ ಓದಲು ಮಾತ್ರ. ಹೊಸ ನಮೂದುಗಳು ಹಂತ 6 ರಲ್ಲಿ.',
  },
  modBonusOverviewTitle: {
    en: 'Annual Bonus & Incentives',
    mr: 'वार्षिक बोनस व प्रोत्साहन',
    kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ಮತ್ತು ಪ್ರೋತ್ಸಾಹಧನ',
  },
  modBonusPeriodsCountLabel: {
    en: 'Bonus Periods',
    mr: 'बोनस हंगाम',
    kn: 'ಬೋನಸ್ ಅವಧಿಗಳು',
  },
  modBonusTotalAllocatedLabel: {
    en: 'Total Allocated',
    mr: 'एकूण तरतूद',
    kn: 'ಒಟ್ಟು ಹಂಚಿಕೆ',
  },
  modBonusCreditedLabel: {
    en: 'Posted to Ledger',
    mr: 'खात्यात जमा',
    kn: 'ಖಾತೆಗೆ ಜಮಾ',
  },
  modBonusPeriodsListTitle: {
    en: 'Configured Bonus Cycles',
    mr: 'निश्चित बोनस हंगाम',
    kn: 'ನಿಗದಿತ ಬೋನಸ್ ಅವಧಿಗಳು',
  },
  modBonusEmptyPeriods: {
    en: 'No bonus cycles configured yet.',
    mr: 'अद्याप कोणताही बोनस हंगाम निश्चित नाही.',
    kn: 'ಇನ್ನೂ ಯಾವುದೇ ಬೋನಸ್ ಅವಧಿ ನಿಗದಿಯಾಗಿಲ್ಲ.',
  },
  modStockOverviewTitle: {
    en: 'Feed & Store Inventory SKUs',
    mr: 'पशुखाद्य व साठा यादी',
    kn: 'ಮೇವು ಮತ್ತು ದಾಸ್ತಾನು ಪಟ್ಟಿ',
  },
  modStockTotalSkusLabel: {
    en: 'Active SKUs',
    mr: 'सक्रिय उत्पादने',
    kn: 'ಸಕ್ರಿಯ ಉತ್ಪನ್ನಗಳು',
  },
  modStockUnitGuardNote: {
    en: 'Each SKU retains its native base unit (kg, bag, L, pcs). Incompatible units are never combined.',
    mr: 'प्रत्येक उत्पादनाचे मूळ एकक (किलो, पोते, लिटर, नग) स्वतंत्र दाखवले जाते; वेगळी एकके एकत्र मोजली जात नाहीत.',
    kn: 'ಪ್ರತಿ ಉತ್ಪನ್ನವು ತನ್ನದೇ ಆದ ಮೂಲ ಘಟಕವನ್ನು (ಕೆಜಿ, ಚೀಲ, ಲೀ, ನಂ) ತೋರಿಸುತ್ತದೆ; ವಿಭಿನ್ನ ಘಟಕಗಳನ್ನು ಒಟ್ಟುಗೂಡಿಸಲಾಗಿಲ್ಲ.',
  },
  modStockEmptySkus: {
    en: 'No feed or store products found for this center.',
    mr: 'या केंद्रासाठी कोणतीही साठा उत्पादने आढळली नाहीत.',
    kn: 'ಈ ಕೇಂದ್ರಕ್ಕೆ ಯಾವುದೇ ದಾಸ್ತಾನು ಉತ್ಪನ್ನಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  modStockCurrentQtyLabel: {
    en: 'In Stock',
    mr: 'उपलब्ध साठा',
    kn: 'ಲಭ್ಯವಿರುವ ದಾಸ್ತಾನು',
  },
  modDispatchRetailTitle: {
    en: 'Retail Milk Sales',
    mr: 'किरकोळ दूध विक्री',
    kn: 'ಚಿಲ್ಲರೆ ಹಾಲು ಮಾರಾಟ',
  },
  modDispatchBulkTitle: {
    en: 'Bulk Tanker Dispatch',
    mr: 'मोठी वाहतूक व प्रेषण',
    kn: 'ಬಲ್ಕ್ ಟ್ಯಾಂಕರ್ ರವಾನೆ',
  },
  modDispatchOrdersCountLabel: {
    en: 'Entries',
    mr: 'नोंदी',
    kn: 'ನಮೂದುಗಳು',
  },
  modDispatchSettledLabel: {
    en: 'Settled Value',
    mr: 'मिळालेली रक्कम',
    kn: 'ಪಾವತಿಸಿದ ಮೊತ್ತ',
  },
  modReportsHubSubtitle: {
    en: 'Read-only reports & scope-enforced analytics',
    mr: 'मर्यादा-नियंत्रित अहवाल व विश्लेषण',
    kn: 'ವ್ಯಾಪ್ತಿ-ನಿರ್ಬಂಧಿತ ವರದಿಗಳು ಮತ್ತು ವಿಶ್ಲೇಷಣೆ',
  },
  modReportsCollectionSummary: {
    en: 'Collections Summary',
    mr: 'संकलन अहवाल',
    kn: 'ಸಂಗ್ರಹ ವರದಿ',
  },
  modReportsPnlSummary: {
    en: 'Profit & Loss Snapshot',
    mr: 'नफा-तोटा आढावा',
    kn: 'ಲಾಭ ಮತ್ತು ನಷ್ಟ ಸಾರಾಂಶ',
  },
  modReportsIncomeLabel: {
    en: 'Income',
    mr: 'उत्पन्न',
    kn: 'ಆದಾಯ',
  },
  modReportsExpenseLabel: {
    en: 'Expenses',
    mr: 'खर्च',
    kn: 'ವೆಚ್ಚ',
  },
  modReportsSurplusLabel: {
    en: 'Net Surplus',
    mr: 'निव्वळ शिल्लक',
    kn: 'ನಿವ್ವಳ ಉಳಿತಾಯ',
  },
  modReportsRestrictedSectionTitle: {
    en: 'Organization-Wide Restricted Reports',
    mr: 'संपूर्ण डेअरी प्रतिबंधित अहवाल',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ನಿರ್ಬಂಧಿತ ವರದಿಗಳು',
  },
  modReportsRestrictedSectionNote: {
    en: 'Server-side center filtering is not yet available on these 4 report endpoints. Center-scoped staff never query them.',
    mr: 'या ४ अहवालांसाठी केंद्र-निहाय सर्व्हर मर्यादा अद्याप उपलब्ध नाही. केंद्र-मर्यादित कर्मचारी यांना विनंती करत नाहीत.',
    kn: 'ಈ 4 ವರದಿಗಳಿಗೆ ಕೇಂದ್ರ-ವಾರು ಸರ್ವರ್ ಫಿಲ್ಟರ್ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ. ಕೇಂದ್ರ-ಸೀಮಿತ ಸಿಬ್ಬಂದಿ ಇವುಗಳನ್ನು ಪ್ರಶ್ನಿಸುವುದಿಲ್ಲ.',
  },
  modReportsMilkSalesTitle: {
    en: 'Milk Sales Report',
    mr: 'दूध विक्री अहवाल',
    kn: 'ಹಾಲು ಮಾರಾಟ ವರದಿ',
  },
  modReportsFarmerOutstandingTitle: {
    en: 'Farmer Outstanding',
    mr: 'शेतकरी बाकी रक्कम',
    kn: 'ರೈತರ ಬಾಕಿ ವರದಿ',
  },
  modReportsStaffActivityTitle: {
    en: 'Staff Activity Audit',
    mr: 'कर्मचारी कामकाज नोंद',
    kn: 'ಸಿಬ್ಬಂದಿ ಚಟುವಟಿಕೆ ವರದಿ',
  },
  modReportsDeviceHealthTitle: {
    en: 'Device Health Report',
    mr: 'उपकरण स्थिती अहवाल',
    kn: 'ಸಾಧನ ಆರೋಗ್ಯ ವರದಿ',
  },
  modReportsStatusRestrictedCenter: {
    en: 'Restricted · Center Scope',
    mr: 'प्रतिबंधित · केंद्र स्तर',
    kn: 'ನಿರ್ಬಂಧಿತ · ಕೇಂದ್ರ ವ್ಯಾಪ್ತಿ',
  },
  modReportsStatusOrgAvailable: {
    en: 'Org-Wide Report Guarded',
    mr: 'संपूर्ण डेअरी अहवाल संरक्षित',
    kn: 'ಸಂಪೂರ್ಣ ಡೈರಿ ವರದಿ ಸುರಕ್ಷಿತ',
  },
  modRatesOverviewTitle: {
    en: 'Active Rate Charts',
    mr: 'लागू दरपत्रके',
    kn: 'ಸಕ್ರಿಯ ದರ ಪಟ್ಟಿಗಳು',
  },
  modRatesEmptyCharts: {
    en: 'No rate charts available in your authorized scope.',
    mr: 'तुमच्या कार्यक्षेत्रात कोणतेही दरपत्रक उपलब्ध नाही.',
    kn: 'ನಿಮ್ಮ ಅಧಿಕೃತ ವ್ಯಾಪ್ತಿಯಲ್ಲಿ ಯಾವುದೇ ದರ ಪಟ್ಟಿ ಲಭ್ಯವಿಲ್ಲ.',
  },
  modRatesBaseRateLabel: {
    en: 'Base Rate',
    mr: 'मूळ दर',
    kn: 'ಮೂಲ ದರ',
  },
  modRatesReadOnlyNotice: {
    en: 'Draft creation, approval & publishing of rate charts require Phase 6 workflows.',
    mr: 'नवीन दरपत्रक निर्मिती, मंजुरी व प्रकाशन टप्पा ६ मध्ये उपलब्ध होईल.',
    kn: 'ಹೊಸ ದರ ಪಟ್ಟಿ ರಚನೆ, ಅನುಮೋದನೆ ಮತ್ತು ಪ್ರಕಟಣೆ ಹಂತ 6 ರಲ್ಲಿ ಲಭ್ಯವಿರುತ್ತದೆ.',
  },
  modIdentityReadinessTitle: {
    en: 'Biometric & RFID Readiness',
    mr: 'बायोमेट्रिक व RFID सज्जता',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಮತ್ತು RFID ಸಿದ್ಧತೆ',
  },
  modIdentityReadyBadge: {
    en: 'READY',
    mr: 'तयार',
    kn: 'ಸಿದ್ಧ',
  },
  modIdentityPendingBadge: {
    en: 'STANDBY',
    mr: 'प्रतीक्षेत',
    kn: 'ಕಾಯುತ್ತಿದೆ',
  },
  modIdentityEnrollmentEntryTitle: {
    en: 'Identity Entry Points',
    mr: 'ओळख कार्यपद्धती मार्ग',
    kn: 'ಗುರುತಿನ ವಿಭಾಗದ ಮಾರ್ಗಗಳು',
  },
  modIdentityOpenFarmersDir: {
    en: 'Open Farmer Directory',
    mr: 'शेतकरी यादी उघडा',
    kn: 'ರೈತರ ಪಟ್ಟಿ ತೆರೆಯಿರಿ',
  },
  modIdentityNoWritesNotice: {
    en: 'Biometric face capture & RFID card issuance remain read-only here until Phase 6.',
    mr: 'चेहरा नोंदणी व RFID कार्ड देणे टप्पा ६ पर्यंत फक्त पाहण्यासाठी आहे.',
    kn: 'ಮುಖ ನೋಂದಣಿ ಮತ್ತು RFID ಕಾರ್ಡ್ ಹಂಚಿಕೆ ಹಂತ 6 ರವರೆಗೆ ಓದಲು ಮಾತ್ರ.',
  },
  modSettingsWorkspaceTitle: {
    en: 'Dairy & Center Context',
    mr: 'डेअरी व केंद्र माहिती',
    kn: 'ಡೈರಿ ಮತ್ತು ಕೇಂದ್ರದ ಮಾಹಿತಿ',
  },
  modSettingsLanguageTitle: {
    en: 'App Language',
    mr: 'अ‍ॅप भाषा',
    kn: 'ಆ್ಯಪ್ ಭಾಷೆ',
  },
  modSettingsPermissionsTitle: {
    en: 'Server-Issued Permissions',
    mr: 'सर्व्हर-मंजूर अधिकार',
    kn: 'ಸರ್ವರ್-ನೀಡಿದ ಅನುಮತಿಗಳು',
  },
  modSettingsSecurityEntry: {
    en: 'Personal Device Security',
    mr: 'वैयक्तिक उपकरण सुरक्षा',
    kn: 'ವೈಯಕ್ತಿಕ ಸಾಧನ ಭದ್ರತೆ',
  },
  modSettingsHardwarePreview: {
    en: 'Printer & Analyzer Config Preview',
    mr: 'प्रिंटर व विश्लेषक जोडणी आढावा',
    kn: 'ಪ್ರಿಂಟರ್ ಮತ್ತು ವಿಶ್ಲೇಷಕ ಸೆಟ್ಟಿಂಗ್ಸ್ ಪೂರ್ವವೀಕ್ಷಣೆ',
  },
  staffSupportTitle: {
    en: 'Support Helpdesk',
    mr: 'मदत व तक्रार कक्ष',
    kn: 'ಸಹಾಯ ಮತ್ತು ದೂರು ಕೇಂದ್ರ',
  },
  staffSupportSlaTitle: {
    en: 'Service & SLA Snapshot',
    mr: 'सेवा व वेळेचा आढावा',
    kn: 'ಸೇವೆ ಮತ್ತು SLA ಸಾರಾಂಶ',
  },
  staffSupportEmptyQueue: {
    en: 'No tickets in your authorized queue.',
    mr: 'तुमच्या विभागामध्ये कोणतीही तक्रार नाही.',
    kn: 'ನಿಮ್ಮ ಅಧಿಕೃತ ಸರದಿಯಲ್ಲಿ ಯಾವುದೇ ಟಿಕೆಟ್‌ಗಳಿಲ್ಲ.',
  },
  staffSupportNoAnalyticsPerm: {
    en: 'SLA summary metrics require helpdesk management permission.',
    mr: 'SLA सारांशासाठी मदत कक्ष व्यवस्थापन अधिकार आवश्यक आहे.',
    kn: 'SLA ಸಾರಾಂಶಕ್ಕಾಗಿ ಸಹಾಯ ಕೇಂದ್ರ ನಿರ್ವಹಣಾ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ.',
  },
  // === Phase 4.6 Complete Trilingual Additions ===
  commonBack: { en: 'Back', mr: 'मागे', kn: 'ಹಿಂದೆ' },
  commonCancel: { en: 'Cancel', mr: 'रद्द करा', kn: 'ರದ್ದುಮಾಡಿ' },
  commonConfirm: { en: 'Confirm', mr: 'निश्चित करा', kn: 'ದೃಢೀಕರಿಸಿ' },
  commonSave: { en: 'Save', mr: 'जतन करा', kn: 'ಉಳಿಸಿ' },
  commonClose: { en: 'Close', mr: 'बंद करा', kn: 'ಮುಚ್ಚಿ' },
  commonOk: { en: 'OK', mr: 'ठीक आहे', kn: 'ಸರಿ' },
  commonErrorTitle: { en: 'Error', mr: 'त्रुटी', kn: 'ದೋಷ' },
  commonSuccessTitle: { en: 'Success', mr: 'यशस्वी', kn: 'ಯಶಸ್ವಿ' },
  commonWarningTitle: { en: 'Notice', mr: 'सूचना', kn: 'ಸೂಚನೆ' },
  commonDone: { en: 'Done', mr: 'पूर्ण झाले', kn: 'ಮುಗಿದಿದೆ' },
  commonAll: { en: 'All', mr: 'सर्व', kn: 'ಎಲ್ಲಾ' },
  commonToday: { en: 'Today', mr: 'आज', kn: 'ಇಂದು' },
  commonCustom: { en: 'Custom', mr: 'कस्टम', kn: 'ಕಸ್ಟಮ್' },
  commonActiveBadge: { en: 'ACTIVE', mr: 'सक्रिय', kn: 'ಸಕ್ರಿಯ' },
  commonInactiveBadge: { en: 'INACTIVE', mr: 'निष्क्रिय', kn: 'ನಿಷ್ಕ್ರಿಯ' },
  commonPendingBadge: { en: 'PENDING', mr: 'प्रलंबित', kn: 'ಬಾಕಿ ಇದೆ' },
  commonApprovedBadge: { en: 'APPROVED', mr: 'मंजूर', kn: 'ಅನುಮೋದಿತ' },
  commonRejectedBadge: { en: 'REJECTED', mr: 'नाकारले', kn: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ' },
  commonRevokedBadge: { en: 'REVOKED', mr: 'रद्द केले', kn: 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ' },
  commonPrimaryBadge: { en: 'PRIMARY', mr: 'मुख्य', kn: 'ಪ್ರಾಥಮಿಕ' },
  commonSecondaryBadge: { en: 'SECONDARY', mr: 'दुय्यम', kn: 'ದ್ವಿತೀಯ' },
  commonPaidBadge: { en: 'PAID', mr: 'दिलेले', kn: 'ಪಾವತಿಸಲಾಗಿದೆ' },
  commonSettledBadge: { en: 'SETTLED', mr: 'निकाली', kn: 'ಇತ್ಯರ್ಥಗೊಂಡಿದೆ' },
  commonUnpaidBadge: { en: 'UNPAID', mr: 'थकीत', kn: 'ಪಾವತಿಸಿಲ್ಲ' },
  commonPartialBadge: { en: 'PARTIALLY PAID', mr: 'अंशतः दिलेले', kn: 'ಭಾಗಶಃ ಪಾವತಿ' },
  commonDraftBadge: { en: 'DRAFT', mr: 'मसुदा', kn: 'ಕರಡು' },
  commonOnlineBadge: { en: 'ONLINE', mr: 'ऑनलाइन', kn: 'ಆನ್‌ಲೈನ್' },
  commonOfflineBadge: { en: 'OFFLINE', mr: 'ऑफलाइन', kn: 'ಆಫ್‌ಲೈನ್' },
  commonClear: { en: 'Clear', mr: 'साफ करा', kn: 'ತೆರವುಗೊಳಿಸಿ' },
  commonSubmit: { en: 'Submit', mr: 'पाठवा', kn: 'ಸಲ್ಲಿಸಿ' },
  commonSubmitting: { en: 'Submitting...', mr: 'पाठवत आहे...', kn: 'ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ...' },
  commonVerifying: { en: 'Verifying...', mr: 'पडताळणी सुरू आहे...', kn: 'ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...' },
  commonNotAvailable: { en: 'N/A', mr: 'उपलब्ध नाही', kn: 'ಲಭ್ಯವಿಲ್ಲ' },

  // Splash & Branding
  splashLine1: { en: 'Building a Smarter', mr: 'अधिक स्मार्ट', kn: 'ಚುರುಕಾದ ಡೈರಿ' },
  splashLine2: { en: 'Dairy Ecosystem', mr: 'दुग्ध व्यवसाय', kn: 'ವ್ಯವಸ್ಥೆಯನ್ನು ಒಟ್ಟಿಗೆ' },
  splashLine3: { en: 'Together', mr: 'घडवूया एकत्र', kn: 'ನಿರ್ಮಿಸೋಣ' },
  splashLoadingText: { en: 'Loading...', mr: 'लोड होत आहे...', kn: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ...' },
  splashTaglineText: {
    en: 'Smart Dairy Transparency',
    mr: 'स्मार्ट दुग्ध पारदर्शकता',
    kn: 'ಸ್ಮಾರ್ಟ್ ಡೈರಿ ಪಾರದರ್ಶಕತೆ',
  },
  splashLogoA11y: {
    en: 'DDFarm Smart Dairy Transparency Logo',
    mr: 'DDFarm स्मार्ट दुग्ध पारदर्शकता लोगो',
    kn: 'DDFarm ಸ್ಮಾರ್ಟ್ ಡೈರಿ ಪಾರದರ್ಶಕತೆ ಲೋಗೋ',
  },
  brandSwitchLanguageA11y: {
    en: 'Switch language to {language}',
    mr: 'भाषा {language} मध्ये बदला',
    kn: 'ಭಾಷೆಯನ್ನು {language} ಗೆ ಬದಲಾಯಿಸಿ',
  },

  // Design System
  navGoBackA11y: { en: 'Go back', mr: 'मागे जा', kn: 'ಹಿಂದಕ್ಕೆ ಹೋಗಿ' },
  animalSelectorLabel: {
    en: 'Cattle / Animal Type',
    mr: 'जनावराचा प्रकार (गाय / म्हैस)',
    kn: 'ಪಶು / ಪ್ರಾಣಿ ಪ್ರಕಾರ',
  },
  animalCowLabel: { en: 'Cow', mr: 'गाय', kn: 'ಹಸು' },
  animalBuffaloLabel: { en: 'Buffalo', mr: 'म्हैस', kn: 'ಎಮ್ಮೆ' },
  animalBothLabel: { en: 'Both', mr: 'दोन्ही', kn: 'ಎರಡೂ' },
  stateLoadingDefault: {
    en: 'Loading data...',
    mr: 'माहिती लोड होत आहे...',
    kn: 'ಮಾಹಿತಿ ಲೋಡ್ ಆಗುತ್ತಿದೆ...',
  },
  stateErrorDefaultTitle: {
    en: 'Something went wrong',
    mr: 'काहीतरी तांत्रिक अडचण आली',
    kn: 'ಏನೋ ದೋಷ ಸಂಭವಿಸಿದೆ',
  },
  stateTryAgainBtn: {
    en: 'Try Again',
    mr: 'पुन्हा प्रयत्न करा',
    kn: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
  },

  // Context & Dairy Modals
  ctxModalDairyFallback: {
    en: 'Dairy Cooperative',
    mr: 'दुग्ध सहकारी संस्था',
    kn: 'ಹಾಲು ಉತ್ಪಾದಕರ ಸಹಕಾರ ಸಂಘ',
  },
  ctxModalCodePrefix: { en: 'Code', mr: 'कोड', kn: 'ಕೋಡ್' },
  ctxModalSwitchFailed: {
    en: 'Failed to switch account context.',
    mr: 'खाते संदर्भ बदलताना त्रुटी आली.',
    kn: 'ಖಾತೆ ಸಂದರ್ಭ ಬದಲಾಯಿಸಲು ವಿಫಲವಾಗಿದೆ.',
  },
  dairySwitchTitle: {
    en: 'Switch Dairy Account',
    mr: 'डेअरी खाते बदला',
    kn: 'ಡೈರಿ ಖಾತೆ ಬದಲಾಯಿಸಿ',
  },
  dairySwitchSubtitle: {
    en: 'Select which cooperative your app connects to:',
    mr: 'तुमचे अ‍ॅप कोणत्या डेअरी संस्थेशी जोडायचे ते निवडा:',
    kn: 'ನಿಮ್ಮ ಅಪ್ಲಿಕೇಶನ್ ಯಾವ ಸಹಕಾರಿ ಡೈರಿಗೆ ಸಂಪರ್ಕಿಸಬೇಕು ಎಂದು ಆಯ್ಕೆಮಾಡಿ:',
  },
  dairySwitchEmpty: {
    en: 'No additional dairy memberships found.',
    mr: 'इतर कोणत्याही डेअरीचे सभासदत्व आढळले नाही.',
    kn: 'ಯಾವುದೇ ಹೆಚ್ಚುವರಿ ಡೈರಿ ಸದಸ್ಯತ್ವಗಳು ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  dairySwitchConfirmTitle: {
    en: 'Dairy Switched',
    mr: 'डेअरी यशस्वीरित्या बदलली',
    kn: 'ಡೈರಿ ಬದಲಾಯಿಸಲಾಗಿದೆ',
  },
  dairySwitchConfirmMsg: {
    en: 'Now viewing {dairyName}',
    mr: 'आता {dairyName} मधील माहिती दिसत आहे',
    kn: 'ಈಗ {dairyName} ವಿವರಗಳನ್ನು ನೋಡುತ್ತಿದ್ದೀರಿ',
  },
  dairySwitchFailedMsg: {
    en: 'Could not switch dairy. Please try again.',
    mr: 'डेअरी बदलता आली नाही. कृपया पुन्हा प्रयत्न करा.',
    kn: 'ಡೈರಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  dairySwitchJoinAnotherBtn: {
    en: '+ Register at Another Dairy',
    mr: '+ नवीन डेअरीमध्ये नोंदणी करा',
    kn: '+ ಮತ್ತೊಂದು ಡೈರಿಯಲ್ಲಿ ನೋಂದಾಯಿಸಿ',
  },

  // Device Security View
  secActiveDevicesHeading: {
    en: 'Active Devices',
    mr: 'सक्रिय उपकरणे',
    kn: 'ಸಕ್ರಿಯ ಸಾಧನಗಳು',
  },
  secMaxTwoActiveBadge: {
    en: 'MAX 2 ACTIVE',
    mr: 'कमाल २ सक्रिय',
    kn: 'ಗರಿಷ್ಠ 2 ಸಕ್ರಿಯ',
  },
  secSlotAvailableBadge: {
    en: 'SLOT AVAILABLE',
    mr: 'स्लॉट उपलब्ध',
    kn: 'ಸ್ಲಾಟ್ ಲಭ್ಯವಿದೆ',
  },
  secNoPrimaryBound: {
    en: 'No Primary device bound yet. Sign in from your own handset to register.',
    mr: 'अद्याप मुख्य डिव्हाइस जोडलेले नाही. नोंदणी करण्यासाठी तुमच्या स्वतःच्या फोनवरून लॉगिन करा.',
    kn: 'ಇನ್ನೂ ಪ್ರಾಥಮಿಕ ಸಾಧನವನ್ನು ಜೋಡಿಸಲಾಗಿಲ್ಲ. ನೋಂದಾಯಿಸಲು ನಿಮ್ಮ ಸ್ವಂತ ಫೋನ್‌ನಿಂದ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  },
  secSlotOpenTitle: {
    en: 'Available slot for one secondary phone',
    mr: 'एका दुय्यम फोनसाठी जागा उपलब्ध आहे',
    kn: 'ಒಂದು ದ್ವಿತೀಯ ಫೋನ್‌ಗಾಗಿ ಸ್ಥಳ ಲಭ್ಯವಿದೆ',
  },
  secSlotOpenDesc: {
    en: 'You may sign in on one secondary device (maximum 2 active devices total).',
    mr: 'तुम्ही एका दुय्यम फोनवर लॉगिन करू शकता (एकूण कमाल २ सक्रिय उपकरणे).',
    kn: 'ನೀವು ಒಂದು ದ್ವಿತೀಯ ಸಾಧನದಲ್ಲಿ ಸೈನ್ ಇನ್ ಮಾಡಬಹುದು (ಒಟ್ಟು ಗರಿಷ್ಠ 2 ಸಕ್ರಿಯ ಸಾಧನಗಳು).',
  },
  secRecentRevokedTitle: {
    en: 'Recent Revoked Devices',
    mr: 'अलीकडे रद्द केलेली उपकरणे',
    kn: 'ಇತ್ತೀಚೆಗೆ ರದ್ದುಗೊಳಿಸಲಾದ ಸಾಧನಗಳು',
  },
  secPrimaryRecoveryDesc: {
    en: 'If your primary phone is lost, damaged, or stolen, recover access cleanly using OTP verification.',
    mr: 'तुमचा मुख्य फोन हरवला, खराब झाला किंवा चोरीला गेला असल्यास, OTP पडताळणीद्वारे पुन्हा प्रवेश मिळवा.',
    kn: 'ನಿಮ್ಮ ಪ್ರಾಥಮಿಕ ಫೋನ್ ಕಳೆದುಹೋದರೆ ಅಥವಾ ಹಾನಿಗೊಳಗಾದರೆ, OTP ಪರಿಶೀಲನೆಯ ಮೂಲಕ ಪ್ರವೇಶವನ್ನು ಮರಳಿ ಪಡೆಯಿರಿ.',
  },
  secRevokeModalTitle: {
    en: 'Revoke Secondary Device?',
    mr: 'दुय्यम डिव्हाइस रद्द करायचे का?',
    kn: 'ದ್ವಿತೀಯ ಸಾಧನವನ್ನು ರದ್ದುಗೊಳಿಸಬೇಕೇ?',
  },
  secRevokeModalDesc: {
    en: 'That handset will be signed out immediately and can no longer access your account until re-authorized.',
    mr: 'ते उपकरण ताबडतोब लॉगआउट केले जाईल आणि पुन्हा परवानगी दिल्याशिवाय खात्यात प्रवेश करू शकणार नाही.',
    kn: 'ಆ ಸಾಧನವು ತಕ್ಷಣವೇ ಸೈನ್ ಔಟ್ ಆಗುತ್ತದೆ ಮತ್ತು ಮರು-ಅಧಿಕಾರ ನೀಡುವವರೆಗೆ ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಪ್ರವೇಶಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  },
  secRevokeConfirmBtn: {
    en: 'Revoke Device',
    mr: 'डिव्हाइस रद्द करा',
    kn: 'ಸಾಧನ ರದ್ದುಮಾಡಿ',
  },
  secRevokeSuccessMsg: {
    en: 'Secondary device revoked cleanly.',
    mr: 'दुय्यम डिव्हाइस यशस्वीरित्या रद्द केले.',
    kn: 'ದ್ವಿತೀಯ ಸಾಧನವನ್ನು ಯಶಸ್ವಿಯಾಗಿ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.',
  },
  secRevokeFailedMsg: {
    en: 'Failed to revoke secondary device.',
    mr: 'दुय्यम डिव्हाइस रद्द करता आले नाही.',
    kn: 'ದ್ವಿತೀಯ ಸಾಧನವನ್ನು ರದ್ದುಗೊಳಿಸಲು ವಿಫಲವಾಗಿದೆ.',
  },
  secPrimaryDeviceFallback: { en: 'Primary Phone', mr: 'मुख्य फोन', kn: 'ಪ್ರಾಥಮಿಕ ಫೋನ್' },
  secSecondaryDeviceFallback: { en: 'Secondary Phone', mr: 'दुय्यम फोन', kn: 'ದ್ವಿತೀಯ ಫೋನ್' },
  secUnknownDeviceFallback: { en: 'Device', mr: 'डिव्हाइस', kn: 'ಸಾಧನ' },
  secRevokeReasonLabel: {
    en: 'Reason (Optional)',
    mr: 'कारण (ऐच्छिक)',
    kn: 'ಕಾರಣ (ಐಚ್ಛಿಕ)',
  },
  secRevokeReasonPlaceholder: {
    en: 'e.g. Changed phone or gave away old tablet',
    mr: 'उदा. नवीन फोन घेतला किंवा जुना फोन बदलला',
    kn: 'ಉದಾ. ಫೋನ್ ಬದಲಾಯಿಸಲಾಗಿದೆ ಅಥವಾ ಹಳೆಯ ಟ್ಯಾಬ್ಲೆಟ್ ನೀಡಲಾಗಿದೆ',
  },
  secRevokeModalPrompt: {
    en: 'Remove "{deviceName}" ({maskedId})? Its active sessions will terminate immediately without affecting your dairy account.',
    mr: '"{deviceName}" ({maskedId}) काढायचे का? तुमचे डेअरी खाते सुरक्षित राहील आणि त्या डिव्हाइसवरील लॉगिन लगेच बंद होईल.',
    kn: '"{deviceName}" ({maskedId}) ಅನ್ನು ತೆಗೆದುಹಾಕಬೇಕೇ? ನಿಮ್ಮ ಡೈರಿ ಖಾತೆಗೆ ಧಕ್ಕೆಯಾಗದಂತೆ ಅದರ ಸೆಷನ್‌ಗಳು ತಕ್ಷಣವೇ ಕೊನೆಗೊಳ್ಳುತ್ತವೆ.',
  },

  // Unified & Legacy Auth Screens
  authOtpTitleBar: {
    en: 'OTP Verification',
    mr: 'OTP पडताळणी',
    kn: 'OTP ಪರಿಶೀಲನೆ',
  },
  authBackToSignInBtn: {
    en: 'Back to Sign In',
    mr: 'लॉगिनकडे परत जा',
    kn: 'ಸೈನ್ ಇನ್‌ಗೆ ಹಿಂತಿರುಗಿ',
  },
  authMembershipStatusTitle: {
    en: 'Membership Status',
    mr: 'सदस्यत्व स्थिती',
    kn: 'ಸದಸ್ಯತ್ವದ ಸ್ಥಿತಿ',
  },
  authStaffDairySelectTitle: {
    en: 'Select Staff Dairy',
    mr: 'स्टाफ डेअरी निवडा',
    kn: 'ಸಿಬ್ಬಂದಿ ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ',
  },
  authStaffCenterScopeLabel: {
    en: 'Center Scope',
    mr: 'केंद्र कार्यक्षेत्र',
    kn: 'ಕೇಂದ್ರ ವ್ಯಾಪ್ತಿ',
  },
  authOtpResendWaitFormatted: {
    en: 'Resend in {seconds}s',
    mr: '{seconds} सेकंदात पुन्हा पाठवा',
    kn: '{seconds} ಸೆಕೆಂಡ್‌ಗಳಲ್ಲಿ ಮರುಕಳುಹಿಸಿ',
  },
  authRecoveryOtpLabel: {
    en: '6-Digit Recovery OTP',
    mr: '६-अंकी रिकव्हरी OTP',
    kn: '6-ಅಂಕಿಯ ಮರುಪಡೆಯುವಿಕೆ OTP',
  },
  authRecoveryReasonPlaceholder: {
    en: 'e.g. Lost old phone or replaced handset',
    mr: 'उदा. जुना फोन हरवला किंवा नवीन फोन घेतला',
    kn: 'ಉದಾ. ಹಳೆಯ ಫೋನ್ ಕಳೆದುಹೋಗಿದೆ ಅಥವಾ ಬದಲಾಯಿಸಲಾಗಿದೆ',
  },
  authRecoveryInvalidOtpErr: {
    en: 'Enter the 6-digit recovery OTP.',
    mr: '६-अंकी रिकव्हरी OTP प्रविष्ट करा.',
    kn: '6-ಅಂಕಿಯ ಮರುಪಡೆಯುವಿಕೆ OTP ನಮೂದಿಸಿ.',
  },
  authRecoverySuccessTitle: {
    en: 'Primary Device Recovered',
    mr: 'मुख्य डिव्हाइस पुनर्प्राप्त झाले',
    kn: 'ಪ್ರಾಥಮಿಕ ಸಾಧನವನ್ನು ಮರುಪಡೆಯಲಾಗಿದೆ',
  },
  authRecoverySuccessMsg: {
    en: 'Your old primary device slot has been retired. Sign in again with your mobile OTP to bind this handset.',
    mr: 'तुमचे जुने मुख्य डिव्हाइस बंद करण्यात आले आहे. हे डिव्हाइस जोडण्यासाठी पुन्हा मोबाइल OTP द्वारे लॉगिन करा.',
    kn: 'ನಿಮ್ಮ ಹಳೆಯ ಪ್ರಾಥಮಿಕ ಸಾಧನವನ್ನು ನಿವೃತ್ತಿಗೊಳಿಸಲಾಗಿದೆ. ಈ ಸಾಧನವನ್ನು ಜೋಡಿಸಲು ಮೊಬೈಲ್ OTP ಮೂಲಕ ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  },
  authInviteHeaderTitle: {
    en: 'Staff Account Activation',
    mr: 'स्टाफ खाते सक्रियकरण',
    kn: 'ಸಿಬ್ಬಂದಿ ಖಾತೆ ಸಕ್ರಿಯಗೊಳಿಸುವಿಕೆ',
  },
  authInviteCodeLabel: {
    en: 'Invite Token / Code',
    mr: 'निमंत्रण कोड (Invite Code)',
    kn: 'ಆಮಂತ್ರಣ ಕೋಡ್ (Invite Code)',
  },
  authInviteValidateBtn: {
    en: 'Validate Invite',
    mr: 'निमंत्रण तपासा',
    kn: 'ಆಮಂತ್ರಣ ಪರಿಶೀಲಿಸಿ',
  },
  authInviteActivateBtn: {
    en: 'Activate Staff Account',
    mr: 'स्टाफ खाते सक्रिय करा',
    kn: 'ಸಿಬ್ಬಂದಿ ಖಾತೆ ಸಕ್ರಿಯಗೊಳಿಸಿ',
  },
  authInviteValidatedTitle: {
    en: 'Verified Staff Invitation',
    mr: 'पडताळलेले स्टाफ निमंत्रण',
    kn: 'ಪರಿಶೀಲಿಸಿದ ಸಿಬ್ಬಂದಿ ಆಮಂತ್ರಣ',
  },
  authInviteSuccessTitle: {
    en: 'Staff Account Activated',
    mr: 'स्टाफ खाते सक्रिय झाले',
    kn: 'ಸಿಬ್ಬಂದಿ ಖಾತೆ ಸಕ್ರಿಯಗೊಂಡಿದೆ',
  },
  authInviteBackLoginBtn: {
    en: 'Sign In to Activated Account',
    mr: 'सक्रिय केलेल्या खात्यावर लॉगिन करा',
    kn: 'ಸಕ್ರಿಯಗೊಂಡ ಖಾತೆಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ',
  },
  authRegisterNewDairyBtn: {
    en: '+ Register at Another Dairy',
    mr: '+ नवीन डेअरीत नोंदणी करा',
    kn: '+ ಮತ್ತೊಂದು ಡೈರಿಯಲ್ಲಿ ನೋಂದಾಯಿಸಿ',
  },
  authVerifySmsSentPrefix: {
    en: 'Enter 6-digit OTP sent to +91 {phone}',
    mr: '+91 {phone} वर पाठवलेला ६-अंकी OTP टाका',
    kn: '+91 {phone} ಗೆ ಕಳುಹಿಸಲಾದ 6-ಅಂಕಿಯ OTP ನಮೂದಿಸಿ',
  },
  authVerifyOtpFallbackErr: {
    en: 'OTP verification failed. Please check the code and retry.',
    mr: 'OTP पडताळणी अयशस्वी झाली. कृपया कोड तपासून पुन्हा प्रयत्न करा.',
    kn: 'OTP ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೋಡ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  authLegacySelectTitle: {
    en: 'Choose Active Dairy',
    mr: 'सक्रिय डेअरी निवडा',
    kn: 'ಸಕ್ರಿಯ ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ',
  },
  authLegacySelectSub: {
    en: 'Tap a dairy cooperative membership to continue.',
    mr: 'पुढे जाण्यासाठी तुमचे डेअरी खाते निवडा.',
    kn: 'ಮುಂದುವರಿಸಲು ನಿಮ್ಮ ಡೈರಿ ಸದಸ್ಯತ್ವವನ್ನು ಟ್ಯಾಪ್ ಮಾಡಿ.',
  },
  authLegacyFarmerCodePrefix: {
    en: 'Farmer Code',
    mr: 'शेतकरी कोड',
    kn: 'ರೈತ ಕೋಡ್',
  },
  authSwitchAccountErr: {
    en: 'Unable to activate selected account context right now.',
    mr: 'निवडलेले खाते सध्या सक्रिय करता येत नाही.',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಖಾತೆ ಸಂದರ್ಭವನ್ನು ಇದೀಗ ಸಕ್ರಿಯಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ.',
  },
  authOtpRequestErr: {
    en: 'Failed to request OTP. Please check your connection and try again.',
    mr: 'OTP पाठवण्यात अडचण आली. कृपया इंटरनेट तपासा व पुन्हा प्रयत्न करा.',
    kn: 'OTP ಕಳುಹಿಸಲು ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  authEmptyContextsMsg: {
    en: 'No verified account contexts found. Return to sign in and request a fresh OTP.',
    mr: 'कोणतेही पडताळलेले खाते आढळले नाही. लॉगिनवर परत जा व नवीन OTP मिळवा.',
    kn: 'ಯಾವುದೇ ಪರಿಶೀಲಿಸಿದ ಖಾತೆ ಸಂದರ್ಭಗಳು ಕಂಡುಬಂದಿಲ್ಲ. ಸೈನ್ ಇನ್‌ಗೆ ಹಿಂತಿರುಗಿ ಹೊಸ OTP ಪಡೆಯಿರಿ.',
  },
  authStaffHeaderSub: { en: 'DDFarm Staff', mr: 'DDFarm स्टाफ', kn: 'DDFarm ಸಿಬ್ಬಂದಿ' },
  authStaffSelectRequiredErr: {
    en: 'Select a dairy organization to continue.',
    mr: 'पुढे जाण्यासाठी डेअरी संस्था निवडा.',
    kn: 'ಮುಂದುವರಿಸಲು ಡೈರಿ ಸಂಸ್ಥೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
  },
  authStaffDairyFallbackName: {
    en: 'Dairy Organization',
    mr: 'दुग्ध संस्था',
    kn: 'ಡೈರಿ ಸಂಸ್ಥೆ',
  },
  authStaffAllCentersLabel: {
    en: 'All Dairy Centers',
    mr: 'सर्व संकलन केंद्रे',
    kn: 'ಎಲ್ಲಾ ಡೈರಿ ಕೇಂದ್ರಗಳು',
  },
  authRecoveryHeaderSub: {
    en: 'DDFarm Account Security',
    mr: 'DDFarm खाते सुरक्षा',
    kn: 'DDFarm ಖಾತೆ ಭದ್ರತೆ',
  },
  authRecoverySendOtpErr: {
    en: 'Failed to send recovery OTP.',
    mr: 'रिकव्हरी OTP पाठवता आला नाही.',
    kn: 'ಮರುಪಡೆಯುವಿಕೆ OTP ಕಳುಹಿಸಲು ವಿಫಲವಾಗಿದೆ.',
  },
  authRecoveryReasonReqErr: {
    en: 'Please enter a short reason for revoking your lost Primary device.',
    mr: 'हरवलेले मुख्य डिव्हाइस रद्द करण्याचे थोडक्यात कारण लिहा.',
    kn: 'ನಿಮ್ಮ ಕಳೆದುಹೋದ ಪ್ರಾಥಮಿಕ ಸಾಧನವನ್ನು ರದ್ದುಗೊಳಿಸಲು ದಯವಿಟ್ಟು ಸಣ್ಣ ಕಾರಣವನ್ನು ನಮೂದಿಸಿ.',
  },
  authRecoveryFailedErr: {
    en: 'Primary device recovery failed.',
    mr: 'मुख्य डिव्हाइस पुनर्प्राप्ती अयशस्वी झाली.',
    kn: 'ಪ್ರಾಥಮಿಕ ಸಾಧನ ಮರುಪಡೆಯುವಿಕೆ ವಿಫಲವಾಗಿದೆ.',
  },
  authInviteHeaderSub: {
    en: 'DDFarm Authorized Invitation',
    mr: 'DDFarm अधिकृत निमंत्रण',
    kn: 'DDFarm ಅಧಿಕೃತ ಆಮಂತ್ರಣ',
  },
  authInviteActivatedBadge: {
    en: 'ACTIVATED',
    mr: 'सक्रिय झाले',
    kn: 'ಸಕ್ರಿಯಗೊಂಡಿದೆ',
  },
  authInviteTokenPlaceholder: {
    en: 'Paste single-use invitation token',
    mr: 'एकदा वापरण्याचा निमंत्रण टोकन येथे पेस्ट करा',
    kn: 'ಒಂದು-ಬಾರಿ ಬಳಕೆಯ ಆಮಂತ್ರಣ ಟೋಕನ್ ಅನ್ನು ಇಲ್ಲಿ ಅಂಟಿಸಿ',
  },
  authInviteBoundMobile: {
    en: 'Bound Mobile: {mobile}',
    mr: 'नोंदवलेला मोबाइल: {mobile}',
    kn: 'ಜೋಡಿಸಿದ ಮೊಬೈಲ್: {mobile}',
  },
  authInviteSendFailed: {
    en: 'Unable to send OTP.',
    mr: 'OTP पाठवता आला नाही.',
    kn: 'OTP ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  authInviteActivateFailed: {
    en: 'Activation failed.',
    mr: 'सक्रियकरण अयशस्वी झाले.',
    kn: 'ಸಕ್ರಿಯಗೊಳಿಸುವಿಕೆ ವಿಫಲವಾಗಿದೆ.',
  },
  authLegacyPortalBadge: {
    en: 'Customer & Farmer Portal',
    mr: 'ग्राहक व शेतकरी पोर्टल',
    kn: 'ಗ್ರಾಹಕ ಮತ್ತು ರೈತ ಪೋರ್ಟಲ್',
  },
  authLegacyHeading: {
    en: 'Enter Mobile Number',
    mr: 'मोबाईल क्रमांक टाका',
    kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ',
  },
  authLegacySub: {
    en: 'We will send an instant SMS verification code to connect with your dairy.',
    mr: 'तुमच्या डेअरीशी जोडण्यासाठी आम्ही तात्काळ SMS पडताळणी कोड पाठवू.',
    kn: 'ನಿಮ್ಮ ಡೈರಿಯೊಂದಿಗೆ ಸಂಪರ್ಕಿಸಲು ತಕ್ಷಣವೇ SMS ಪರಿಶೀಲನೆ ಕೋಡ್ ಕಳುಹಿಸುತ್ತೇವೆ.',
  },
  authLegacyPhonePlaceholder: { en: 'Mobile Number', mr: 'मोबाईल नंबर', kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ' },
  authLegacyGetOtpBtn: {
    en: 'Get OTP Verification Code',
    mr: 'OTP पडताळणी कोड मिळवा',
    kn: 'OTP ಪರಿಶೀಲನೆ ಕೋಡ್ ಪಡೆಯಿರಿ',
  },
  authLegacyPrefixErr: {
    en: 'Mobile number must begin with digits 6, 7, 8, or 9.',
    mr: 'मोबाईल नंबर ६, ७, ८ किंवा ९ या अंकाने सुरू होणे आवश्यक आहे.',
    kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯು 6, 7, 8, ಅಥವಾ 9 ರಿಂದ ಪ್ರಾರಂಭವಾಗಬೇಕು.',
  },
  authLegacyTermsPrefix: {
    en: "By proceeding, you agree to DDFarm's",
    mr: 'पुढे जाऊन तुम्ही DDFarm च्या',
    kn: 'ಮುಂದುವರಿಸುವ ಮೂಲಕ ನೀವು DDFarm ನ',
  },
  authLegacyTermsLink: {
    en: 'Milk Producer Service Terms & Biometric Policy.',
    mr: 'दुग्ध उत्पादक सेवा अटी व बायोमेट्रिक धोरण यांना संमती देत आहात.',
    kn: 'ಹಾಲು ಉತ್ಪಾದಕರ ಸೇವಾ ನಿಯಮಗಳು ಮತ್ತು ಬಯೋಮೆಟ್ರಿಕ್ ನೀತಿಗೆ ಒಪ್ಪುತ್ತೀರಿ.',
  },
  authVerifyHeaderSub: { en: 'OTP Security Check', mr: 'ओटीपी पडताळणी', kn: 'OTP ಸುರಕ್ಷತಾ ಪರಿಶೀಲನೆ' },
  authVerifyStepBadge: {
    en: 'Step 2 of 2: OTP Security',
    mr: 'टप्पा २ / २: OTP सुरक्षा',
    kn: 'ಹಂತ 2 / 2: OTP ಭದ್ರತೆ',
  },
  authVerifyEnterCode: { en: 'Enter 6-Digit Code', mr: '६-अंकी कोड प्रविष्ट करा', kn: '6-ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ' },
  authVerifyDispatched: {
    en: 'Code dispatched via SMS to',
    mr: 'SMS द्वारे कोड पाठवला:',
    kn: 'SMS ಮೂಲಕ ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ:',
  },
  authVerifyEditPhone: { en: 'Edit Phone Number', mr: 'नंबर बदला', kn: 'ಫೋನ್ ಸಂಖ್ಯೆ ಬದಲಾಯಿಸಿ' },
  authVerifyDidntReceive: { en: "Didn't receive code?", mr: 'कोड आला नाही का?', kn: 'ಕೋಡ್ ಬಂದಿಲ್ಲವೇ?' },
  authSelectHeaderTitle: { en: 'Your Dairy Accounts', mr: 'तुमची डेअरी खाती', kn: 'ನಿಮ್ಮ ಡೈರಿ ಖಾತೆಗಳು' },
  authSelectIdentityLabel: { en: 'Verified Mobile', mr: 'सत्यापित मोबाइल', kn: 'ಪರಿಶೀಲಿಸಿದ ಮೊಬೈಲ್' },
  authSelectOtpVerifiedBadge: { en: 'OTP Verified', mr: 'OTP पडताळलेले', kn: 'OTP ಪರಿಶೀಲಿಸಲಾಗಿದೆ' },
  authSelectConnectedTitle: {
    en: 'Connected Dairies ({count})',
    mr: 'जोडलेल्या डेअऱ्या ({count})',
    kn: 'ಸಂಪರ್ಕಿತ ಡೈರಿಗಳು ({count})',
  },
  authSelectConnectedSub: {
    en: 'Select a dairy to view passbook, milk records, and ledger',
    mr: 'पासबुक, दूध नोंदी आणि खाते पाहण्यासाठी डेअरी निवडा',
    kn: 'ಪಾಸ್‌ಬುಕ್, ಹಾಲು ದಾಖಲೆಗಳು ಮತ್ತು ಖಾತೆ ನೋಡಲು ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ',
  },
  authSelectLoadErrTitle: { en: 'Could Not Load Dairies', mr: 'डेअरी खाती लोड होऊ शकली नाहीत', kn: 'ಡೈರಿಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ' },
  authSelectLoadErrDesc: {
    en: 'Network or server error prevented loading your dairy accounts. Please retry.',
    mr: 'नेटवर्क किंवा सर्व्हर त्रुटीमुळे तुमची डेअरी खाती लोड होऊ शकली नाहीत. कृपया पुन्हा प्रयत्न करा.',
    kn: 'ನೆಟ್‌ವರ್ಕ್ ಅಥವಾ ಸರ್ವರ್ ದೋಷದಿಂದ ನಿಮ್ಮ ಡೈರಿ ಖಾತೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  authSelectEmptyTitle: { en: 'No Dairies Connected', mr: 'कोणतीही डेअरी जोडलेली नाही', kn: 'ಯಾವುದೇ ಡೈರಿ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ' },
  authSelectEmptyDesc: {
    en: 'You are not connected to any dairy yet. Discover a nearby cooperative.',
    mr: 'तुम्ही अद्याप कोणत्याही डेअरीशी जोडलेले नाही. जवळची डेअरी शोधा.',
    kn: 'ನೀವು ಇನ್ನೂ ಯಾವುದೇ ಡೈರಿಗೆ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ. ಹತ್ತಿರದ ಡೈರಿಯನ್ನು ಹುಡುಕಿ.',
  },
  authSelectDiscoverBtn: { en: 'Discover Nearby Dairies', mr: 'जवळची डेअरी शोधा', kn: 'ಹತ್ತಿರದ ಡೈರಿಗಳನ್ನು ಹುಡುಕಿ' },
  authSelectStatusSuspended: { en: 'Suspended', mr: 'निलंबित', kn: 'ಅಮಾನತುಗೊಂಡಿದೆ' },
  authSelectCodeLabel: { en: 'FARMER CODE', mr: 'शेतकरी कोड', kn: 'ರೈತ ಕೋಡ್' },
  authSelectCenterLabel: { en: 'CENTER', mr: 'केंद्र', kn: 'ಕೇಂದ್ರ' },
  authSelectAwaitingApproval: { en: 'Awaiting Approval', mr: 'मंजुरी प्रलंबित', kn: 'ಅನುಮೋದನೆಗಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ' },
  authSelectMainCenter: { en: 'Main Collection Center', mr: 'मुख्य संकलन केंद्र', kn: 'ಮುಖ್ಯ ಸಂಗ್ರಹಣಾ ಕೇಂದ್ರ' },
  authSelectCurrentTag: { en: 'CURRENT', mr: 'सध्याचे', kn: 'ಪ್ರಸ್ತುತ' },
  authSelectSwitching: { en: 'Switching...', mr: 'बदलत आहे...', kn: 'ಬದಲಾಯಿಸಲಾಗುತ್ತಿದೆ...' },
  authSelectActiveDashboardBtn: { en: 'Active Dashboard', mr: 'सक्रिय डॅशबोर्ड उघडा', kn: 'ಸಕ್ರಿಯ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್' },
  authSelectChooseBtn: { en: 'Select Dairy', mr: 'ही डेअरी निवडा', kn: 'ಈ ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ' },
  authSelectViewStatusBtn: { en: 'View Application Status', mr: 'अर्ज स्थिती पहा', kn: 'ಅರ್ಜಿ ಸ್ಥಿತಿ ನೋಡಿ' },
  authSelectContactAdmin: {
    en: 'Contact Dairy Administrator for reactivation.',
    mr: 'पुन्हा सक्रिय करण्यासाठी डेअरी व्यवस्थापकांशी संपर्क साधा.',
    kn: 'ಮರು-ಸಕ್ರಿಯಗೊಳಿಸಲು ಡೈರಿ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  },
  authSelectAddTitle: {
    en: 'Want to deliver to another Dairy?',
    mr: 'दुसऱ्या डेअरीलाही दूध घालायचे आहे का?',
    kn: 'ಮತ್ತೊಂದು ಡೈರಿಗೆ ಹಾಲು ಪೂರೈಸಲು ಬಯಸುವಿರಾ?',
  },
  authSelectAddDesc: {
    en: 'You can register with another dairy using the same phone number. Your existing account stays safe.',
    mr: 'तुम्ही एकाच फोन नंबरने दुसऱ्या डेअरीतही नोंदणी करू शकता. जुने खाते सुरक्षित राहील.',
    kn: 'ಅದೇ ಫೋನ್ ಸಂಖ್ಯೆಯನ್ನು ಬಳಸಿ ನೀವು ಇನ್ನೊಂದು ಡೈರಿಯಲ್ಲಿ ನೋಂದಾಯಿಸಬಹುದು. ನಿಮ್ಮ ಹಳೆಯ ಖಾತೆ ಸುರಕ್ಷಿತವಾಗಿರುತ್ತದೆ.',
  },
  authSelectCannotSwitch: {
    en: 'Cannot switch: Account status is {status}.',
    mr: 'बदलता येत नाही: खाते स्थिती {status} आहे.',
    kn: 'ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಖಾತೆ ಸ್ಥಿತಿ {status}.',
  },
  // === Phase 4.6 Onboarding Extensions ===
  onbDiscHeaderTitle: { en: 'Select Your Dairy', mr: 'तुमची डेअरी निवडा', kn: 'ನಿಮ್ಮ ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ' },
  onbDiscHeaderSub: {
    en: 'Connect to your local village collection center',
    mr: 'तुमच्या गावातील दुग्ध संकलन केंद्राशी जोडा',
    kn: 'ನಿಮ್ಮ ಸ್ಥಳೀಯ ಹಾಲು ಸಂಗ್ರಹಣಾ ಕೇಂದ್ರದೊಂದಿಗೆ ಸಂಪರ್ಕಿಸಿ',
  },
  onbDiscOfflineAlertTitle: { en: 'Dairy Database Offline', mr: 'डेअरी प्रणाली सुरू होत आहे', kn: 'ಡೈರಿ ಡೇಟಾಬೇಸ್ ಆಫ್‌ಲೈನ್' },
  onbDiscOfflineAlertMsg: {
    en: 'The selected dairy ({dairyName}) is undergoing setup and cannot accept registrations right now. Please select another nearby operational dairy.',
    mr: 'निवडलेल्या डेअरीची ({dairyName}) प्रणाली सेटअप सुरू असल्याने सध्या नोंदणी स्वीकारली जात नाही. कृपया जवळची दुसरी डेअरी निवडा.',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಡೈರಿ ({dairyName}) ಸೆಟಪ್ ಹಂತದಲ್ಲಿದೆ ಮತ್ತು ಇದೀಗ ನೋಂದಣಿ ಸ್ವೀಕರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಹತ್ತಿರದ ಮತ್ತೊಂದು ಡೈರಿ ಆಯ್ಕೆಮಾಡಿ.',
  },
  onbDiscGpsDetectingBanner: {
    en: 'Detecting your GPS location...',
    mr: 'तुमचे GPS लोकेशन शोधत आहे...',
    kn: 'ನಿಮ್ಮ GPS ಸ್ಥಳವನ್ನು ಪತ್ತೆ ಮಾಡಲಾಗುತ್ತಿದೆ...',
  },
  onbDiscGpsDeniedBanner: {
    en: 'Location permission denied — showing all dairies',
    mr: 'लोकेशन परवानगी नाकारली — सर्व डेअऱ्या दाखवत आहे',
    kn: 'ಸ್ಥಳ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ — ಎಲ್ಲಾ ಡೈರಿಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ',
  },
  onbDiscGpsUnavailableBanner: {
    en: 'GPS unavailable — showing all dairies',
    mr: 'GPS उपलब्ध नाही — सर्व डेअऱ्या दाखवत आहे',
    kn: 'GPS ಲಭ್ಯವಿಲ್ಲ — ಎಲ್ಲಾ ಡೈರಿಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ',
  },
  onbDiscGpsRefreshingBanner: {
    en: 'Refreshing GPS location...',
    mr: 'GPS लोकेशन पुन्हा तपासत आहे...',
    kn: 'GPS ಸ್ಥಳವನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಲಾಗುತ್ತಿದೆ...',
  },
  onbDiscEmptyAreaBanner: {
    en: 'No registered dairies found in this area',
    mr: 'या भागात कोणतीही नोंदणीकृत डेअरी आढळली नाही',
    kn: 'ಈ ಪ್ರದೇಶದಲ್ಲಿ ಯಾವುದೇ ನೋಂದಾಯಿತ ಡೈರಿ ಕಂಡುಬಂದಿಲ್ಲ',
  },
  onbDiscAreaFallbackLabel: { en: 'this area', mr: 'हा भाग', kn: 'ಈ ಪ್ರದೇಶ' },
  onbDiscFoundSummary: {
    en: '{area}: {count} registered {noun}{closest}',
    mr: '{area}: {count} नोंदणीकृत {noun}{closest}',
    kn: '{area}: {count} ನೋಂದಾಯಿತ {noun}{closest}',
  },
  onbDiscNounSingle: { en: 'dairy', mr: 'डेअरी', kn: 'ಡೈರಿ' },
  onbDiscNounPlural: { en: 'dairies', mr: 'डेअऱ्या', kn: 'ಡೈರಿಗಳು' },
  onbDiscClosestSuffix: {
    en: ' (closest: {dist})',
    mr: ' (सर्वात जवळ: {dist})',
    kn: ' (ಅತ್ಯಂತ ಹತ್ತಿರ: {dist})',
  },
  onbDiscGpsOfflineTitle: { en: 'GPS Location Offline', mr: 'GPS लोकेशन बंद आहे', kn: 'GPS ಸ್ಥಳ ಆಫ್‌ಲೈನ್' },
  onbDiscGpsOfflineDesc: {
    en: 'Enable device location or tap an area chip below to find your village dairy.',
    mr: 'तुमची डेअरी शोधण्यासाठी लोकेशन चालू करा किंवा खालील भाग निवडा.',
    kn: 'ನಿಮ್ಮ ಗ್ರಾಮದ ಡೈರಿಯನ್ನು ಹುಡುಕಲು ಸ್ಥಳ ಅನುಮತಿ ನೀಡಿ ಅಥವಾ ಕೆಳಗಿನ ಪ್ರದೇಶವನ್ನು ಟ್ಯಾಪ್ ಮಾಡಿ.',
  },
  onbDiscEnableGpsBtn: { en: 'Enable GPS', mr: 'GPS चालू करा', kn: 'GPS ಸಕ್ರಿಯಗೊಳಿಸಿ' },
  onbDiscSearchPlaceholder: {
    en: 'Search by dairy, village, or in-charge...',
    mr: 'डेअरी, गाव किंवा संचालकाच्या नावाने शोधा...',
    kn: 'ಡೈರಿ, ಗ್ರಾಮ ಅಥವಾ ಮೇಲ್ವಿಚಾರಕರ ಹೆಸರಿನಿಂದ ಹುಡುಕಿ...',
  },
  onbDiscGpsLiveChip: { en: 'GPS Live', mr: 'थेट GPS', kn: 'GPS ಲೈವ್' },
  onbDiscDetectingChip: { en: 'Detecting GPS...', mr: 'GPS शोधत आहे...', kn: 'GPS ಪತ್ತೆ...' },
  onbDiscSearchingDairies: {
    en: 'Searching nearby registered dairies...',
    mr: 'जवळच्या नोंदणीकृत डेअऱ्या शोधत आहे...',
    kn: 'ಹತ್ತಿರದ ನೋಂದಾಯಿತ ಡೈರಿಗಳನ್ನು ಹುಡುಕಲಾಗುತ್ತಿದೆ...',
  },
  onbDiscSearchAllBtn: { en: 'Search All Areas', mr: 'सर्व भागात शोधा', kn: 'ಎಲ್ಲಾ ಪ್ರದೇಶಗಳಲ್ಲಿ ಹುಡುಕಿ' },
  onbDiscInchargePrefix: { en: 'In-charge:', mr: 'संपर्क व्यक्ती:', kn: 'ಪ್ರಭಾರಿ:' },
  onbDiscSetupInProgress: { en: 'Setup In Progress', mr: 'डेटाबेस तयार होत आहे', kn: 'ಸೆಟಪ್ ಪ್ರಗತಿಯಲ್ಲಿದೆ' },
  onbDiscAlreadyRegistered: { en: 'Already Registered', mr: 'नोंदणीकृत', kn: 'ಈಗಾಗಲೇ ನೋಂದಾಯಿತ' },
  onbDiscSelectedSwitch: {
    en: 'Select to Switch Active Dairy',
    mr: 'सक्रिय डेअरी बदलण्यासाठी निवडा',
    kn: 'ಸಕ್ರಿಯ ಡೈರಿ ಬದಲಾಯಿಸಲು ಆಯ್ಕೆಮಾಡಿ',
  },
  onbDiscSelectedPending: {
    en: 'Tap to View Application Status',
    mr: 'अर्जाची स्थिती पाहण्यासाठी दाबा',
    kn: 'ಅರ್ಜಿ ಸ್ಥಿತಿಯನ್ನು ನೋಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
  },
  onbDiscSelectedNew: {
    en: 'Selected for Affiliation',
    mr: 'नोंदणीसाठी निवडलेले',
    kn: 'ನೋಂದಣಿಗಾಗಿ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ',
  },
  onbDiscBtnOffline: {
    en: '{dairyName} Setup In Progress',
    mr: '{dairyName} प्रणाली तयार होत आहे',
    kn: '{dairyName} ಸೆಟಪ್ ಪ್ರಗತಿಯಲ್ಲಿದೆ',
  },
  onbDiscBtnSwitchTo: { en: 'Switch to {dairyName}', mr: '{dairyName} वर बदला', kn: '{dairyName} ಗೆ ಬದಲಾಯಿಸಿ' },
  onbDiscBtnViewStatus: {
    en: 'View Status for {dairyName}',
    mr: '{dairyName} स्थिती पहा',
    kn: '{dairyName} ಸ್ಥಿತಿ ನೋಡಿ',
  },
  onbDiscBtnContinueWith: {
    en: 'Continue with {dairyName}',
    mr: '{dairyName} सोबत पुढे जा',
    kn: '{dairyName} ನೊಂದಿಗೆ ಮುಂದುವರಿಯಿರಿ',
  },
  onbDiscOfflineNotice: {
    en: 'This dairy is currently undergoing system setup. Please select another nearby dairy.',
    mr: 'या डेअरीची प्रणाली सध्या तयार होत आहे. कृपया जवळची दुसरी डेअरी निवडा.',
    kn: 'ಈ ಡೈರಿ ಪ್ರಸ್ತುತ ಸಿಸ್ಟಮ್ ಸೆಟಪ್‌ನಲ್ಲಿದೆ. ದಯವಿಟ್ಟು ಹತ್ತಿರದ ಮತ್ತೊಂದು ಡೈರಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
  },
  onbDiscAreaAll: { en: 'All Areas', mr: 'सर्व भाग', kn: 'ಎಲ್ಲಾ ಪ್ರದೇಶಗಳು' },
  onbDiscAreaKolhapur: { en: 'Kolhapur', mr: 'कोल्हापूर', kn: 'ಕೊಲ್ಲಾಪುರ' },
  onbDiscAreaSangli: { en: 'Sangli', mr: 'सांगली', kn: 'ಸಾಂಗ್ಲಿ' },
  onbDiscAreaPune: { en: 'Pune', mr: 'पुणे', kn: 'ಪುಣೆ' },

  onbRegNavSub: {
    en: 'Personal, cattle & bank details',
    mr: 'वैयक्तिक, जनावरे व बँक तपशील',
    kn: 'ವೈಯಕ್ತಿಕ, ಜಾನುವಾರು ಮತ್ತು ಬ್ಯಾಂಕ್ ವಿವರಗಳು',
  },
  onbRegStep1Personal: {
    en: '1. Personal & Animals',
    mr: '१. वैयक्तिक व जनावरे',
    kn: '1. ವೈಯಕ್ತಿಕ ಮತ್ತು ಪಶುಗಳು',
  },
  onbRegStep2Biometric: {
    en: '2. Live Face Biometrics',
    mr: '२. थेट चेहरा ओळख',
    kn: '2. ಲೈವ್ ಮುಖ ಬಯೋಮೆಟ್ರಿಕ್ಸ್',
  },
  onbRegAffiliatedBadge: { en: 'Affiliated Dairy Center', mr: 'संलग्न डेअरी केंद्र', kn: 'ಸಂಯೋಜಿತ ಡೈರಿ ಕೇಂದ್ರ' },
  onbRegChangeBtn: { en: 'Change', mr: 'बदला', kn: 'ಬದಲಾಯಿಸಿ' },
  onbRegCenterLocPrefix: { en: 'Center Location:', mr: 'केंद्र ठिकाण:', kn: 'ಕೇಂದ್ರ ಸ್ಥಳ:' },
  onbRegFullNameLabelEx: {
    en: 'Full Name (as per Bank / Aadhaar)',
    mr: 'संपूर्ण नाव (बँक / आधारनुसार)',
    kn: 'ಪೂರ್ಣ ಹೆಸರು (ಬ್ಯಾಂಕ್ / ಆಧಾರ್ ಪ್ರಕಾರ)',
  },
  onbRegFullNamePlaceholderEx: {
    en: 'e.g. Vitthal Dnyandeo Patil',
    mr: 'उदा. विठ्ठल ज्ञानदेव पाटील',
    kn: 'ಉದಾ. ವಿಠ್ಠಲ ಜ್ಞಾನದೇವ ಪಾಟೀಲ್',
  },
  onbRegVillageLabelEx: {
    en: 'Village / Gram Panchayat',
    mr: 'गाव किंवा ग्रामपंचायत',
    kn: 'ಗ್ರಾಮ / ಗ್ರಾಮ ಪಂಚಾಯಿತಿ',
  },
  onbRegVillagePlaceholderEx: { en: 'e.g. Manchar', mr: 'उदा. मंचर', kn: 'ಉದಾ. ಮಂಚರ್' },
  onbRegAnimalsLabel: { en: 'Milk Supply Animals', mr: 'दूध देणारे जनावर', kn: 'ಹಾಲು ನೀಡುವ ಪ್ರಾಣಿಗಳು' },
  onbRegBankHeader: { en: 'Bank Settlement Details', mr: 'बँक खाते तपशील', kn: 'ಬ್ಯಾಂಕ್ ಪಾವತಿ ವಿವರಗಳು' },
  onbRegDirectPayoutBadge: { en: 'For Direct Payouts', mr: 'थेट पेमेंटसाठी', kn: 'ನೇರ ಪಾವತಿಗಾಗಿ' },
  onbRegHolderLabel: { en: 'Account Holder Name', mr: 'खातेदाराचे नाव', kn: 'ಖಾತೆದಾರರ ಹೆಸರು' },
  onbRegHolderPlaceholder: {
    en: 'As per bank passbook',
    mr: 'बँक पासबुकनुसार',
    kn: 'ಬ್ಯಾಂಕ್ ಪಾಸ್‌ಬುಕ್ ಪ್ರಕಾರ',
  },
  onbRegAccountPlaceholder: { en: 'e.g. 10293847561', mr: 'उदा. 10293847561', kn: 'ಉದಾ. 10293847561' },
  onbRegConfirmAccountLabel: {
    en: 'Confirm Account Number',
    mr: 'खाते क्रमांक पुन्हा टाका',
    kn: 'ಖಾತೆ ಸಂಖ್ಯೆ ದೃಢೀಕರಿಸಿ',
  },
  onbRegConfirmAccountPlaceholder: {
    en: 'Re-enter bank account number',
    mr: 'बँक खाते क्रमांक पुन्हा टाका',
    kn: 'ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಂಖ್ಯೆಯನ್ನು ಮತ್ತೆ ನಮೂದಿಸಿ',
  },
  onbRegIfscPlaceholder: { en: 'e.g. SBIN0001234', mr: 'उदा. SBIN0001234', kn: 'ಉದಾ. SBIN0001234' },
  onbRegBankNameLabel: { en: 'Bank Name', mr: 'बँकेचे नाव', kn: 'ಬ್ಯಾಂಕ್ ಹೆಸರು' },
  onbRegBankNamePlaceholder: { en: 'e.g. SBI', mr: 'उदा. SBI', kn: 'ಉದಾ. SBI' },
  onbRegConsentTitle: {
    en: 'Biometric Data Privacy Consent',
    mr: 'बायोमेट्रिक माहिती संमती',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಡೇಟಾ ಗೌಪ್ಯತೆ ಒಪ್ಪಿಗೆ',
  },
  onbRegConsentText: {
    en: 'I grant explicit consent to DDFarm and my affiliated dairy society to enroll and store my facial biometric vector using OpenCV YuNet + SFace INT8 for contactless milk pour authentication and automatic ledger crediting.',
    mr: 'मी DDFarm आणि माझ्या संलग्न डेअरी संस्थेस OpenCV YuNet + SFace INT8 प्रणालीद्वारे विना-स्पर्श दूध संकलन ओळख व स्वयंचलित खाते जमा होण्यासाठी माझा बायोमेट्रिक चेहरा तपशील नोंदवण्याची संमती देत आहे.',
    kn: 'ಸಂಪರ್ಕರಹಿತ ಹಾಲು ಸಂಗ್ರಹಣೆ ಗುರುತಿಸುವಿಕೆ ಮತ್ತು ಸ್ವಯಂಚಾಲಿತ ಖಾತೆ ಜಮಾ ಮಾಡಲು OpenCV YuNet + SFace INT8 ಬಳಸಿ ನನ್ನ ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ವೆಕ್ಟರ್ ಅನ್ನು ಸಂಗ್ರಹಿಸಲು DDFarm ಮತ್ತು ನನ್ನ ಡೈರಿಗೆ ನಾನು ಒಪ್ಪಿಗೆ ನೀಡುತ್ತೇನೆ.',
  },
  onbRegConsentErr: {
    en: 'Biometric consent is mandatory to proceed with contactless collection',
    mr: 'नोंदणीसाठी बायोमेट्रिक संमती देणे आवश्यक आहे',
    kn: 'ಮುಂದುವರಿಸಲು ಬಯೋಮೆಟ್ರಿಕ್ ಒಪ್ಪಿಗೆ ಕಡ್ಡಾಯವಾಗಿದೆ',
  },
  onbRegAccDigitsErr: {
    en: 'Bank account number must be between 9 and 18 digits',
    mr: 'बँक खाते क्रमांक ९ ते १८ अंकांचा असावा',
    kn: 'ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಂಖ್ಯೆಯು 9 ರಿಂದ 18 ಅಂಕೆಗಳ ನಡುವೆ ಇರಬೇಕು',
  },
  onbRegAccMismatchErr: {
    en: 'Account numbers do not match',
    mr: 'बँक खाते क्रमांक जुळत नाहीत',
    kn: 'ಖಾತೆ ಸಂಖ್ಯೆಗಳು ಹೊಂದಾಣಿಕೆಯಾಗುತ್ತಿಲ್ಲ',
  },
  onbRegIfscErr: {
    en: 'Valid 11-character IFSC code is required (e.g. SBIN0001234)',
    mr: 'वैध ११-अक्षरी IFSC कोड टाका (उदा. SBIN0001234)',
    kn: 'ಮಾನ್ಯವಾದ 11-ಅಕ್ಷರದ IFSC ಕೋಡ್ ಅಗತ್ಯವಿದೆ (ಉದಾ. SBIN0001234)',
  },
  onbRegNextBiometricBtn: {
    en: 'Next: Live Face Biometric',
    mr: 'पुढे: थेट चेहरा ओळख',
    kn: 'ಮುಂದೆ: ಲೈವ್ ಮುಖ ಬಯೋಮೆಟ್ರಿಕ್',
  },

  onbFaceNavSub: {
    en: 'Biometric Face Enrollment (Step 2 of 2)',
    mr: 'बायोमेट्रिक चेहरा नोंदणी (टप्पा २ / २)',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಮುಖ ನೋಂದಣಿ (ಹಂತ 2 / 2)',
  },
  onbFaceDefaultPrompt: {
    en: 'Center your face inside the oval reticle',
    mr: 'तुमचा चेहरा गोलाकार चौकटीच्या मध्यभागी ठेवा',
    kn: 'ಅಂಡಾಕಾರದ ಚೌಕಟ್ಟಿನ ಮಧ್ಯದಲ್ಲಿ ನಿಮ್ಮ ಮುಖವನ್ನು ಇರಿಸಿ',
  },
  onbFaceEngineActive: {
    en: 'YuNet + SFace Active ({count}/{total} verified)',
    mr: 'YuNet + SFace सक्रिय ({count}/{total} तपासलेले)',
    kn: 'YuNet + SFace ಸಕ್ರಿಯ ({count}/{total} ಪರಿಶೀಲಿಸಲಾಗಿದೆ)',
  },
  onbFaceEngineChecking: {
    en: 'Checking Face Engine Readiness...',
    mr: 'चेहरा ओळख प्रणाली तपासत आहे...',
    kn: 'ಮುಖ ಎಂಜಿನ್ ಸಿದ್ಧತೆ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...',
  },
  onbFaceEngineLoading: {
    en: 'Warming Up Face Models...',
    mr: 'चेहरा प्रणाली सुरू होत आहे...',
    kn: 'ಮುಖದ ಮಾದರಿಗಳನ್ನು ಸಿದ್ಧಗೊಳಿಸಲಾಗುತ್ತಿದೆ...',
  },
  onbFaceEngineUnavailable: {
    en: 'Face Engine Unavailable',
    mr: 'चेहरा प्रणाली उपलब्ध नाही',
    kn: 'ಮುಖ ಎಂಜಿನ್ ಲಭ್ಯವಿಲ್ಲ',
  },
  onbFaceRetryEngineBtn: {
    en: 'Retry Face Engine Check',
    mr: 'प्रणाली पुन्हा तपासा',
    kn: 'ಮುಖ ಎಂಜಿನ್ ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ',
  },
  onbFaceCamAccessTitle: {
    en: 'Camera Access Required',
    mr: 'कॅमेरा परवानगी आवश्यक',
    kn: 'ಕ್ಯಾಮೆರಾ ಪ್ರವೇಶ ಅಗತ್ಯವಿದೆ',
  },
  onbFaceCamAccessDesc: {
    en: 'DDFarm requires front camera access to capture your facial biometric template for contactless dairy intake authentication.',
    mr: 'विना-स्पर्श दूध संकलन ओळखीसाठी बायोमेट्रिक चेहरा नोंदवण्याकरिता फ्रंट कॅमेरा परवानगी आवश्यक आहे.',
    kn: 'ಸಂಪರ್ಕರಹಿತ ಹಾಲು ಪೂರೈಕೆ ಗುರುತಿಸುವಿಕೆಗಾಗಿ ನಿಮ್ಮ ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ಸೆರೆಹಿಡಿಯಲು ಮುಂಭಾಗದ ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ.',
  },
  onbFaceResumeBtn: {
    en: 'Resume Face Capture ({count}/{total} Saved)',
    mr: 'पुढे नोंदवा ({count}/{total} जतन केले)',
    kn: 'ಸೆರೆಹಿಡಿಯುವಿಕೆ ಮುಂದುವರಿಸಿ ({count}/{total} ಉಳಿಸಲಾಗಿದೆ)',
  },
  onbFaceRetryCaptureBtn: {
    en: 'Retry Face Capture',
    mr: 'पुन्हा फोटो काढा',
    kn: 'ಮತ್ತೆ ಮುಖ ಸೆರೆಹಿಡಿಯಿರಿ',
  },
  onbFaceTipDaylight: {
    en: 'Ensure adequate daylight and face the camera directly without head tilt.',
    mr: 'पुरेसा उजेड ठेवा आणि मान न झुकवता सरळ कॅमेऱ्याकडे पहा.',
    kn: 'ಸಾಕಷ್ಟು ಬೆಳಕಿರುವಂತೆ ನೋಡಿಕೊಳ್ಳಿ ಮತ್ತು ತಲೆ ಬಾಗಿಸದೆ ಕ್ಯಾಮೆರಾವನ್ನು ನೇರವಾಗಿ ನೋಡಿ.',
  },
  onbFaceTipNoMask: {
    en: 'Remove sunglasses, cap, or face covering before capturing.',
    mr: 'फोटो काढण्यापूर्वी गॉगल, टोपी किंवा मास्क काढा.',
    kn: 'ಸೆರೆಹಿಡಿಯುವ ಮೊದಲು ಕನ್ನಡಕ, ಟೋಪಿ ಅಥವಾ ಮುಖವಾಡ ತೆಗೆಯಿರಿ.',
  },
  onbFaceTipSinglePerson: {
    en: 'Only 1 person must be visible in the camera frame.',
    mr: 'कॅमेऱ्याच्या चौकटीत फक्त १ व्यक्ती दिसणे आवश्यक आहे.',
    kn: 'ಕ್ಯಾಮೆರಾ ಚೌಕಟ್ಟಿನಲ್ಲಿ ಒಬ್ಬ ವ್ಯಕ್ತಿ ಮಾತ್ರ ಕಾಣಿಸಬೇಕು.',
  },
  onbFaceProcessingBtn: {
    en: 'Processing Biometrics...',
    mr: 'बायोमेट्रिक तपासणी सुरू आहे...',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ಸ್ ಪ್ರಕ್ರಿಯೆ ನಡೆಯುತ್ತಿದೆ...',
  },
  onbFaceWaitEngineBtn: {
    en: 'Capture & Submit (Wait for Engine)',
    mr: 'फोटो काढा व पाठवा (प्रणाली तयार होत आहे)',
    kn: 'ಸೆರೆಹಿಡಿದು ಸಲ್ಲಿಸಿ (ಎಂಜಿನ್‌ಗಾಗಿ ಕಾಯಿರಿ)',
  },
  onbFaceCaptureSubmitBtn: {
    en: 'Capture & Submit Registration',
    mr: 'चेहरा नोंदवा व अर्ज पाठवा',
    kn: 'ಮುಖ ಸೆರೆಹಿಡಿದು ನೋಂದಣಿ ಸಲ್ಲಿಸಿ',
  },
  onbFaceFailFallback: {
    en: 'Face enrollment failed. Please ensure your face is well-lit and retry.',
    mr: 'चेहरा नोंदणी अयशस्वी झाली. कृपया पुरेशा उजेडात पुन्हा प्रयत्न करा.',
    kn: 'ಮುಖ ನೋಂದಣಿ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಉತ್ತಮ ಬೆಳಕಿನಲ್ಲಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  onbFaceResumeStatusMsg: {
    en: '{count}/{total} samples saved. Tap Retry to resume.',
    mr: '{count}/{total} नमुने जतन केले आहेत. पुढे जाण्यासाठी पुन्हा दाबा.',
    kn: '{count}/{total} ಮಾದರಿಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ. ಮುಂದುವರಿಸಲು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  onbFaceCaptureFailShort: {
    en: 'Face capture failed. Please retry.',
    mr: 'चेहरा फोटो घेता आला नाही. पुन्हा प्रयत्न करा.',
    kn: 'ಮುಖ ಸೆರೆಹಿಡಿಯಲು ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  onbFaceRegErrorAlertTitle: {
    en: 'Registration Error',
    mr: 'नोंदणी त्रुटी',
    kn: 'ನೋಂದಣಿ ದೋಷ',
  },

  onbPendingNavTitle: { en: 'Registration Status', mr: 'नोंदणी स्थिती', kn: 'ನೋಂದಣಿ ಸ್ಥಿತಿ' },
  onbPendingNavSub: {
    en: 'Status & dairy verification',
    mr: 'नोंदणी स्थिती व पडताळणी',
    kn: 'ಸ್ಥಿತಿ ಮತ್ತು ಡೈರಿ ಪರಿಶೀಲನೆ',
  },
  onbPendingDefaultDairy: {
    en: 'DDFarm Cooperative Society',
    mr: 'DDFarm दुग्ध सहकारी संस्था',
    kn: 'DDFarm ಸಹಕಾರಿ ಸಂಘ',
  },
  onbPendingDefaultFarmer: { en: 'Registered Farmer', mr: 'नोंदणीकृत शेतकरी', kn: 'ನೋಂದಾಯಿತ ರೈತ' },
  onbPendingCodePending: { en: 'Pending Assignment', mr: 'प्रतीक्षेत', kn: 'ನಿಯೋಜನೆ ಬಾಕಿ' },
  onbPendingApprovedBadge: { en: 'Registration Approved', mr: 'नोंदणी मंजूर झाली', kn: 'ನೋಂದಣಿ ಅನುಮೋದಿಸಲಾಗಿದೆ' },
  onbPendingActivatedHeading: { en: 'Account Activated!', mr: 'खाते सक्रिय झाले!', kn: 'ಖಾತೆ ಸಕ್ರಿಯಗೊಂಡಿದೆ!' },
  onbPendingActivatedDesc: {
    en: 'Your producer registration has been verified and approved by {dairyName}. You can now begin delivering milk and track daily pour logs.',
    mr: 'तुमची उत्पादक नोंदणी {dairyName} ने तपासून मंजूर केली आहे. आता तुम्ही दूध पुरवठा सुरू करू शकता आणि रोजच्या नोंदी पाहू शकता.',
    kn: 'ನಿಮ್ಮ ಉತ್ಪಾದಕ ನೋಂದಣಿಯನ್ನು {dairyName} ಪರಿಶೀಲಿಸಿ ಅನುಮೋದಿಸಿದೆ. ಈಗ ನೀವು ಹಾಲು ಪೂರೈಕೆ ಪ್ರಾರಂಭಿಸಬಹುದು ಮತ್ತು ದೈನಂದಿನ ದಾಖಲೆಗಳನ್ನು ನೋಡಬಹುದು.',
  },
  onbPendingApplicantLabel: { en: 'Applicant Name', mr: 'अर्जदाराचे नाव', kn: 'ಅರ್ಜಿದಾರರ ಹೆಸರು' },
  onbPendingCodeLabel: { en: 'Assigned Farmer Code', mr: 'नेमलेला शेतकरी कोड', kn: 'ನಿಯೋಜಿಸಿದ ರೈತ ಕೋಡ್' },
  onbPendingEngineLabel: { en: 'Biometric Engine', mr: 'बायोमेट्रिक प्रणाली', kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಎಂಜಿನ್' },
  onbPendingEngineVal: { en: 'YuNet + SFace Active', mr: 'YuNet + SFace सक्रिय', kn: 'YuNet + SFace ಸಕ್ರಿಯ' },
  onbPendingStatusLabel: { en: 'Account Status', mr: 'खाते स्थिती', kn: 'ಖಾತೆ ಸ್ಥಿತಿ' },
  onbPendingProceedDashBtn: { en: 'Proceed to Dashboard', mr: 'डॅशबोर्डवर जा', kn: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗೆ ಹೋಗಿ' },
  onbPendingRejectedBadge: { en: 'Registration Rejected', mr: 'नोंदणी नाकारली', kn: 'ನೋಂದಣಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ' },
  onbPendingRejectedHeading: { en: 'Application Review Failed', mr: 'अर्ज नामंजूर झाला', kn: 'ಅರ್ಜಿ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ' },
  onbPendingRejectedDesc: {
    en: 'Your registration was reviewed by {dairyName} and could not be approved at this time.',
    mr: 'तुमचा नोंदणी अर्ज {dairyName} कडून तपासला गेला आणि सध्या मंजूर होऊ शकला नाही.',
    kn: 'ನಿಮ್ಮ ನೋಂದಣಿಯನ್ನು {dairyName} ಪರಿಶೀಲಿಸಿದೆ ಮತ್ತು ಈ ಸಮಯದಲ್ಲಿ ಅನುಮೋದಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  onbPendingReviewNoteLabel: { en: 'Dairy Admin Review Note:', mr: 'डेअरी व्यवस्थापकांची नोंद:', kn: 'ಡೈರಿ ನಿರ್ವಾಹಕರ ಟಿಪ್ಪಣಿ:' },
  onbPendingRejectionFallback: {
    en: 'Identity uniqueness or village boundaries could not be verified by dairy administrator.',
    mr: 'ओळख किंवा गावाची माहिती डेअरी व्यवस्थापकांकडून पडताळता आली नाही.',
    kn: 'ಗುರುತು ಅಥವಾ ಗ್ರಾಮದ ವಿವರಗಳನ್ನು ಡೈರಿ ನಿರ್ವಾಹಕರಿಂದ ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  onbPendingReapplyBtn: {
    en: 'Edit & Re-submit Registration',
    mr: 'माहिती दुरुस्त करून पुन्हा अर्ज करा',
    kn: 'ತಿದ್ದುಪಡಿ ಮಾಡಿ ಮತ್ತೆ ನೋಂದಣಿ ಸಲ್ಲಿಸಿ',
  },
  onbPendingUnderReviewBadge: { en: 'Under Dairy Admin Review', mr: 'डेअरी तपासणी सुरू आहे', kn: 'ಡೈರಿ ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ' },
  onbPendingHeading: { en: 'Approval Pending', mr: 'मंजुरी प्रलंबित आहे', kn: 'ಅನುಮೋದನೆ ಬಾಕಿ ಇದೆ' },
  onbPendingDesc: {
    en: 'Your registration request has been submitted to {dairyName}. The dairy administrator will verify your details and activate your milk collection account.',
    mr: 'तुमचा नोंदणी अर्ज {dairyName} कडे पाठवला आहे. डेअरी व्यवस्थापक तुमचा तपशील तपासून तुमचे दूध संकलन खाते सक्रिय करतील.',
    kn: 'ನಿಮ್ಮ ನೋಂದಣಿ ವಿನಂತಿಯನ್ನು {dairyName} ಗೆ ಸಲ್ಲಿಸಲಾಗಿದೆ. ಡೈರಿ ನಿರ್ವಾಹಕರು ನಿಮ್ಮ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಖಾತೆಯನ್ನು ಸಕ್ರಿಯಗೊಳಿಸುತ್ತಾರೆ.',
  },
  onbPendingBioStatusLabel: { en: 'Biometric Status', mr: 'बायोमेट्रिक स्थिती', kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಸ್ಥಿತಿ' },
  onbPendingBioStatusVal: {
    en: 'Enrolled (128-D Vector)',
    mr: 'नोंदणीकृत (128-D वेक्टर)',
    kn: 'ನೋಂದಾಯಿತ (128-D ವೆಕ್ಟರ್)',
  },
  onbPendingRefLabel: { en: 'Application Reference', mr: 'अर्ज संदर्भ क्रमांक', kn: 'ಅರ್ಜಿ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ' },
  onbPendingViewAllAccBtn: {
    en: 'View All My Dairy Accounts',
    mr: 'माझी सर्व डेअरी खाती पहा',
    kn: 'ನನ್ನ ಎಲ್ಲಾ ಡೈರಿ ಖಾತೆಗಳನ್ನು ನೋಡಿ',
  },
  onbPendingStep1DoneTitle: {
    en: 'Biometric Enrollment Completed',
    mr: 'बायोमेट्रिक नोंदणी पूर्ण झाली',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿದೆ',
  },
  onbPendingStep1DoneSub: {
    en: 'OpenCV YuNet detection & SFace INT8 128-D vector saved',
    mr: 'OpenCV YuNet व SFace INT8 चेहरा तपशील जतन केले',
    kn: 'OpenCV YuNet ಮತ್ತು SFace INT8 128-D ವೆಕ್ಟರ್ ಉಳಿಸಲಾಗಿದೆ',
  },
  onbPendingStep2DoneTitle: {
    en: 'Dairy Society Review Approved',
    mr: 'डेअरी संस्थेची मंजुरी मिळाली',
    kn: 'ಡೈರಿ ಸಂಘದ ಪರಿಶೀಲನೆ ಅನುಮೋದಿಸಲಾಗಿದೆ',
  },
  onbPendingStep2DoneSub: {
    en: 'Verified by {dairyName} administrative desk',
    mr: '{dairyName} प्रशासन विभागाकडून पडताळलेले',
    kn: '{dairyName} ಆಡಳಿತ ವಿಭಾಗದಿಂದ ಪರಿಶೀಲಿಸಲಾಗಿದೆ',
  },
  onbPendingStep3DoneTitle: {
    en: 'Milk Collection Card Activated',
    mr: 'दूध संकलन कार्ड सक्रिय झाले',
    kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ಕಾರ್ಡ್ ಸಕ್ರಿಯಗೊಂಡಿದೆ',
  },
  onbPendingStep3DoneSub: {
    en: 'Farmer code assigned and ready for daily milk intake',
    mr: 'शेतकरी कोड मिळाला असून दैनंदिन दूध पुरवठ्यासाठी सज्ज आहे',
    kn: 'ರೈತ ಕೋಡ್ ನಿಯೋಜಿಸಲಾಗಿದ್ದು ದೈನಂದಿನ ಹಾಲು ಪೂರೈಕೆಗೆ ಸಿದ್ಧವಾಗಿದೆ',
  },
  onbPendingStep1SubTitle: {
    en: 'Biometric Enrollment Submitted',
    mr: 'बायोमेट्रिक नोंदणी सादर केली',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ನೋಂದಣಿ ಸಲ್ಲಿಸಲಾಗಿದೆ',
  },
  onbPendingStep2RejTitle: {
    en: 'Society Review Not Approved',
    mr: 'संस्थेने अर्ज मंजूर केला नाही',
    kn: 'ಸಂಘದ ಪರಿಶೀಲನೆ ಅನುಮೋದಿತವಾಗಿಲ್ಲ',
  },
  onbPendingStep3RejTitle: { en: 'Account Inactive', mr: 'खाते निष्क्रिय आहे', kn: 'ಖಾತೆ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ' },
  onbPendingStep3RejSub: {
    en: 'Please correct details and re-apply for registration',
    mr: 'कृपया तपशील दुरुस्त करा व पुन्हा नोंदणी करा',
    kn: 'ದಯವಿಟ್ಟು ವಿವರಗಳನ್ನು ಸರಿಪಡಿಸಿ ಮತ್ತೆ ನೋಂದಣಿಗೆ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ',
  },
  onbPendingStep1WaitSub: {
    en: '128-D vector encrypted and submitted with consent',
    mr: 'संमतीसह सुरक्षित बायोमेट्रिक माहिती पाठवली आहे',
    kn: 'ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ 128-D ವೆಕ್ಟರ್ ಸುರಕ್ಷಿತವಾಗಿ ಸಲ್ಲಿಸಲಾಗಿದೆ',
  },
  onbPendingStep2WaitTitle: {
    en: 'Dairy Admin Verification in Progress',
    mr: 'डेअरी व्यवस्थापक तपासणी सुरू आहे',
    kn: 'ಡೈರಿ ನಿರ್ವಾಹಕರ ಪರಿಶೀಲನೆ ಪ್ರಗತಿಯಲ್ಲಿದೆ',
  },
  onbPendingStep2WaitSub: {
    en: 'Currently being reviewed by {dairyName}',
    mr: 'सध्या {dairyName} कडून तपासणी सुरू आहे',
    kn: 'ಪ್ರಸ್ತುತ {dairyName} ಪರಿಶೀಲಿಸುತ್ತಿದೆ',
  },
  onbPendingStep3WaitTitle: {
    en: 'Producer Account Activation',
    mr: 'उत्पादक खाते सक्रिय होईल',
    kn: 'ಉತ್ಪಾದಕ ಖಾತೆ ಸಕ್ರಿಯಗೊಳಿಸುವಿಕೆ',
  },
  onbPendingStep3WaitSub: {
    en: 'Contactless milk pouring will be activated upon approval',
    mr: 'मंजुरीनंतर विना-स्पर्श दूध संकलन लगेच सुरू होईल',
    kn: 'ಅನುಮೋದನೆಯ ನಂತರ ಸಂಪರ್ಕರಹಿತ ಹಾಲು ಪೂರೈಕೆ ಸಕ್ರಿಯಗೊಳ್ಳುತ್ತದೆ',
  },

  // Onboarding Flow
  onbDiscoveryTitle: {
    en: 'Find Your Dairy',
    mr: 'तुमची डेअरी शोधा',
    kn: 'ನಿಮ್ಮ ಡೈರಿಯನ್ನು ಹುಡುಕಿ',
  },
  onbDiscoverySub: {
    en: 'Search cooperatives nearby by name, code, or taluka to register.',
    mr: 'नोंदणी करण्यासाठी जवळची डेअरी नाव, कोड किंवा तालुक्यानुसार शोधा.',
    kn: 'ನೋಂದಾಯಿಸಲು ಹೆಸರು, ಕೋಡ್ ಅಥವಾ ತಾಲ್ಲೂಕಿನ ಮೂಲಕ ಹತ್ತಿರದ ಡೈರಿ ಹುಡುಕಿ.',
  },
  onbDiscoverySearchPlaceholder: {
    en: 'Search dairy name, code or taluka...',
    mr: 'डेअरीचे नाव, कोड किंवा तालुका शोधा...',
    kn: 'ಡೈರಿ ಹೆಸರು, ಕೋಡ್ ಅಥವಾ ತಾಲ್ಲೂಕು ಹುಡುಕಿ...',
  },
  onbDiscoveryPresetsHeading: {
    en: 'Quick District Filter',
    mr: 'जिल्हा निवडा',
    kn: 'ಜಿಲ್ಲೆ ಆಯ್ಕೆ',
  },
  onbDiscoveryUseGpsBtn: {
    en: 'Use GPS Location',
    mr: 'GPS लोकेशन वापरा',
    kn: 'GPS ಸ್ಥಳ ಬಳಸಿ',
  },
  onbDiscoveryLocating: {
    en: 'Detecting GPS location...',
    mr: 'लोकेशन शोधत आहे...',
    kn: 'GPS ಸ್ಥಳವನ್ನು ಪತ್ತೆ ಮಾಡಲಾಗುತ್ತಿದೆ...',
  },
  onbDiscoveryFoundHeading: {
    en: 'Available Dairies ({count})',
    mr: 'उपलब्ध डेअऱ्या ({count})',
    kn: 'ಲಭ್ಯವಿರುವ ಡೈರಿಗಳು ({count})',
  },
  onbDiscoveryJoinBtn: {
    en: 'Join This Dairy',
    mr: 'या डेअरीत सामील व्हा',
    kn: 'ಈ ಡೈರಿಗೆ ಸೇರಿ',
  },
  onbDiscoveryVerifiedLabel: {
    en: 'Verified Cooperative',
    mr: 'पडताळलेली डेअरी',
    kn: 'ಪರಿಶೀಲಿತ ಸಹಕಾರಿ ಡೈರಿ',
  },
  onbDiscoveryFarmersMetric: {
    en: '{count} Farmers',
    mr: '{count} शेतकरी',
    kn: '{count} ರೈತರು',
  },
  onbDiscoveryCentersMetric: {
    en: '{count} Centers',
    mr: '{count} केंद्रे',
    kn: '{count} ಕೇಂದ್ರಗಳು',
  },
  onbDiscoveryEmptyTitle: {
    en: 'No Dairies Matched',
    mr: 'जुळणारी डेअरी आढळली नाही',
    kn: 'ಯಾವುದೇ ಡೈರಿ ಕಂಡುಬಂದಿಲ್ಲ',
  },
  onbDiscoveryEmptySub: {
    en: 'Try clearing the search query or select All Nearby to browse all cooperatives.',
    mr: 'शोध शब्द बदलून पहा किंवा सर्व डेअऱ्या पाहण्यासाठी फिल्टर साफ करा.',
    kn: 'ಹುಡುಕಾಟವನ್ನು ತೆರವುಗೊಳಿಸಿ ಅಥವಾ ಎಲ್ಲಾ ಡೈರಿಗಳನ್ನು ನೋಡಲು ಫಿಲ್ಟರ್ ಬದಲಾಯಿಸಿ.',
  },
  onbAreaAllNearby: { en: 'All Nearby', mr: 'जवळपासच्या सर्व', kn: 'ಹತ್ತಿರದ ಎಲ್ಲಾ' },
  onbAreaPune: { en: 'Pune', mr: 'पुणे', kn: 'ಪುಣೆ' },
  onbAreaKolhapur: { en: 'Kolhapur', mr: 'कोल्हापूर', kn: 'ಕೊಲ್ಲಾಪುರ' },
  onbAreaSatara: { en: 'Satara', mr: 'सातारा', kn: 'ಸಾತಾರಾ' },
  onbAreaSangli: { en: 'Sangli', mr: 'सांगली', kn: 'ಸಾಂಗ್ಲಿ' },
  onbAreaNashik: { en: 'Nashik', mr: 'नाशिक', kn: 'ನಾಸಿಕ್' },
  onbAreaAhmednagar: { en: 'Ahilyanagar', mr: 'अहिल्यानगर', kn: 'ಅಹಲ್ಯಾನಗರ' },
  onbAreaBelagavi: { en: 'Belagavi', mr: 'बेळगाव', kn: 'ಬೆಳಗಾವಿ' },

  onbRegHeaderTitle: {
    en: 'Farmer Registration',
    mr: 'शेतकरी नोंदणी',
    kn: 'ರೈತ ನೋಂದಣಿ',
  },
  onbRegStepIndicator: {
    en: 'Step {step} of {total}',
    mr: 'टप्पा {step} / {total}',
    kn: 'ಹಂತ {step} / {total}',
  },
  onbRegSelectedDairyLabel: {
    en: 'Selected Dairy',
    mr: 'निवडलेली डेअरी',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಡೈರಿ',
  },
  onbRegFullNameLabel: {
    en: 'Full Name (as per Bank / Aadhaar) *',
    mr: 'संपूर्ण नाव (बँक / आधारनुसार) *',
    kn: 'ಪೂರ್ಣ ಹೆಸರು (ಬ್ಯಾಂಕ್ / ಆಧಾರ್ ಪ್ರಕಾರ) *',
  },
  onbRegFullNamePlaceholder: {
    en: 'e.g. Ramesh Tukaram Patil',
    mr: 'उदा. रमेश तुकाराम पाटील',
    kn: 'ಉದಾ. ರಮೇಶ್ ತುಕಾರಾಂ ಪಾಟೀಲ್',
  },
  onbRegVillageLabel: {
    en: 'Village / Town *',
    mr: 'गाव / शहर *',
    kn: 'ಗ್ರಾಮ / ಊರು *',
  },
  onbRegVillagePlaceholder: {
    en: 'e.g. Shirur',
    mr: 'उदा. शिरूर',
    kn: 'ಉದಾ. ಶಿರೂರು',
  },
  onbRegDailyMilkLabel: {
    en: 'Approx. Daily Milk Supply (L/day)',
    mr: 'दैनिक अंदाजे दूध पुरवठा (लिटर/दिवस)',
    kn: 'ದೈನಂದಿನ ಅಂದಾಜು ಹಾಲು ಪೂರೈಕೆ (ಲೀ/ದಿನ)',
  },
  onbRegBankTitle: {
    en: 'Optional Bank Payout Details',
    mr: 'ऐच्छिक बँक खाते तपशील',
    kn: 'ಐಚ್ಛಿಕ ಬ್ಯಾಂಕ್ ಖಾತೆ ವಿವರಗಳು',
  },
  onbRegBankAccLabel: {
    en: 'Bank Account Number',
    mr: 'बँक खाते क्रमांक',
    kn: 'ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಂಖ್ಯೆ',
  },
  onbRegIfscLabel: {
    en: 'IFSC Code',
    mr: 'IFSC कोड',
    kn: 'IFSC ಕೋಡ್',
  },
  onbRegProceedFaceBtn: {
    en: 'Continue to Face Enrollment',
    mr: 'चेहरा नोंदणीकडे पुढे जा',
    kn: 'ಮುಖ ನೋಂದಣಿಗೆ ಮುಂದುವರಿಯಿರಿ',
  },
  onbRegNameErr: {
    en: 'Please enter your valid full name.',
    mr: 'कृपया तुमचे योग्य संपूर्ण नाव टाका.',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸರಿಯಾದ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
  },
  onbRegVillageErr: {
    en: 'Please enter your village or town name.',
    mr: 'कृपया तुमच्या गावाचे किंवा शहराचे नाव टाका.',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಗ್ರಾಮ ಅಥವಾ ಊರಿನ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
  },

  onbFaceHeaderTitle: {
    en: 'Biometric Face Enrollment',
    mr: 'बायोमेट्रिक चेहरा नोंदणी',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಮುಖ ನೋಂದಣಿ',
  },
  onbFaceSubtitle: {
    en: 'Look straight into good light to enroll your face for fast center verification.',
    mr: 'केंद्रावर त्वरित ओळखीसाठी पुरेशा प्रकाशात कॅमेऱ्यासमोर सरळ पहा.',
    kn: 'ಕೇಂದ್ರದಲ್ಲಿ ತ್ವರಿತ ಗುರುತಿಸುವಿಕೆಗಾಗಿ ಉತ್ತಮ ಬೆಳಕಿನಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಕಡೆ ನೇರವಾಗಿ ನೋಡಿ.',
  },
  onbFaceCaptureBtn: {
    en: 'Capture & Verify Face',
    mr: 'फोटो काढा व तपासा',
    kn: 'ಮುಖವನ್ನು ಸೆರೆಹಿಡಿದು ಪರಿಶೀಲಿಸಿ',
  },
  onbFaceCapturing: {
    en: 'Analyzing facial landmarks...',
    mr: 'चेहऱ्याची वैशिष्ट्ये तपासत आहे...',
    kn: 'ಮುಖದ ವೈಶಿಷ್ಟ್ಯಗಳನ್ನು ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತಿದೆ...',
  },
  onbFaceRetakeBtn: {
    en: 'Retake Photo',
    mr: 'पुन्हा फोटो काढा',
    kn: 'ಮತ್ತೆ ಫೋಟೋ ತೆಗೆಯಿರಿ',
  },
  onbFaceSubmitRegBtn: {
    en: 'Complete Registration',
    mr: 'नोंदणी पूर्ण करा',
    kn: 'ನೋಂದಣಿ ಪೂರ್ಣಗೊಳಿಸಿ',
  },
  onbFacePermissionTitle: {
    en: 'Camera Permission Needed',
    mr: 'कॅमेरा परवानगी आवश्यक',
    kn: 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ',
  },
  onbFacePermissionDesc: {
    en: 'DDFarm needs front-camera access strictly to generate your encrypted biometric template.',
    mr: 'तुमची सुरक्षित बायोमेट्रिक ओळख तयार करण्यासाठी फ्रंट कॅमेऱ्याची परवानगी आवश्यक आहे.',
    kn: 'ನಿಮ್ಮ ಸುರಕ್ಷಿತ ಬಯೋಮೆಟ್ರಿಕ್ ಗುರುತನ್ನು ರಚಿಸಲು ಮುಂಭಾಗದ ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ.',
  },
  onbFaceGrantPermBtn: {
    en: 'Allow Camera Access',
    mr: 'कॅमेरा परवानगी द्या',
    kn: 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನೀಡಿ',
  },
  onbFaceWebNotice: {
    en: 'Live camera hardware is unavailable on web preview; use Android or iOS for production biometric capture.',
    mr: 'वेब प्रिव्ह्यूवर थेट कॅमेरा उपलब्ध नाही; प्रत्यक्ष नोंदणीसाठी Android किंवा iOS अ‍ॅप वापरा.',
    kn: 'ವೆಬ್ ಪೂರ್ವವೀಕ್ಷಣೆಯಲ್ಲಿ ಲೈವ್ ಕ್ಯಾಮೆರಾ ಲಭ್ಯವಿಲ್ಲ; ನೈಜ ನೋಂದಣಿಗಾಗಿ Android ಅಥವಾ iOS ಬಳಸಿ.',
  },
  onbFaceQualityScoreLabel: {
    en: 'Face Quality Score: {score}%',
    mr: 'फोटो गुणवत्ता: {score}%',
    kn: 'ಮುಖದ ಗುಣಮಟ್ಟ: {score}%',
  },

  onbPendingTitle: {
    en: 'Application Under Review',
    mr: 'अर्ज तपासणीखाली आहे',
    kn: 'ಅರ್ಜಿ ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ',
  },
  onbPendingSubtitle: {
    en: 'Your dairy administrator is verifying your registration details and face enrollment.',
    mr: 'तुमचे डेअरी प्रशासक तुमचा नोंदणी तपशील व चेहरा पडताळणी तपासत आहेत.',
    kn: 'ನಿಮ್ಮ ಡೈರಿ ನಿರ್ವಾಹಕರು ನಿಮ್ಮ ನೋಂದಣಿ ವಿವರಗಳು ಮತ್ತು ಮುಖ ನೋಂದಣಿಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದ್ದಾರೆ.',
  },
  onbPendingRejectedTitle: {
    en: 'Registration Returned',
    mr: 'नोंदणी नाकारली / परत पाठवली',
    kn: 'ನೋಂದಣಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
  },
  onbPendingStepSubmitted: {
    en: 'Registration Submitted',
    mr: 'नोंदणी सादर केली',
    kn: 'ನೋಂದಣಿ ಸಲ್ಲಿಸಲಾಗಿದೆ',
  },
  onbPendingStepReview: {
    en: 'Dairy Verification',
    mr: 'डेअरी पडताळणी सुरू',
    kn: 'ಡೈರಿ ಪರಿಶೀಲನೆ',
  },
  onbPendingStepActive: {
    en: 'Portal Activated',
    mr: 'पोर्टल सक्रिय होईल',
    kn: 'ಪೋರ್ಟಲ್ ಸಕ್ರಿಯಗೊಳ್ಳಲಿದೆ',
  },
  onbPendingCheckNowBtn: {
    en: 'Check Approval Status',
    mr: 'मंजुरी स्थिती तपासा',
    kn: 'ಅನುಮೋದನೆ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ',
  },
  onbPendingApplyAgainBtn: {
    en: 'Submit New Registration',
    mr: 'पुन्हा नोंदणी करा',
    kn: 'ಹೊಸ ನೋಂದಣಿ ಸಲ್ಲಿಸಿ',
  },
  onbPendingHelpBtn: {
    en: 'Contact Dairy Helpdesk',
    mr: 'डेअरी मदत कक्षाशी संपर्क साधा',
    kn: 'ಡೈರಿ ಸಹಾಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ',
  },

  // Farmer Bottom Tabs & Home Dashboard
  farmerTabHome: { en: 'Home', mr: 'मुख्यपृष्ठ', kn: 'ಮುಖಪುಟ' },
  farmerTabCollection: { en: 'Collection', mr: 'संकलन', kn: 'ಹಾಲು' },
  farmerTabKhata: { en: 'Khata', mr: 'खाते', kn: 'ಖಾತೆ' },
  farmerTabBills: { en: 'Bills', mr: 'बिले', kn: 'ಬಿಲ್‌ಗಳು' },
  farmerTabProfile: { en: 'Profile', mr: 'प्रोफाइल', kn: 'ಪ್ರೊಫೈಲ್' },

  farmerHomeGreetingPrefix: { en: 'Namaste,', mr: 'नमस्कार,', kn: 'ನಮಸ್ಕಾರ,' },
  farmerHomeSwitchBtn: { en: 'Switch ▾', mr: 'बदला ▾', kn: 'ಬದಲಾಯಿಸಿ ▾' },
  farmerHomeLiveTag: { en: 'Live Sync', mr: 'थेट जोडलेले', kn: 'ಲೈವ್ ಸಂಪರ್ಕ' },
  farmerHomeAutoSyncTag: { en: 'Auto Sync', mr: 'स्वयं संकलन', kn: 'ಸ್ವಯಂ ಸಂಪರ್ಕ' },
  farmerHomeConnectingTag: { en: 'Connecting...', mr: 'जोडत आहे...', kn: 'ಸಂಪರ್ಕಿಸುತ್ತಿದೆ...' },
  farmerHomeOfflineTag: { en: 'Cached Mode', mr: 'ऑफलाइन जतन', kn: 'ಆಫ್‌ಲೈನ್ ಮೋಡ್' },
  farmerHomeTestFaceBtn: { en: 'Test Face', mr: 'चेहरा तपासा', kn: 'ಮುಖ ಪರೀಕ್ಷೆ' },
  farmerHomeTodayCardTitle: {
    en: "Today's Milk Delivery",
    mr: 'आजचे दूध संकलन',
    kn: 'ಇಂದಿನ ಹಾಲು ಪೂರೈಕೆ',
  },
  farmerHomeNoTodayTitle: {
    en: 'No Milk Entry Recorded Today',
    mr: 'आजची कोणतीही दूध नोंद नाही',
    kn: 'ಇಂದು ಯಾವುದೇ ಹಾಲು ನಮೂದು ದಾಖಲಾಗಿಲ್ಲ',
  },
  farmerHomeNoTodaySub: {
    en: 'Your next morning or evening pour will appear here as soon as the center submits it.',
    mr: 'केंद्रावर दूध संकलन नोंद होताच सकाळ किंवा संध्याकाळचा तपशील येथे त्वरित दिसेल.',
    kn: 'ಕೇಂದ್ರದಲ್ಲಿ ಹಾಲು ಸಂಗ್ರಹಣೆ ದಾಖಲಾದ ತಕ್ಷಣ ಬೆಳಗಿನ ಅಥವಾ ಸಂಜೆಯ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.',
  },
  farmerHomeMorningLabel: { en: 'Morning', mr: 'सकाळ', kn: 'ಬೆಳಗ್ಗೆ' },
  farmerHomeEveningLabel: { en: 'Evening', mr: 'संध्याकाळ', kn: 'ಸಂಜೆ' },
  farmerHomeKhataCardTitle: {
    en: 'Khata Ledger Balance',
    mr: 'खाते शिल्लक (खतावणी)',
    kn: 'ಖಾತೆ ಬಾಕಿ ಮೊತ್ತ',
  },
  farmerHomePayableToYou: {
    en: 'Payable to You',
    mr: 'तुमची येणे रक्कम',
    kn: 'ನಿಮಗೆ ಬರಬೇಕಾದ ಮೊತ್ತ',
  },
  farmerHomeDueToDairy: {
    en: 'Due to Dairy',
    mr: 'डेअरीचे देणे',
    kn: 'ಡೈರಿಗೆ ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ',
  },
  farmerHomeMilkCreditsStat: { en: 'Milk Credits', mr: 'दूध जमा', kn: 'ಹಾಲು ಜಮಾ' },
  farmerHomeFeedDebitsStat: { en: 'Feed Debits', mr: 'पशुखाद्य वजा', kn: 'ಮೇವು ಖರ್ಚು' },
  farmerHomeOtherDebitsStat: { en: 'Other / Advances', mr: 'इतर / उचल', kn: 'ಇತರ / ಮುಂಗಡ' },
  farmerHomeMonthTitle: {
    en: '{monthYear} Summary',
    mr: '{monthYear} सारांश',
    kn: '{monthYear} ಸಾರಾಂಶ',
  },
  farmerHomeTotalMilkStat: { en: 'Total Milk', mr: 'एकूण दूध', kn: 'ಒಟ್ಟು ಹಾಲು' },
  farmerHomeAvgQualityStat: { en: 'Avg FAT / SNF', mr: 'सरासरी FAT / SNF', kn: 'ಸರಾಸರಿ FAT / SNF' },
  farmerHomeQuickAccessTitle: { en: 'Quick Actions', mr: 'त्वरित सेवा', kn: 'ತ್ವರಿತ ಸೇವೆಗಳು' },
  farmerHomeActionMilkBook: { en: 'Milk Book', mr: 'दूध पासबुक', kn: 'ಹಾಲಿನ ಪುಸ್ತಕ' },
  farmerHomeActionKhata: { en: 'Khata & Advances', mr: 'खाते व उचल', kn: 'ಖಾತೆ ಮತ್ತು ಮುಂಗಡ' },
  farmerHomeActionBills: { en: 'Billing Cycles', mr: 'बिल पत्रके', kn: 'ಬಿಲ್ ವಿವರಗಳು' },
  farmerHomeActionSupport: { en: 'Support & FAQ', mr: 'मदत केंद्र', kn: 'ಸಹಾಯ ಕೇಂದ್ರ' },
  farmerHomeRatePerUnitLabel: { en: 'Rate', mr: 'दर', kn: 'ದರ' },
  farmerHomeValueLabel: { en: 'Amount', mr: 'रक्कम', kn: 'ಮೊತ್ತ' },

  // Farmer Milk Collection / Book
  farmerColHeaderTitle: { en: 'Milk Collection', mr: 'दूध संकलन', kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ' },
  farmerColHeaderSubtitle: {
    en: 'Shift-wise daily receipts & monthly dairy book',
    mr: 'वेळेनुसार दैनंदिन पावत्या आणि मासिक दूध पासबुक',
    kn: 'ದೈನಂದಿನ ರಸೀದಿಗಳು ಮತ್ತು ಮಾಸಿಕ ಹಾಲಿನ ಪುಸ್ತಕ',
  },
  farmerColDateAll: { en: 'All Dates', mr: 'सर्व तारखा', kn: 'ಎಲ್ಲಾ ದಿನಾಂಕಗಳು' },
  farmerColDate7d: { en: 'Last 7 Days', mr: 'मागील ७ दिवस', kn: 'ಕಳೆದ 7 ದಿನಗಳು' },
  farmerColDate30d: { en: 'Last 30 Days', mr: 'मागील ३० दिवस', kn: 'ಕಳೆದ 30 ದಿನಗಳು' },
  farmerColDateCustom: { en: 'Custom', mr: 'निवडलेल्या तारखा', kn: 'ಕಸ್ಟಮ್ ದಿನಾಂಕ' },
  farmerColModeList: { en: 'Entry List', mr: 'यादी', kn: 'ಪಟ್ಟಿ' },
  farmerColModeBook: { en: 'Dairy Book', mr: 'पासबुक', kn: 'ಹಾಲಿನ ಪುಸ್ತಕ' },
  farmerColExportPdfBtn: { en: 'PDF / Print', mr: 'PDF / प्रिंट', kn: 'PDF / ಪ್ರಿಂಟ್' },
  farmerColDailyTotalLabel: { en: 'Daily Total:', mr: 'दैनिक एकूण:', kn: 'ದೈನಂದಿನ ಒಟ್ಟು:' },
  farmerColNoEntriesTitle: {
    en: 'No Collection Records Found',
    mr: 'कोणत्याही दूध नोंदी आढळल्या नाहीत',
    kn: 'ಯಾವುದೇ ಹಾಲು ಸಂಗ್ರಹಣೆ ದಾಖಲೆಗಳಿಲ್ಲ',
  },
  farmerColNoEntriesSub: {
    en: 'Try changing the shift, animal, or date range filter above.',
    mr: 'कृपया वरील शिफ्ट, जनावर किंवा तारखेचा फिल्टर बदलून पहा.',
    kn: 'ದಯವಿಟ್ಟು ಮೇಲಿನ ಶಿಫ್ಟ್, ಪಶು ಅಥವಾ ದಿನಾಂಕದ ಫಿಲ್ಟರ್ ಬದಲಾಯಿಸಿ.',
  },
  farmerColReceiptModalTitle: {
    en: 'Collection Receipt',
    mr: 'दूध संकलन पावती',
    kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ರಸೀದಿ',
  },
  farmerColReceiptNumber: { en: 'Receipt No.', mr: 'पावती क्र.', kn: 'ರಸೀದಿ ಸಂಖ್ಯೆ' },
  farmerColReceiptCenter: { en: 'Collection Center', mr: 'संकलन केंद्र', kn: 'ಸಂಗ್ರಹಣಾ ಕೇಂದ್ರ' },
  farmerColReceiptDateTime: { en: 'Date & Shift', mr: 'तारीख व वेळ', kn: 'ದಿನಾಂಕ ಮತ್ತು ಶಿಫ್ಟ್' },
  farmerColCustomDateModalTitle: {
    en: 'Custom Date Range',
    mr: 'विशिष्ट तारीख निवडा',
    kn: 'ಕಸ್ಟಮ್ ದಿನಾಂಕ ಆಯ್ಕೆ',
  },
  farmerColStartDateLabel: {
    en: 'Start Date (YYYY-MM-DD)',
    mr: 'सुरुवातीची तारीख (YYYY-MM-DD)',
    kn: 'ಪ್ರಾರಂಭ ದಿನಾಂಕ (YYYY-MM-DD)',
  },
  farmerColEndDateLabel: {
    en: 'End Date (YYYY-MM-DD)',
    mr: 'शेवटची तारीख (YYYY-MM-DD)',
    kn: 'ಅಂತಿಮ ದಿನಾಂಕ (YYYY-MM-DD)',
  },
  farmerColApplyFilterBtn: { en: 'Apply Filter', mr: 'फिल्टर लावा', kn: 'ಫಿಲ್ಟರ್ ಅನ್ವಯಿಸಿ' },
  farmerColQuantityCol: { en: 'Quantity', mr: 'प्रमाण', kn: 'ಪ್ರಮಾಣ' },
  farmerColFatSnfCol: { en: 'FAT / SNF', mr: 'FAT / SNF', kn: 'FAT / SNF' },

  // Farmer Ledger Extras
  farmerLedgerCurrentBal: { en: 'Current Balance', mr: 'सध्याची शिल्लक', kn: 'ಪ್ರಸ್ತುತ ಬಾಕಿ' },
  farmerLedgerTotalCredits: { en: 'Total Credits', mr: 'एकूण जमा', kn: 'ಒಟ್ಟು ಜಮಾ' },
  farmerLedgerFeedDebits: { en: 'Feed Debits', mr: 'पशुखाद्य वजा', kn: 'ಮೇವು ಖರ್ಚು' },
  farmerLedgerAllLabel: { en: 'all', mr: 'एकूण', kn: 'ಒಟ್ಟು' },
  farmerLedgerMilkCreditItem: {
    en: 'Milk Intake Credit',
    mr: 'दूध संकलन जमा',
    kn: 'ಹಾಲು ಪೂರೈಕೆ ಜಮಾ',
  },
  farmerLedgerFeedDebitItem: {
    en: 'Cattle Feed Debit',
    mr: 'पशुखाद्य वजा',
    kn: 'ಪಶು ಆಹಾರ ಖರ್ಚು',
  },
  farmerLedgerPaymentItem: {
    en: 'Payout Settlement',
    mr: 'बिल पेमेंट / देय',
    kn: 'ಪಾವತಿ ವಿತರಣೆ',
  },
  farmerLedgerDeductionPaymentDesc: {
    en: 'Deduction / Payment',
    mr: 'कपात / पेमेंट',
    kn: 'ಕಡಿತ / ಪಾವತಿ',
  },
  farmerLedgerRunningBalanceLabel: { en: 'Balance', mr: 'शिल्लक', kn: 'ಬಾಕಿ' },
  farmerLedgerCategoryAll: { en: 'All', mr: 'सर्व', kn: 'ಎಲ್ಲಾ' },
  farmerLedgerCategoryMilk: { en: 'Milk', mr: 'दूध', kn: 'ಹಾಲು' },
  farmerLedgerCategoryFeed: { en: 'Feed', mr: 'पशुखाद्य', kn: 'ಮೇವು' },
  farmerLedgerCategoryPayouts: { en: 'Payments', mr: 'पेमेंट', kn: 'ಪಾವತಿ' },
  farmerLedgerOutstandingAdvTitle: {
    en: 'Outstanding Advance Balance',
    mr: 'एकूण थकीत उचल शिल्लक',
    kn: 'ಬಾಕಿ ಇರುವ ಮುಂಗಡ ಮೊತ್ತ',
  },
  farmerLedgerPrincipalPrefix: { en: 'Principal:', mr: 'मूळ रक्कम:', kn: 'ಅಸಲು:' },
  farmerLedgerRecoveredPrefix: { en: 'Recovered:', mr: 'वसुली:', kn: 'ವಸೂಲಾತಿ:' },
  farmerLedgerInstallmentTag: { en: 'Installment Plan', mr: 'हप्ता योजना', kn: 'ಕಂತು ಯೋಜನೆ' },
  farmerLedgerMonthlyRecoveryTag: { en: 'Monthly Recovery', mr: 'मासिक वसुली', kn: 'ಮಾಸಿಕ ವಸೂಲಾತಿ' },
  farmerLedgerAdvanceReqTitle: {
    en: 'Request Dairy Advance',
    mr: 'नवीन उचल मागणी करा',
    kn: 'ಡೈರಿ ಮುಂಗಡ ವಿನಂತಿಸಿ',
  },
  farmerLedgerAdvanceAmtLabel: {
    en: 'Requested Amount (₹)',
    mr: 'मागणी केलेली रक्कम (₹)',
    kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ (₹)',
  },
  farmerLedgerAdvanceReasonLabel: {
    en: 'Purpose / Reason',
    mr: 'उद्देश / कारण',
    kn: 'ಉದ್ದೇಶ / ಕಾರಣ',
  },
  farmerLedgerAdvanceReasonPlaceholder: {
    en: 'e.g. Cattle feed or farm expense',
    mr: 'उदा. पशुखाद्य किंवा शेती खर्च',
    kn: 'ಉದಾ. ಪಶು ಆಹಾರ ಅಥವಾ ಕೃಷಿ ವೆಚ್ಚ',
  },
  farmerLedgerAdvanceSubmitBtn: {
    en: 'Submit Request',
    mr: 'मागणी पाठवा',
    kn: 'ವಿನಂತಿ ಸಲ್ಲಿಸಿ',
  },
  farmerLedgerAdvanceSuccessMsg: {
    en: 'Advance request submitted to dairy administrator for approval.',
    mr: 'उचल मागणी मंजुरीसाठी डेअरी व्यवस्थापकाकडे पाठवली आहे.',
    kn: 'ಮುಂಗಡ ವಿನಂತಿಯನ್ನು ಅನುಮೋದನೆಗಾಗಿ ಡೈರಿ ನಿರ್ವಾಹಕರಿಗೆ ಸಲ್ಲಿಸಲಾಗಿದೆ.',
  },
  farmerLedgerBonusFixed: { en: 'Fixed', mr: 'निश्चित', kn: 'ನಿಗದಿತ' },
  farmerLedgerBonusVolume: { en: 'Volume', mr: 'प्रमाण', kn: 'ಪ್ರಮಾಣ' },
  farmerLedgerBonusQuality: { en: 'Quality', mr: 'गुणवत्ता', kn: 'ಗುಣಮಟ್ಟ' },
  farmerLedgerBonusValuePct: { en: 'Value %', mr: 'रक्कम %', kn: 'ಮೌಲ್ಯ %' },
  farmerLedgerBonusOverride: { en: 'Manual Override', mr: 'सुधारित', kn: 'ತಿದ್ದುಪಡಿ' },
  farmerLedgerBonusDays: { en: '{count} days', mr: '{count} दिवस', kn: '{count} ದಿನಗಳು' },

  // Farmer Bills Screen
  farmerBillsTitle: { en: 'Billing Cycles', mr: 'दूध बिल पत्रके', kn: 'ಬಿಲ್ ಪತ್ರಗಳು' },
  farmerBillsSubtitle: {
    en: 'Settlements, deductions & payment status',
    mr: 'हिशोब, वजावट आणि पेमेंटची सद्यस्थिती',
    kn: 'ಪಾವತಿ ವಿವರಗಳು, ಕಡಿತಗಳು ಮತ್ತು ಸ್ಥಿತಿ',
  },
  farmerBillsTotalMilk: { en: 'Total Milk', mr: 'एकूण दूध', kn: 'ಒಟ್ಟು ಹಾಲು' },
  farmerBillsGrossEarnings: { en: 'Gross Earnings', mr: 'एकूण दूध रक्कम', kn: 'ಒಟ್ಟು ಹಾಲಿನ ಆದಾಯ' },
  farmerBillsDeductions: { en: 'Deductions', mr: 'एकूण वजावट', kn: 'ಒಟ್ಟು ಕಡಿತಗಳು' },
  farmerBillsNetSummary: {
    en: 'Net Payable (Paid {paid} • Due {due})',
    mr: 'निव्वळ देय (दिलेले {paid} • बाकी {due})',
    kn: 'ನಿವ್ವಳ ಪಾವತಿ (ಪಾವತಿ {paid} • ಬಾಕಿ {due})',
  },
  farmerBillsPaidOnPrefix: {
    en: 'Paid on {date}',
    mr: '{date} रोजी जमा',
    kn: '{date} ರಂದು ಪಾವತಿ',
  },
  farmerBillsEmptyTitle: {
    en: 'No Billing Cycles Yet',
    mr: 'कोणतेही बिल अद्याप तयार नाही',
    kn: 'ಇನ್ನೂ ಯಾವುದೇ ಬಿಲ್ ಸಿದ್ಧವಾಗಿಲ್ಲ',
  },
  farmerBillsEmptySub: {
    en: 'Generated billing cycles and payout statements from your dairy will appear here.',
    mr: 'डेअरीने तयार केलेली बिल पत्रके व देयक तपशील येथे दिसतील.',
    kn: 'ನಿಮ್ಮ ಡೈರಿಯಿಂದ ರಚಿಸಲಾದ ಬಿಲ್ ಆವರ್ತಗಳು ಮತ್ತು ಪಾವತಿ ವಿವರಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.',
  },
  farmerBillsModalTitle: {
    en: 'Billing Statement',
    mr: 'बिल तपशील पत्रक',
    kn: 'ಬಿಲ್ ವಿವರ ಪತ್ರ',
  },
  farmerBillsInvoicePrefix: { en: 'Invoice #{number}', mr: 'पावती #{number}', kn: 'ಇನ್‌ವಾಯ್ಸ್ #{number}' },
  farmerBillsCycleDuration: { en: 'Cycle Duration', mr: 'बिल कालावधी', kn: 'ಬಿಲ್ ಅವಧಿ' },
  farmerBillsTotalSupplied: { en: 'Total Milk Supplied', mr: 'एकूण दूध पुरवठा', kn: 'ಒಟ್ಟು ಹಾಲು ಪೂರೈಕೆ' },
  farmerBillsGrossValue: { en: 'Gross Milk Value', mr: 'एकूण दूध मूल्य', kn: 'ಒಟ್ಟು ಹಾಲಿನ ಮೌಲ್ಯ' },
  farmerBillsFeedDed: { en: 'Cattle Feed Deductions', mr: 'पशुखाद्य वजावट', kn: 'ಪಶು ಆಹಾರ ಕಡಿತ' },
  farmerBillsOtherDed: {
    en: 'Other Deductions / Advances',
    mr: 'इतर वजावट / उचल',
    kn: 'ಇತರ ಕಡಿತಗಳು / ಮುಂಗಡ',
  },
  farmerBillsPaidToDate: {
    en: 'Amount Paid to Date',
    mr: 'आतापर्यंत दिलेली रक्कम',
    kn: 'ಇಲ್ಲಿಯವರೆಗೆ ಪಾವತಿಸಿದ ಮೊತ್ತ',
  },
  farmerBillsRemainingDue: {
    en: 'Remaining Payable Balance',
    mr: 'शिल्लक देय रक्कम',
    kn: 'ಉಳಿದ ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ',
  },
  farmerBillsDateWiseHeading: {
    en: 'Date-Wise Statement ({count} entries)',
    mr: 'तारीखनिहाय तपशील ({count} नोंदी)',
    kn: 'ದಿನಾಂಕವಾರು ವಿವರ ({count} ನಮೂದುಗಳು)',
  },
  farmerBillsSettlementHeading: {
    en: 'Bank Settlement Details',
    mr: 'बँक पेमेंट तपशील',
    kn: 'ಬ್ಯಾಂಕ್ ಪಾವತಿ ವಿವರಗಳು',
  },
  farmerBillsSettledViaText: {
    en: 'Paid via {mode} on {date}',
    mr: '{date} रोजी {mode} द्वारे जमा',
    kn: '{date} ರಂದು {mode} ಮೂಲಕ ಪಾವತಿಸಲಾಗಿದೆ',
  },
  farmerBillsDirectTransferFallback: {
    en: 'Direct Bank Transfer',
    mr: 'थेट बँक हस्तांतरण',
    kn: 'ನೇರ ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ',
  },

  // Profile, Face Update, Diagnostics
  farmerProfDefaultName: {
    en: 'DDFarm Registered Producer',
    mr: 'DDFarm नोंदणीकृत उत्पादक',
    kn: 'DDFarm ನೋಂದಾಯಿತ ಉತ್ಪಾದಕ',
  },
  farmerProfVerifiedProducer: {
    en: 'Verified Producer',
    mr: 'पडताळलेले उत्पादक',
    kn: 'ಪರಿಶೀಲಿತ ಉತ್ಪಾದಕರು',
  },
  farmerProfMemberIdLabel: { en: 'Member ID', mr: 'सभासद क्र.', kn: 'ಸದಸ್ಯ ID' },
  farmerProfMembershipsTitle: {
    en: 'Dairy Memberships',
    mr: 'डेअरी सभासदत्वे',
    kn: 'ಡೈರಿ ಸದಸ್ಯತ್ವಗಳು',
  },
  farmerProfSwitchAction: { en: 'Switch', mr: 'बदला', kn: 'ಬದಲಾಯಿಸಿ' },
  farmerProfBankSectionTitle: {
    en: 'Bank Beneficiary Details',
    mr: 'बँक लाभार्थी तपशील',
    kn: 'ಬ್ಯಾಂಕ್ ಖಾತೆ ವಿವರಗಳು',
  },
  farmerProfAccountNoLabel: { en: 'Account No.', mr: 'खाते क्र.', kn: 'ಖಾತೆ ಸಂಖ್ಯೆ' },
  farmerProfNotLinked: { en: 'Not linked', mr: 'जोडलेले नाही', kn: 'ಲಿಂಕ್ ಆಗಿಲ್ಲ' },
  farmerProfBiometricsSection: {
    en: 'Biometrics & Devices',
    mr: 'बायोमेट्रिक्स व उपकरणे',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ಸ್ ಮತ್ತು ಸಾಧನಗಳು',
  },
  farmerProfUpdateFaceItem: {
    en: 'Update Face Recognition',
    mr: 'चेहरा ओळख अद्ययावत करा',
    kn: 'ಮುಖ ಗುರುತಿಸುವಿಕೆ ನವೀಕರಿಸಿ',
  },
  farmerProfDiagnosticsItem: {
    en: 'Face AI Diagnostics',
    mr: 'चेहरा AI तपासणी',
    kn: 'ಮುಖ AI ರೋಗನಿರ್ಣಯ',
  },
  farmerProfDevicesItem: {
    en: 'Personal Device Security',
    mr: 'वैयक्तिक डिव्हाइस सुरक्षा',
    kn: 'ವೈಯಕ್ತಿಕ ಸಾಧನ ಭದ್ರತೆ',
  },
  farmerProfAppSettingsTitle: {
    en: 'Application Settings',
    mr: 'अ‍ॅप सेटिंग्ज',
    kn: 'ಅಪ್ಲಿಕೇಶನ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  },
  farmerProfLogoutBtn: {
    en: 'Secure Logout',
    mr: 'सुरक्षित लॉगआउट',
    kn: 'ಸುರಕ್ಷಿತ ಲಾಗ್‌ಔಟ್',
  },
  farmerProfLogoutConfirmMsg: {
    en: 'Are you sure you want to sign out of your DDFarm account?',
    mr: 'तुम्हाला तुमच्या DDFarm खात्यातून लॉगआउट करायचे आहे का?',
    kn: 'ನಿಮ್ಮ DDFarm ಖಾತೆಯಿಂದ ಸೈನ್ ಔಟ್ ಮಾಡಲು ಖಚಿತವಾಗಿದ್ದೀರಾ?',
  },
  farmerFaceUpdateHeader: {
    en: 'Update Face Enrollment',
    mr: 'चेहरा नोंदणी अद्ययावत करा',
    kn: 'ಮುಖ ನೋಂದಣಿ ನವೀಕರಿಸಿ',
  },
  farmerFaceUpdateSub: {
    en: 'Re-capture your face photo if lighting, appearance, or camera angle changed.',
    mr: 'चेहऱ्यात बदल झाला असल्यास किंवा ओळख अडचण येत असल्यास नवीन फोटो काढा.',
    kn: 'ಕೇಂದ್ರದಲ್ಲಿ ಗುರುತಿಸುವಿಕೆ ಸುಧಾರಿಸಲು ನಿಮ್ಮ ಹೊಸ ಮುಖದ ಫೋಟೋವನ್ನು ನವೀಕರಿಸಿ.',
  },
  farmerFaceDiagHeader: {
    en: 'Face AI Diagnostics',
    mr: 'चेहरा AI चाचणी व तपासणी',
    kn: 'ಮುಖ AI ಪರೀಕ್ಷೆ ಮತ್ತು ವಿಶ್ಲೇಷಣೆ',
  },
  farmerFaceDiagCosineText: {
    en: 'Cosine Similarity: {score}% (Threshold: {threshold}%)',
    mr: 'साम्य गुण (Cosine Similarity): {score}% (मर्यादा: {threshold}%)',
    kn: 'ಹೋಲಿಕೆ ಸ್ಕೋರ್ (Cosine Similarity): {score}% (ಮಿತಿ: {threshold}%)',
  },

  // Support Portal (Farmer + Staff)
  supportStatusOpen: { en: 'Open', mr: 'सुरू', kn: 'ತೆರೆದಿದೆ' },
  supportStatusWaitingCust: {
    en: 'Waiting Customer',
    mr: 'ग्राहकाची प्रतीक्षा',
    kn: 'ಗ್ರಾಹಕರ ನಿರೀಕ್ಷೆ',
  },
  supportStatusEscalated: { en: 'Escalated', mr: 'वरिष्ठांकडे वर्ग', kn: 'ಮೇಲಧಿಕಾರಿಗೆ ವರ್ಗ' },
  supportStatusResolved: { en: 'Resolved', mr: 'सोडवले', kn: 'ಪರಿಹರಿಸಲಾಗಿದೆ' },
  supportStatusClosed: { en: 'Closed', mr: 'बंद', kn: 'ಮುಚ್ಚಲಾಗಿದೆ' },
  supportSlaBreachedLabel: { en: 'SLA Breached', mr: 'वेळ मर्यादा ओलांडली', kn: 'SLA ಮೀರಿದೆ' },
  supportAssignToMeBtn: { en: 'Assign to Me', mr: 'स्वतःकडे घ्या', kn: 'ನನಗೆ ನಿಯೋಜಿಸಿ' },
  supportWaitCustomerBtn: { en: 'Wait Customer', mr: 'ग्राहकाची प्रतीक्षा', kn: 'ಗ್ರಾಹಕ ನಿರೀಕ್ಷೆ' },
  supportResolveBtn: { en: 'Resolve', mr: 'सोडवले म्हणून चिन्हांकित करा', kn: 'ಪರಿಹರಿಸಿ' },
  supportEscalateBtn: { en: 'Escalate Internal', mr: 'वरिष्ठांकडे पाठवा', kn: 'ಆಂತರಿಕವಾಗಿ ಮೇಲ್ದರ್ಜೆಗೆ' },
  supportInternalNoteLabel: { en: 'Internal Staff Note', mr: 'अंतर्गत स्टाफ नोंद', kn: 'ಆಂತರಿಕ ಸಿಬ್ಬಂದಿ ಟಿಪ್ಪಣಿ' },
  supportSendReplyBtn: { en: 'Send Reply', mr: 'उत्तर पाठवा', kn: 'ಉತ್ತರ ಕಳುಹಿಸಿ' },
  supportReplyPlaceholder: { en: 'Type your response...', mr: 'तुमचे उत्तर येथे लिहा...', kn: 'ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಇಲ್ಲಿ ಬರೆಯಿರಿ...' },
  supportCreateSubjectLabel: { en: 'Subject', mr: 'विषय', kn: 'ವಿಷಯ' },
  supportCreateDescLabel: { en: 'Description', mr: 'सविस्तर माहिती', kn: 'ವಿವರಣೆ' },
  supportCreateSubmitBtn: { en: 'Submit Ticket', mr: 'तक्रार पाठवा', kn: 'ಟಿಕೆಟ್ ಸಲ್ಲಿಸಿ' },

  // Shared Labels & Print Export
  staffModuleDairyLabel: { en: 'Dairy', mr: 'डेअरी', kn: 'ಡೈರಿ' },
  staffModuleRoleLabel: { en: 'Role', mr: 'पद', kn: 'ಪಾತ್ರ' },
  staffModuleScopeLabel: { en: 'Scope', mr: 'कार्यक्षेत्र', kn: 'ವ್ಯಾಪ್ತಿ' },
  staffPendingReviewBadge: { en: 'Pending Review', mr: 'तपासणी प्रलंबित', kn: 'ಪರಿಶೀಲನೆ ಬಾಕಿ' },
  staffModFarmerFallback: { en: 'Farmer', mr: 'शेतकरी', kn: 'ರೈತ' },
  staffModFeedItemFallback: { en: 'Feed', mr: 'पशुखाद्य', kn: 'ಮೇವು' },
  staffModPayoutsSuffix: { en: 'payouts', mr: 'पेमेंट', kn: 'ಪಾವತಿಗಳು' },
  milkExportTitle: {
    en: 'DDFarm Milk Collection Passbook',
    mr: 'DDFarm दूध संकलन पासबुक',
    kn: 'DDFarm ಹಾಲು ಸಂಗ್ರಹಣೆ ಪಾಸ್‌ಬುಕ್',
  },
  milkExportPeriodPrefix: { en: 'Period:', mr: 'कालावधी:', kn: 'ಅವಧಿ:' },
  milkExportFarmerPrefix: { en: 'Farmer:', mr: 'शेतकरी:', kn: 'ರೈತ:' },
  milkExportTotalRowLabel: { en: 'TOTAL', mr: 'एकूण', kn: 'ಒಟ್ಟು' },
  milkExportPdfSavedMsg: {
    en: 'Passbook saved at: {uri}',
    mr: 'पासबुक PDF जतन केले: {uri}',
    kn: 'ಪಾಸ್‌ಬುಕ್ PDF ಇಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ: {uri}',
  },
  milkExportPdfFailedMsg: {
    en: 'Could not generate Milk Passbook PDF. Please try again.',
    mr: 'दूध पासबुक PDF तयार करता आली नाही. कृपया पुन्हा प्रयत्न करा.',
    kn: 'ಹಾಲಿನ ಪಾಸ್‌ಬುಕ್ PDF ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  // === Phase 4.6 Farmer Home, Collection, Ledger, Bills, Support & Diagnostics Extensions ===
  farmerHomeDefaultUser: { en: 'DDFarm Producer', mr: 'DDFarm उत्पादक', kn: 'DDFarm ಉತ್ಪಾದಕ' },
  farmerHomeDefaultDairy: {
    en: 'DDFarm Cooperative Society',
    mr: 'DDFarm दुग्ध सहकारी संस्था',
    kn: 'DDFarm ಸಹಕಾರಿ ಸಂಘ',
  },
  farmerHomeBioAlertTitle: {
    en: 'Face Biometrics Not Enrolled',
    mr: 'चेहरा नोंदणी अपूर्ण आहे',
    kn: 'ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ಸ್ ನೋಂದಾಯಿಸಲಾಗಿಲ್ಲ',
  },
  farmerHomeBioAlertSub: {
    en: 'Please enroll your face (5 quality-checked samples) to enable seamless, instant milk collection recognition at the center.',
    mr: 'केंद्रावर जलद व बिनचूक दूध संकलन ओळखीसाठी कृपया तुमचा चेहरा (५ नमुने) नोंदवा.',
    kn: 'ಕೇಂದ್ರದಲ್ಲಿ ತಕ್ಷಣದ ಹಾಲು ಸಂಗ್ರಹಣೆ ಗುರುತಿಸುವಿಕೆಗಾಗಿ ದಯವಿಟ್ಟು ನಿಮ್ಮ ಮುಖವನ್ನು (5 ಮಾದರಿಗಳು) ನೋಂದಾಯಿಸಿ.',
  },
  farmerHomeEnrollFaceCta: {
    en: 'Enroll Face Biometrics Now (5 Samples) →',
    mr: 'आताच चेहरा नोंदणी पूर्ण करा (५ नमुने) →',
    kn: 'ಈಗಲೇ ಮುಖ ಬಯೋಮೆಟ್ರಿಕ್ಸ್ ನೋಂದಾಯಿಸಿ (5 ಮಾದರಿಗಳು) →',
  },
  farmerHomeShiftBadgeFormat: {
    en: '{shift} SHIFT',
    mr: '{shift} शिफ्ट',
    kn: '{shift} ಶಿಫ್ಟ್',
  },
  farmerHomeTodayShiftBadge: { en: 'TODAY SHIFT', mr: 'आजची पाळी', kn: 'ಇಂದಿನ ಶಿಫ್ಟ್' },
  farmerHomeVolumeLabel: { en: 'Milk Volume', mr: 'दुधाचे प्रमाण', kn: 'ಹಾಲಿನ ಪ್ರಮಾಣ' },
  farmerHomeTodayValueLabel: { en: "Today's Value", mr: 'आजचे मूल्य', kn: 'ಇಂದಿನ ಮೌಲ್ಯ' },
  farmerHomeFatLabel: { en: 'FAT', mr: 'फॅट (FAT)', kn: 'ಫ್ಯಾಟ್ (FAT)' },
  farmerHomeSnfLabel: { en: 'SNF', mr: 'एस.एन.एफ (SNF)', kn: 'ಎಸ್‌ಎನ್‌ಎಫ್ (SNF)' },
  farmerHomeRateUpperLabel: { en: 'RATE', mr: 'दर', kn: 'ದರ' },
  farmerHomeMonthlyPerfSuffix: {
    en: '{monthYear} Performance',
    mr: '{monthYear} कामगिरी',
    kn: '{monthYear} ಕಾರ್ಯಕ್ಷಮತೆ',
  },
  farmerHomePoursBadge: { en: '{count} Pours', mr: '{count} नोंदी', kn: '{count} ಪೂರೈಕೆಗಳು' },
  farmerHomeTotalVolLabel: { en: 'Total Volume', mr: 'एकूण दूध', kn: 'ಒಟ್ಟು ಪ್ರಮಾಣ' },
  farmerHomeAvgFatSnfLabel: { en: 'Avg FAT / SNF', mr: 'सरासरी FAT / SNF', kn: 'ಸರಾಸರಿ FAT / SNF' },
  farmerHomeCowVolLabel: { en: 'Cow Volume', mr: 'गाईचे दूध', kn: 'ಹಸುವಿನ ಹಾಲು' },
  farmerHomeBuffaloVolLabel: { en: 'Buffalo Volume', mr: 'म्हशीचे दूध', kn: 'ಎಮ್ಮೆ ಹಾಲು' },
  farmerHomeQuickHistory: { en: 'Shift History', mr: 'पाळी इतिहास', kn: 'ಶಿಫ್ಟ್ ಇತಿಹಾಸ' },
  farmerHomeQuickStatements: { en: 'Statements', mr: 'बिले व पत्रके', kn: 'ಬಿಲ್ ವಿವರಗಳು' },
  farmerHomeQuickSensor: { en: 'Face Sensor', mr: 'चेहरा तपासणी', kn: 'ಮುಖ ಸಂವೇದಕ' },

  farmerColNoEntryShort: { en: 'No Entry', mr: 'नोंद नाही', kn: 'ನಮೂದು ಇಲ್ಲ' },
  farmerColPourSingular: { en: 'Pour', mr: 'नोंद', kn: 'ಪೂರೈಕೆ' },
  farmerColPourPlural: { en: 'Pours', mr: 'नोंदी', kn: 'ಪೂರೈಕೆಗಳು' },
  farmerColPrintBtn: { en: 'Print', mr: 'प्रिंट', kn: 'ಪ್ರಿಂಟ್' },
  farmerColExportPdfShort: { en: 'Export PDF', mr: 'PDF डाउनलोड', kn: 'PDF ಡೌನ್‌ಲೋಡ್' },
  farmerColAllShiftsOption: { en: 'All Shifts', mr: 'सर्व पाळ्या', kn: 'ಎಲ್ಲಾ ಶಿಫ್ಟ್‌ಗಳು' },
  farmerColAllMilkOption: { en: 'All Milk', mr: 'सर्व प्रकार', kn: 'ಎಲ್ಲಾ ಹಾಲು' },
  farmerColRangeSummaryLabel: { en: 'All Recorded Dates', mr: 'सर्व नोंदवलेल्या तारखा', kn: 'ಎಲ್ಲಾ ದಾಖಲಾದ ದಿನಾಂಕಗಳು' },
  farmerColPoursSummary: {
    en: '{count} Pours (M:{morning} / E:{evening})',
    mr: '{count} नोंदी (स:{morning} / सं:{evening})',
    kn: '{count} ಪೂರೈಕೆ (ಬೆ:{morning} / ಸಂ:{evening})',
  },
  farmerColFilteredTotalLabel: { en: 'Filtered Total', mr: 'निवडलेल्या कालावधीची रक्कम', kn: 'ಫಿಲ್ಟರ್ ಒಟ್ಟು ಮೊತ್ತ' },
  farmerColNoMatchListSub: {
    en: 'No milk collection transactions match the selected filter.',
    mr: 'निवडलेल्या फिल्टरनुसार कोणतेही दूध संकलन सापडले नाही.',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಫಿಲ್ಟರ್‌ಗೆ ಹೊಂದಿಕೆಯಾಗುವ ಯಾವುದೇ ಹಾಲು ಸಂಗ್ರಹಣೆ ಇಲ್ಲ.',
  },
  farmerColOfficerPrefix: { en: 'Officer:', mr: 'अधिकारी:', kn: 'ಅಧಿಕಾರಿ:' },
  farmerColTotalAmtCol: { en: 'Total Amount', mr: 'एकूण रक्कम', kn: 'ಒಟ್ಟು ಮೊತ್ತ' },
  farmerColInvalidDateTitle: { en: 'Invalid Date Format', mr: 'अयोग्य तारीख स्वरूप', kn: 'ಅಮಾನ್ಯ ದಿನಾಂಕ ಸ್ವರೂಪ' },
  farmerColInvalidDateMsg: {
    en: 'Please enter dates in YYYY-MM-DD format (e.g. 2026-12-04).',
    mr: 'कृपया तारीख YYYY-MM-DD स्वरूपात टाका (उदा. 2026-12-04).',
    kn: 'ದಯವಿಟ್ಟು ದಿನಾಂಕವನ್ನು YYYY-MM-DD ಸ್ವರೂಪದಲ್ಲಿ ನಮೂದಿಸಿ (ಉದಾ. 2026-12-04).',
  },
  farmerColInvalidRangeTitle: { en: 'Invalid Date Range', mr: 'अयोग्य तारीख कालावधी', kn: 'ಅಮಾನ್ಯ ದಿನಾಂಕ ಶ್ರೇಣಿ' },
  farmerColInvalidRangeMsg: {
    en: 'From date cannot be after To date.',
    mr: 'सुरुवातीची तारीख शेवटच्या तारखेनंतरची असू शकत नाही.',
    kn: 'ಪ್ರಾರಂಭ ದಿನಾಂಕವು ಅಂತಿಮ ದಿನಾಂಕಕ್ಕಿಂತ ನಂತರವಿರಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  },
  farmerColPrintFailedTitle: { en: 'Print Failed', mr: 'प्रिंट अयशस्वी', kn: 'ಪ್ರಿಂಟ್ ವಿಫಲವಾಗಿದೆ' },
  farmerColPdfFailedTitle: { en: 'PDF Export Failed', mr: 'PDF डाउनलोड अयशस्वी', kn: 'PDF ರಫ್ತು ವಿಫಲವಾಗಿದೆ' },
  farmerColReceiptSubtitle: { en: 'Receipt #{num}', mr: 'पावती क्र. #{num}', kn: 'ರಸೀದಿ ಸಂಖ್ಯೆ #{num}' },
  farmerColBioAuthBadge: {
    en: 'Biometrically Authenticated',
    mr: 'बायोमेट्रिक प्रमाणित',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
  },
  farmerColReceiptAnimal: { en: 'Animal Milk Category', mr: 'दुधाचा प्रकार', kn: 'ಹಾಲಿನ ವರ್ಗ' },
  farmerColReceiptShift: { en: 'Collection Shift', mr: 'संकलन पाळी', kn: 'ಸಂಗ್ರಹಣೆ ಶಿಫ್ಟ್' },
  farmerColReceiptNetQty: { en: 'Net Measured Quantity', mr: 'निव्वळ मोजलेले प्रमाण', kn: 'ನಿವ್ವಳ ಅಳತೆ ಪ್ರಮಾಣ' },
  farmerColReceiptFatFull: { en: 'Fat Percentage (FAT)', mr: 'फॅट टक्केवारी (FAT)', kn: 'ಫ್ಯಾಟ್ ಶೇಕಡಾವಾರು (FAT)' },
  farmerColReceiptSnfFull: { en: 'Solids-Not-Fat (SNF)', mr: 'एस.एन.एफ (SNF)', kn: 'ಎಸ್‌ಎನ್‌ಎಫ್ (SNF)' },
  farmerColReceiptLactoFull: { en: 'Lactometer Degree', mr: 'लॅक्टोमीटर डिग्री', kn: 'ಲ್ಯಾಕ್ಟೋಮೀಟರ್ ಡಿಗ್ರಿ' },
  farmerColReceiptOfficialRate: { en: 'Official Applied Rate', mr: 'अधिकृत दर', kn: 'ಅಧಿಕೃತ ದರ' },
  farmerColReceiptGrossCredit: { en: 'Gross Shift Credit', mr: 'पाळीची एकूण रक्कम', kn: 'ಶಿಫ್ಟ್ ಒಟ್ಟು ಜಮಾ' },
  farmerColReceiptCertifiedBy: {
    en: 'Certified Collection Officer:',
    mr: 'प्रमाणित संकलन अधिकारी:',
    kn: 'ಪ್ರಮಾಣೀಕೃತ ಸಂಗ್ರಹಣಾ ಅಧಿಕಾರಿ:',
  },

  farmerLedgerNoEntriesTitle: { en: 'No Ledger Entries', mr: 'खाते नोंद नाही', kn: 'ಯಾವುದೇ ಖಾತೆ ನಮೂದು ಇಲ್ಲ' },
  farmerLedgerNoEntriesDesc: {
    en: 'Your Khata ledger does not have any recorded transactions yet.',
    mr: 'तुमच्या खात्यात अद्याप कोणताही व्यवहार नोंदवलेला नाही.',
    kn: 'ನಿಮ್ಮ ಖಾತೆಯಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ವಹಿವಾಟು ದಾಖಲಾಗಿಲ್ಲ.',
  },
  farmerLedgerAuditNote: {
    en: 'Official Dairy Khata: Double-entry audit trail certified by dairy administration.',
    mr: 'अधिकृत दुग्ध खाते: डेअरी प्रशासनाद्वारे प्रमाणित दुहेरी नोंद लेखातपासणी प्रणाली.',
    kn: 'ಅಧಿಕೃತ ಡೈರಿ ಖಾತೆ: ಡೈರಿ ಆಡಳಿತದಿಂದ ಪ್ರಮಾಣೀಕೃತ ಡಬಲ್-ಎಂಟ್ರಿ ಆಡಿಟ್ ವಿವರ.',
  },
  farmerLedgerFeedReturnCredit: { en: 'Feed Return / Repayment', mr: 'पशुखाद्य परत / जमा', kn: 'ಮೇವು ವಾಪಸು / ಮರುಪಾವತಿ' },
  farmerLedgerDairyMilkDebit: { en: 'Dairy Milk Purchase', mr: 'डेअरी दूध खरेदी', kn: 'ಡೈರಿ ಹಾಲು ಖರೀದಿ' },
  farmerLedgerAdvanceDebitItem: { en: 'Advance Debit', mr: 'उचल वजा', kn: 'ಮುಂಗಡ ಖರ್ಚು' },
  farmerLedgerCreditItem: { en: 'Ledger Credit', mr: 'खाते जमा', kn: 'ಖಾತೆ ಜಮಾ' },
  farmerLedgerAdjustmentItem: { en: 'Ledger Adjustment', mr: 'खाते समायोजन', kn: 'ಖಾತೆ ಹೊಂದಾಣಿಕೆ' },
  farmerLedgerOutstandingLabel: { en: 'Outstanding', mr: 'थकीत बाकी', kn: 'ಬಾಕಿ ಮೊತ್ತ' },
  farmerLedgerRefPrefix: { en: 'Ref: #', mr: 'संदर्भ: #', kn: 'ಉಲ್ಲೇಖ: #' },
  farmerLedgerDetailsBtn: { en: 'Details', mr: 'तपशील', kn: 'ವಿವರಗಳು' },
  farmerLedgerBonusExplanationFallback: {
    en: 'Computed on verified dairy milk receipts.',
    mr: 'पडताळलेल्या दूध संकलन पावत्यांवरून गणना केलेले.',
    kn: 'ಪರಿಶೀಲಿಸಿದ ಹಾಲು ಸಂಗ್ರಹಣೆ ರಸೀದಿಗಳ ಆಧಾರದ ಮೇಲೆ ಲೆಕ್ಕಹಾಕಲಾಗಿದೆ.',
  },
  farmerLedgerAdvanceSubtitle: {
    en: 'Submitted to Dairy Supervisor/Admin for approval before disbursement',
    mr: 'वितरणापूर्वी मंजुरीसाठी डेअरी पर्यवेक्षक / व्यवस्थापकांकडे पाठवले जाईल',
    kn: 'ವಿತರಿಸುವ ಮೊದಲು ಅನುಮೋದನೆಗಾಗಿ ಡೈರಿ ಮೇಲ್ವಿಚಾರಕ/ನಿರ್ವಾಹಕರಿಗೆ ಸಲ್ಲಿಸಲಾಗುತ್ತದೆ',
  },
  farmerLedgerAdvanceAmtErr: {
    en: 'Please enter a valid positive advance amount.',
    mr: 'कृपया योग्य व वैध उचल रक्कम टाका.',
    kn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ ಮುಂಗಡ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.',
  },
  farmerLedgerAdvanceReasonErr: {
    en: 'Please provide a clear reason (at least 3 characters).',
    mr: 'कृपया स्पष्ट कारण लिहा (किमान ३ अक्षरे).',
    kn: 'ದಯವಿಟ್ಟು ಸ್ಪಷ್ಟವಾದ ಕಾರಣವನ್ನು ನೀಡಿ (ಕನಿಷ್ಠ 3 ಅಕ್ಷರಗಳು).',
  },
  farmerLedgerIdentityErr: {
    en: 'Customer identity not loaded.',
    mr: 'शेतकरी ओळख अद्याप लोड झाली नाही.',
    kn: 'ಗ್ರಾಹಕರ ಗುರುತು ಲೋಡ್ ಆಗಿಲ್ಲ.',
  },
  farmerLedgerPdfDownloadBtn: { en: 'Download PDF', mr: 'PDF डाउनलोड', kn: 'PDF ಡೌನ್‌ಲೋಡ್' },
  farmerLedgerBonusPdfFailed: {
    en: 'Unable to export bonus statement PDF.',
    mr: 'बोनस पत्रक PDF तयार करता आली नाही.',
    kn: 'ಬೋನಸ್ ವಿವರ PDF ರಫ್ತು ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
  },
  farmerLedgerCowBuffBasis: {
    en: '{total} ({cowLabel} {cow} / {buffLabel} {buff}) • {days} • {quality}',
    mr: '{total} ({cowLabel} {cow} / {buffLabel} {buff}) • {days} • {quality}',
    kn: '{total} ({cowLabel} {cow} / {buffLabel} {buff}) • {days} • {quality}',
  },

  farmerBillsBillNoPrefix: { en: 'Bill #{number}', mr: 'बिल क्र. #{number}', kn: 'ಬಿಲ್ #{number}' },
  farmerBillsCloseBtn: { en: 'Close Statement', mr: 'पत्रक बंद करा', kn: 'ವಿವರ ಪತ್ರ ಮುಚ್ಚಿ' },
  farmerBillsCycleDatesFmt: { en: '{start} to {end}', mr: '{start} ते {end}', kn: '{start} ರಿಂದ {end}' },
  farmerBillsStatementLineMeta: {
    en: '{cat} • {qty} • FAT {fat}% / SNF {snf}% @ {rate}',
    mr: '{cat} • {qty} • फॅट {fat}% / एस.एन.एफ {snf}% @ {rate}',
    kn: '{cat} • {qty} • ಫ್ಯಾಟ್ {fat}% / ಎಸ್‌ಎನ್‌ಎಫ್ {snf}% @ {rate}',
  },

  farmerProfAffiliatedDairyLabel: { en: 'Affiliated Dairy', mr: 'संलग्न डेअरी', kn: 'ಸಂಯೋಜಿತ ಡೈರಿ' },
  farmerProfVillageLabel: { en: 'Village', mr: 'गाव', kn: 'ಗ್ರಾಮ' },
  farmerProfSupplyAnimalsLabel: { en: 'Supply Animals', mr: 'जनावरे', kn: 'ಪಶು ಪ್ರಕಾರ' },
  farmerProfBothAnimalsText: { en: 'Cow & Buffalo', mr: 'गाय व म्हैस', kn: 'ಹಸು ಮತ್ತು ಎಮ್ಮೆ' },
  farmerProfRegisteredCountBadge: { en: '{count} Registered', mr: '{count} नोंदणीकृत', kn: '{count} ನೋಂದಾಯಿತ' },
  farmerProfMembershipsDesc: {
    en: 'Active: {dairyName}. Each dairy has an isolated passbook, ledger, and approval lifecycle.',
    mr: 'सक्रिय: {dairyName}. प्रत्येक डेअरीचे पासबुक, खाते आणि मंजुरी प्रक्रिया स्वतंत्र असते.',
    kn: 'ಸಕ್ರಿಯ: {dairyName}. ಪ್ರತಿಯೊಂದು ಡೈರಿಯು ಪ್ರತ್ಯೇಕ ಪಾಸ್‌ಬುಕ್, ಖಾತೆ ಮತ್ತು ಅನುಮೋದನೆ ಪ್ರಕ್ರಿಯೆಯನ್ನು ಹೊಂದಿರುತ್ತದೆ.',
  },
  farmerProfBioDesc: {
    en: 'Your facial biometric template is enrolled and encrypted using OpenCV YuNet (Face Detection) and SFace INT8 (128-D Feature Extraction) for contactless collection.',
    mr: 'विना-स्पर्श दूध संकलनासाठी तुमचा चेहरा बायोमेट्रिक डेटा OpenCV YuNet व SFace INT8 द्वारे सुरक्षितपणे नोंदवलेला आहे.',
    kn: 'ಸಂಪರ್ಕರಹಿತ ಹಾಲು ಸಂಗ್ರಹಣೆಗಾಗಿ ನಿಮ್ಮ ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ಟೆಂಪ್ಲೇಟ್ ಅನ್ನು OpenCV YuNet ಮತ್ತು SFace INT8 ಬಳಸಿ ಎನ್‌ಕ್ರಿಪ್ಟ್ ಮಾಡಿ ನೋಂದಾಯಿಸಲಾಗಿದೆ.',
  },
  farmerProfDetailsSubmitted: { en: 'Details Submitted', mr: 'तपशील जमा', kn: 'ವಿವರ ಸಲ್ಲಿಸಲಾಗಿದೆ' },
  farmerProfActionRequired: { en: 'Action Required', mr: 'तपशील अपूर्ण', kn: 'ಮಾಹಿತಿ ಅಗತ್ಯ' },
  farmerProfBankSecurityNote: {
    en: 'Payout disbursements are deposited directly to this registered bank account via double-entry subledger reconciliation.',
    mr: 'सर्व बिल देयके या नोंदणीकृत बँक खात्यात स्वयंचलित हिशोब प्रणालीद्वारे थेट जमा केली जातात.',
    kn: 'ಎಲ್ಲಾ ಬಿಲ್ ಪಾವತಿಗಳನ್ನು ಈ ನೋಂದಾಯಿತ ಬ್ಯಾಂಕ್ ಖಾತೆಗೆ ನೇರವಾಗಿ ಜಮಾ ಮಾಡಲಾಗುತ್ತದೆ.',
  },
  farmerProfTicketsCountBadge: { en: '{count} Tickets', mr: '{count} तक्रारी', kn: '{count} ಟಿಕೆಟ್‌ಗಳು' },
  farmerProfSupportCardDesc: {
    en: 'Raise billing, collection, advance, or KYC helpdesk tickets directly with your affiliated dairy office.',
    mr: 'बिल, संकलन, उचल किंवा केवायसी विषयी तक्रारी थेट तुमच्या डेअरी कार्यालयाकडे नोंदवा.',
    kn: 'ಬಿಲ್, ಸಂಗ್ರಹಣೆ, ಮುಂಗಡ ಅಥವಾ KYC ಕುರಿತು ದೂರುಗಳನ್ನು ನೇರವಾಗಿ ನಿಮ್ಮ ಡೈರಿ ಕಚೇರಿಗೆ ಸಲ್ಲಿಸಿ.',
  },
  farmerProfOpenFullHelpBtn: {
    en: 'Open Full Help & Support Desk',
    mr: 'संपूर्ण मदत व तक्रार केंद्र उघडा',
    kn: 'ಸಂಪೂರ್ಣ ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ ಕೇಂದ್ರ ತೆರೆಯಿರಿ',
  },
  farmerProfAlertBadgeSingle: { en: '{count} Alert', mr: '{count} सूचना', kn: '{count} ಎಚ್ಚರಿಕೆ' },
  farmerProfDevicesFraction: { en: '{count}/2 Devices', mr: '{count}/2 उपकरणे', kn: '{count}/2 ಸಾಧನಗಳು' },
  farmerProfPlatformBuildLabel: { en: 'Platform Build', mr: 'अ‍ॅप आवृत्ती', kn: 'ಅಪ್ಲಿಕೇಶನ್ ಆವೃತ್ತಿ' },
  farmerProfBioArchLabel: { en: 'Biometric Architecture', mr: 'बायोमेट्रिक प्रणाली', kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ವಿನ್ಯಾಸ' },
  farmerProfSecurityDevicesNav: { en: 'Security & Devices', mr: 'सुरक्षा व उपकरणे', kn: 'ಭದ್ರತೆ ಮತ್ತು ಸಾಧನಗಳು' },
  farmerProfNotProvided: { en: 'Not Provided', mr: 'दिलेले नाही', kn: 'ನೀಡಿಲ್ಲ' },
  farmerProfNotRegistered: { en: 'Not Registered', mr: 'नोंदवलेले नाही', kn: 'ನೋಂದಾಯಿಸಲಾಗಿಲ್ಲ' },

  farmerFaceUpdateSubHeader: {
    en: 'Re-capture facial biometric template',
    mr: 'बायोमेट्रिक फोटो अद्ययावत करा',
    kn: 'ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ನವೀಕರಿಸಿ',
  },
  farmerFaceVersionTitle: { en: 'Active Biometric Profile', mr: 'सक्रिय बायोमेट्रिक प्रोफाइल', kn: 'ಸಕ್ರಿಯ ಬಯೋಮೆಟ್ರಿಕ್ ಪ್ರೊಫೈಲ್' },
  farmerFaceVersionDesc: {
    en: 'DDFarm maintains an encrypted biometric audit trail. Capturing an updated photo generates an active version template while previous templates are securely superseded.',
    mr: 'DDFarm सुरक्षित बायोमेट्रिक नोंद ठेवते. नवीन फोटो घेतल्याने जुन्या नोंदीऐवजी नवीन सुरक्षित आवृत्ती तयार होते.',
    kn: 'DDFarm ಸುರಕ್ಷಿತ ಬಯೋಮೆಟ್ರಿಕ್ ದಾಖಲೆಯನ್ನು ನಿರ್ವಹಿಸುತ್ತದೆ. ಹೊಸ ಫೋಟೋವನ್ನು ಸೆರೆಹಿಡಿಯುವುದರಿಂದ ಸುರಕ್ಷಿತವಾದ ಹೊಸ ಆವೃತ್ತಿ ಸಿದ್ಧವಾಗುತ್ತದೆ.',
  },
  farmerFaceCamSubUpdate: {
    en: 'Enable camera to record updated face biometric enrollment.',
    mr: 'नवीन बायोमेट्रिक चेहरा नोंदणीसाठी कॅमेरा चालू करा.',
    kn: 'ನವೀಕರಿಸಿದ ಮುಖ ನೋಂದಣಿಯನ್ನು ದಾಖಲಿಸಲು ಕ್ಯಾಮೆರಾ ಸಕ್ರಿಯಗೊಳಿಸಿ.',
  },
  farmerFaceEnableCamBtn: { en: 'Enable Camera', mr: 'कॅमेरा चालू करा', kn: 'ಕ್ಯಾಮೆರಾ ಆನ್ ಮಾಡಿ' },
  farmerFaceUpdateSuccessTitle: { en: 'Biometric Template Updated!', mr: 'चेहरा नोंदणी अद्ययावत झाली!', kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಟೆಂಪ್ಲೇಟ್ ನವೀಕರಿಸಲಾಗಿದೆ!' },
  farmerFaceUpdateSuccessDesc: {
    en: 'Your facial vector has been encrypted and connected with your dairy society records.',
    mr: 'तुमचा नवीन बायोमेट्रिक चेहरा सुरक्षितपणे डेअरी प्रणालीमध्ये जतन केला आहे.',
    kn: 'ನಿಮ್ಮ ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ಡೇಟಾವನ್ನು ಎನ್‌ಕ್ರಿಪ್ಟ್ ಮಾಡಿ ನಿಮ್ಮ ಡೈರಿ ದಾಖಲೆಗಳಿಗೆ ಜೋಡಿಸಲಾಗಿದೆ.',
  },
  farmerFaceReturnProfBtn: { en: 'Return to Profile', mr: 'प्रोफाइलवर परत जा', kn: 'ಪ್ರೊಫೈಲ್‌ಗೆ ಹಿಂತಿರುಗಿ' },
  farmerFaceResumeUpdateBtn: {
    en: 'Resume Update ({count}/{total} Saved)',
    mr: 'पुढे अद्ययावत करा ({count}/{total} जतन)',
    kn: 'ನವೀಕರಣ ಮುಂದುವರಿಸಿ ({count}/{total} ಉಳಿಸಲಾಗಿದೆ)',
  },
  farmerFaceWaitEngineUpdateBtn: {
    en: 'Capture & Update (Wait for Engine)',
    mr: 'फोटो काढा व अद्ययावत करा (प्रणाली सुरू होत आहे)',
    kn: 'ಸೆರೆಹಿಡಿದು ನವೀಕರಿಸಿ (ಎಂಜಿನ್‌ಗಾಗಿ ಕಾಯಿರಿ)',
  },
  farmerFaceCaptureUpdateBtn: {
    en: 'Capture & Update Template',
    mr: 'नवीन चेहरा नोंदवा व जतन करा',
    kn: 'ಸೆರೆಹಿಡಿದು ಟೆಂಪ್ಲೇಟ್ ನವೀಕರಿಸಿ',
  },
  farmerFaceUpdateAlertTitle: { en: 'Update Failed', mr: 'अद्ययावत अयशस्वी', kn: 'ನವೀಕರಣ ವಿಫಲವಾಗಿದೆ' },

  farmerDiagNavTitle: { en: 'Test My Face', mr: 'माझा चेहरा तपासा', kn: 'ನನ್ನ ಮುಖ ಪರೀಕ್ಷಿಸಿ' },
  farmerDiagNavSub: {
    en: 'Biometric sensor & model diagnostics',
    mr: 'बायोमेट्रिक सेन्सर व मॉडेल चाचणी',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಸೆನ್ಸರ್ ಮತ್ತು ಮಾದರಿ ಪರೀಕ್ಷೆ',
  },
  farmerDiagDisclaimerTitle: {
    en: 'Diagnostics & Verification Mode',
    mr: 'तपासणी आणि पडताळणी मोड',
    kn: 'ರೋಗನಿರ್ಣಯ ಮತ್ತು ಪರಿಶೀಲನೆ ಮೋಡ್',
  },
  farmerDiagDisclaimerText: {
    en: 'This test verifies live front-camera sensor telemetry, OpenCV YuNet face detection, and SFace INT8 embedding extraction against your enrolled profile template.',
    mr: 'ही चाचणी फ्रंट कॅमेरा सेन्सर, OpenCV YuNet चेहरा ओळख आणि तुमचा नोंदणीकृत चेहरा जुळतो का हे तपासते.',
    kn: 'ಈ ಪರೀಕ್ಷೆಯು ನಿಮ್ಮ ನೋಂದಾಯಿತ ಮುಖದ ವಿರುದ್ಧ ಲೈವ್ ಫ್ರಂಟ್-ಕ್ಯಾಮೆರಾ, OpenCV YuNet ಪತ್ತೆ ಮತ್ತು SFace INT8 ಹೊಂದಾಣಿಕೆಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ.',
  },
  farmerDiagCamReqDesc: {
    en: 'Allow camera access to test face sensor and real-time inference.',
    mr: 'चेहरा सेन्सर आणि थेट तपासणीसाठी कॅमेरा परवानगी द्या.',
    kn: 'ಮುಖ ಸಂವೇದಕ ಮತ್ತು ನೈಜ-ಸಮಯದ ಪರೀಕ್ಷೆಗಾಗಿ ಕ್ಯಾಮೆರಾ ಪ್ರವೇಶವನ್ನು ಅನುಮತಿಸಿ.',
  },
  farmerDiagTelemetryTitle: { en: 'Diagnostic Telemetry', mr: 'तपासणी अहवाल', kn: 'ರೋಗನಿರ್ಣಯ ಟೆಲಿಮೆಟ್ರಿ' },
  farmerDiagMatchedTitle: { en: '✅ FACE MATCHED', mr: '✅ चेहरा यशस्वीरित्या जुळला', kn: '✅ ಮುಖ ಹೊಂದಿಕೆಯಾಗಿದೆ' },
  farmerDiagNotMatchedTitle: { en: '❌ FACE NOT MATCHED', mr: '❌ चेहरा जुळला नाही', kn: '❌ ಮುಖ ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ' },
  farmerDiagNotEnrolledTitle: { en: '⚠️ ENROLLMENT NOT FOUND', mr: '⚠️ बायोमेट्रिक नोंदणी आढळली नाही', kn: '⚠️ ನೋಂದಣಿ ಕಂಡುಬಂದಿಲ್ಲ' },
  farmerDiagNoFaceTitle: { en: '👤 NO FACE DETECTED', mr: '👤 चेहरा आढळला नाही', kn: '👤 ಯಾವುದೇ ಮುಖ ಕಂಡುಬಂದಿಲ್ಲ' },
  farmerDiagMultiFaceTitle: { en: '👥 MULTIPLE FACES DETECTED', mr: '👥 एकाधिक चेहरे आढळले', kn: '👥 ಅನೇಕ ಮುಖಗಳು ಕಂಡುಬಂದಿವೆ' },
  farmerDiagModelFailTitle: { en: '⚠️ MODEL LOAD FAILED', mr: '⚠️ मॉडेल लोड अयशस्वी', kn: '⚠️ ಮಾದರಿ ಲೋಡ್ ವಿಫಲವಾಗಿದೆ' },
  farmerDiagNetErrTitle: { en: '📡 NETWORK ERROR', mr: '📡 नेटवर्क त्रुटी', kn: '📡 ನೆಟ್‌ವರ್ಕ್ ದೋಷ' },
  farmerDiagDetectedFallback: { en: 'FACE DETECTED', mr: 'चेहरा ओळखला', kn: 'ಮುಖ ಪತ್ತೆಯಾಗಿದೆ' },
  farmerDiagCamSensorLabel: { en: 'Camera Sensor', mr: 'कॅमेरा सेन्सर', kn: 'ಕ್ಯಾಮೆರಾ ಸೆನ್ಸರ್' },
  farmerDiagCamGrantedBadge: { en: 'Granted (30 FPS)', mr: 'सक्रिय (30 FPS)', kn: 'ಅನುಮತಿಸಲಾಗಿದೆ (30 FPS)' },
  farmerDiagCamDeniedBadge: { en: 'Denied', mr: 'नाकारले', kn: 'ನಿರಾಕರಿಸಲಾಗಿದೆ' },
  farmerDiagYunetLabel: { en: 'YuNet Face Detector', mr: 'YuNet चेहरा शोधक', kn: 'YuNet ಮುಖ ಪತ್ತೆಕಾರಕ' },
  farmerDiagSfaceLabel: { en: 'SFace INT8 Embedder', mr: 'SFace INT8 प्रणाली', kn: 'SFace INT8 ಎಂಬೆಡರ್' },
  farmerDiagLoadedMsBadge: { en: 'Loaded ({ms}ms)', mr: 'सक्रिय ({ms}ms)', kn: 'ಲೋಡ್ ಆಗಿದೆ ({ms}ms)' },
  farmerDiagFacesCountLabel: { en: 'Face Detection', mr: 'चेहरा संख्या तपासणी', kn: 'ಮುಖ ಪತ್ತೆ' },
  farmerDiagFacesCountVal: { en: '{count} Face Detected', mr: '{count} चेहरा आढळला', kn: '{count} ಮುಖ ಪತ್ತೆಯಾಗಿದೆ' },
  farmerDiagAlignLabel: { en: 'Landmark Alignment', mr: 'चेहरा संरेखन', kn: 'ಮುಖದ ಜೋಡಣೆ' },
  farmerDiagAlignOptimal: { en: 'Optimal', mr: 'योग्य', kn: 'ಉತ್ತಮ' },
  farmerDiagAlignTilted: { en: 'Tilted', mr: 'तिरपा', kn: 'ಓರೆಯಾಗಿದೆ' },
  farmerDiagVectorLabel: { en: '128-D Vector Integrity', mr: '128-D वेक्टर अचूकता', kn: '128-D ವೆಕ್ಟರ್ ನಿಖರತೆ' },
  farmerDiagVectorValid: { en: 'Unit L2 Valid', mr: 'वैध', kn: 'ಮಾನ್ಯವಾಗಿದೆ' },
  farmerDiagVectorInvalid: { en: 'Invalid', mr: 'अवैध', kn: 'ಅಮಾನ್ಯ' },
  farmerDiagMatchVerifyLabel: { en: 'Template Match Verification', mr: 'टेम्प्लेट जुळवणी तपासणी', kn: 'ಟೆಂಪ್ಲೇಟ್ ಹೊಂದಾಣಿಕೆ ಪರಿಶೀಲನೆ' },
  farmerDiagMatchVerified: { en: 'Verified ({name})', mr: 'पडताळलेले ({name})', kn: 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ ({name})' },
  farmerDiagMatchNotEnrolled: { en: 'Not Enrolled', mr: 'नोंदणी नाही', kn: 'ನೋಂದಾಯಿಸಿಲ್ಲ' },
  farmerDiagMatchMismatch: { en: 'Template Mismatch', mr: 'जुळले नाही', kn: 'ಹೊಂದಿಕೆಯಾಗಲಿಲ್ಲ' },
  farmerDiagMatchBackendErr: { en: 'Server Offline', mr: 'सर्व्हर ऑफलाइन', kn: 'ಸರ್ವರ್ ಆಫ್‌ಲೈನ್' },
  farmerDiagMatchSkipped: { en: 'Skipped', mr: 'वगळले', kn: 'ಬಿಟ್ಟುಬಿಡಲಾಗಿದೆ' },
  farmerDiagEvalBtn: { en: 'Evaluating Sensors...', mr: 'सेन्सर तपासत आहे...', kn: 'ಸೆನ್ಸರ್‌ಗಳನ್ನು ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...' },
  farmerDiagRunBtn: { en: 'Run Diagnostics Test', mr: 'तपासणी चाचणी सुरू करा', kn: 'ರೋಗನಿರ್ಣಯ ಪರೀಕ್ಷೆ ನಡೆಸಿ' },

  // Additional Support Portal Strings (Farmer + Staff)
  supportHeroCenterTitle: { en: 'Help & Support Center', mr: 'मदत व तक्रार केंद्र', kn: 'ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ ಕೇಂದ್ರ' },
  supportHeroCenterDesc: {
    en: 'Raise billing, collection quality, advance khata, or annual bonus queries with your dairy desk and track every update live.',
    mr: 'बिल, दूध गुणवत्ता, उचल खाते किंवा वार्षिक बोनसबद्दल शंका थेट डेअरी कार्यालयाकडे नोंदवा व थेट स्थिती पहा.',
    kn: 'ಬಿಲ್, ಹಾಲಿನ ಗುಣಮಟ್ಟ, ಮುಂಗಡ ಖಾತೆ ಅಥವಾ ವಾರ್ಷಿಕ ಬೋನಸ್ ಪ್ರಶ್ನೆಗಳನ್ನು ನಿಮ್ಮ ಡೈರಿ ಕಚೇರಿಗೆ ಸಲ್ಲಿಸಿ ಮತ್ತು ಸ್ಥಿತಿಯನ್ನು ಟ್ರ್ಯಾಕ್ ಮಾಡಿ.',
  },
  supportSubtitleDesk: { en: 'Farmer Help & Support', mr: 'शेतकरी मदत व सेवा कक्ष', kn: 'ರೈತ ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ' },
  supportActiveTicketsBadge: { en: '{count} Active', mr: '{count} सक्रिय', kn: '{count} ಸಕ್ರಿಯ' },
  supportMyTicketsHeading: { en: 'My Tickets ({count})', mr: 'माझ्या तक्रारी ({count})', kn: 'ನನ್ನ ಟಿಕೆಟ್‌ಗಳು ({count})' },
  supportNoTicketsFilter: {
    en: 'No support tickets found under this filter.',
    mr: 'या फिल्टरमध्ये कोणतीही तक्रार आढळली नाही.',
    kn: 'ಈ ಫಿಲ್ಟರ್ ಅಡಿಯಲ್ಲಿ ಯಾವುದೇ ಟಿಕೆಟ್ ಕಂಡುಬಂದಿಲ್ಲ.',
  },
  supportPriorityPrefix: { en: 'Priority:', mr: 'प्राधान्य:', kn: 'ಆದ್ಯತೆ:' },
  supportSlaPausedTag: { en: 'SLA PAUSED', mr: 'वेळ मर्यादा थांबवली', kn: 'SLA ವಿರಾಮಗೊಂಡಿದೆ' },
  supportCreateSubtitle: {
    en: 'Routed directly to your affiliated dairy helpdesk queue',
    mr: 'थेट तुमच्या डेअरी मदत कक्षाकडे पाठवले जाईल',
    kn: 'ನೇರವಾಗಿ ನಿಮ್ಮ ಡೈರಿ ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ',
  },
  supportSubjectPlaceholder: { en: 'Short issue summary', mr: 'समस्येचा थोडक्यात विषय', kn: 'ಸಮಸ್ಯೆಯ ಸಂಕ್ಷಿಪ್ತ ಸಾರಾಂಶ' },
  supportDescPlaceholder: {
    en: 'Describe milk receipt date, shift, or bill number',
    mr: 'पावतीची तारीख, पाळी किंवा बिल क्रमांक लिहा',
    kn: 'ಹಾಲು ರಸೀದಿ ದಿನಾಂಕ, ಶಿಫ್ಟ್ ಅಥವಾ ಬಿಲ್ ಸಂಖ್ಯೆಯನ್ನು ವಿವರಿಸಿ',
  },
  supportEvidenceNoteLabel: {
    en: 'Optional Receipt / Evidence Note',
    mr: 'ऐच्छिक पावती / संदर्भ नोंद',
    kn: 'ಐಚ್ಛಿಕ ರಸೀದಿ / ಪುರಾವೆ ಟಿಪ್ಪಣಿ',
  },
  supportEvidenceNotePlaceholder: {
    en: 'Paste slip number, reading details, or transaction ref',
    mr: 'पावती क्र., रीडिंग तपशील किंवा व्यवहार संदर्भ लिहा',
    kn: 'ಸ್ಲಿಪ್ ಸಂಖ್ಯೆ, ರೀಡಿಂಗ್ ವಿವರ ಅಥವಾ ವಹಿವಾಟು ಉಲ್ಲೇಖವನ್ನು ನಮೂದಿಸಿ',
  },
  supportKbModalSub: { en: 'Search dairy help guides', mr: 'मदत मार्गदर्शिका शोधा', kn: 'ಡೈರಿ ಸಹಾಯ ಮಾರ್ಗದರ್ಶಿಗಳನ್ನು ಹುಡುಕಿ' },
  supportKbSearchPlaceholder: { en: 'Search FAQ...', mr: 'प्रश्न शोधा...', kn: 'FAQ ಹುಡುಕಿ...' },
  supportAttachmentsTitle: { en: 'Attachments ({count})', mr: 'दस्तऐवज ({count})', kn: 'ಲಗತ್ತುಗಳು ({count})' },
  supportTabMessages: { en: 'Messages', mr: 'संदेश', kn: 'ಸಂದೇಶಗಳು' },
  supportTabHistory: { en: 'History', mr: 'इतिहास', kn: 'ಇತಿಹಾಸ' },
  supportPublicReplyLabel: { en: 'Public Reply', mr: 'सार्वजनिक उत्तर', kn: 'ಸಾರ್ವಜನಿಕ ಉತ್ತರ' },
  supportCloseConfirmBtn: { en: 'Confirm & Close', mr: 'निश्चित करून बंद करा', kn: 'ದೃಢೀಕರಿಸಿ ಮುಚ್ಚಿ' },
  supportReopenBtn: { en: 'Reopen Ticket', mr: 'पुन्हा उघडा', kn: 'ಮತ್ತೆ ತೆರೆಯಿರಿ' },
  supportReopenModalTitle: { en: 'Reopen Support Ticket', mr: 'तक्रार पुन्हा उघडा', kn: 'ಬೆಂಬಲ ಟಿಕೆಟ್ ಮತ್ತೆ ತೆರೆಯಿರಿ' },
  supportReopenModalSub: { en: 'Provide reason for reopening', mr: 'पुन्हा उघडण्याचे कारण लिहा', kn: 'ಮತ್ತೆ ತೆರೆಯಲು ಕಾರಣವನ್ನು ನಮೂದಿಸಿ' },
  supportReopenReasonLabel: { en: 'Reason (Required)', mr: 'कारण (आवश्यक)', kn: 'ಕಾರಣ (ಅಗತ್ಯವಿದೆ)' },
  supportReopenReasonPlaceholder: {
    en: 'Explain why issue still needs attention',
    mr: 'समस्या अद्याप का सुटली नाही ते स्पष्ट करा',
    kn: 'ಸಮಸ್ಯೆಗೆ ಇನ್ನೂ ಗಮನ ಬೇಕಾಗಿರುವುದೇಕೆ ಎಂದು ವಿವರಿಸಿ',
  },
  supportConfirmReopenBtn: { en: 'Confirm Reopen', mr: 'पुन्हा उघडणे निश्चित करा', kn: 'ಮತ್ತೆ ತೆರೆಯಲು ದೃಢೀಕರಿಸಿ' },
  supportReopeningBtn: { en: 'Reopening...', mr: 'पुन्हा उघडत आहे...', kn: 'ಮತ್ತೆ ತೆರೆಯಲಾಗುತ್ತಿದೆ...' },
  supportSendingBtn: { en: 'Sending...', mr: 'पाठवत आहे...', kn: 'ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ...' },
  supportStatusInProgress: { en: 'In Progress', mr: 'काम सुरू', kn: 'ಪ್ರಗತಿಯಲ್ಲಿದೆ' },
  supportStaffOpenPill: { en: '{count} Open', mr: '{count} सुरू', kn: '{count} ತೆರೆದಿವೆ' },
  supportStaffSlaLine: {
    en: 'Open: {open} • Waiting Customer: {waiting} • Escalated: {escalated} • SLA Breached: {breached}',
    mr: 'सुरू: {open} • ग्राहक प्रतीक्षा: {waiting} • वरिष्ठांकडे: {escalated} • वेळ मर्यादा ओलांडली: {breached}',
    kn: 'ತೆರೆದಿರುವುದು: {open} • ಗ್ರಾಹಕ ನಿರೀಕ್ಷೆ: {waiting} • ಮೇಲ್ದರ್ಜೆಗೆ: {escalated} • SLA ಮೀರಿದೆ: {breached}',
  },
  supportStaffRequesterFallback: { en: 'Requester', mr: 'तक्रारदार', kn: 'ವಿನಂತಿದಾರ' },
  supportStaffAssigneeLabel: { en: 'Assignee:', mr: 'जबाबदार:', kn: 'ನಿಯೋಜಿತರು:' },
  supportStaffUnassigned: { en: 'Unassigned', mr: 'नेमलेले नाही', kn: 'ನಿಯೋಜಿಸಲಾಗಿಲ್ಲ' },
  supportStaffSlaFlagLine: { en: 'SLA Breached: {val}', mr: 'SLA भंग: {val}', kn: 'SLA ಮೀರಿದೆ: {val}' },
  supportStaffEscNoteLabel: {
    en: 'Escalation / Resolution Note',
    mr: 'निराकरण / वरिष्ठ संदर्भ नोंद',
    kn: 'ಮೇಲ್ದರ್ಜೆ / ಪರಿಹಾರ ಟಿಪ್ಪಣಿ',
  },
  supportStaffEscNotePlaceholder: {
    en: 'Optional note when escalating or resolving...',
    mr: 'निराकरण किंवा वरिष्ठांकडे पाठवण्यासाठी ऐच्छिक नोंद...',
    kn: 'ಮೇಲ್ದರ್ಜೆಗೆ ಏರಿಸುವಾಗ ಅಥವಾ ಪರಿಹರಿಸುವಾಗ ಐಚ್ಛಿಕ ಟಿಪ್ಪಣಿ...',
  },
  supportStaffModeInternal: {
    en: 'Mode: Internal Staff Note (Hidden from Farmer)',
    mr: 'स्थिती: अंतर्गत स्टाफ नोंद (शेतकऱ्यास दिसणार नाही)',
    kn: 'ವಿಧಾನ: ಆಂತರಿಕ ಸಿಬ್ಬಂದಿ ಟಿಪ್ಪಣಿ (ರೈತರಿಗೆ ಕಾಣಿಸುವುದಿಲ್ಲ)',
  },
  supportStaffModePublic: {
    en: 'Mode: Public Reply (Tap to switch to Internal)',
    mr: 'स्थिती: सार्वजनिक उत्तर (अंतर्गत नोंदीसाठी दाबा)',
    kn: 'ವಿಧಾನ: ಸಾರ್ವಜನಿಕ ಉತ್ತರ (ಆಂತರಿಕಕ್ಕೆ ಬದಲಾಯಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ)',
  },
  supportStaffSaveInternalBtn: { en: 'Save Internal Note', mr: 'अंतर्गत नोंद जतन करा', kn: 'ಆಂತರಿಕ ಟಿಪ್ಪಣಿ ಉಳಿಸಿ' },
  supportStaffSendPublicBtn: { en: 'Send Public Reply', mr: 'सार्वजनिक उत्तर पाठवा', kn: 'ಸಾರ್ವಜನಿಕ ಉತ್ತರ ಕಳುಹಿಸಿ' },
  supportStaffQueueSubFallback: { en: 'Center Support Queue', mr: 'केंद्र मदत कक्ष रांग', kn: 'ಕೇಂದ್ರ ಬೆಂಬಲ ಸರದಿ' },
  supportFilterMine: { en: 'Mine', mr: 'माझ्याकडे', kn: 'ನನ್ನದು' },
  supportFilterUnassigned: { en: 'Unassigned', mr: 'न नेमलेले', kn: 'ನಿಯೋಜಿಸದ' },
  supportFilterEscalated: { en: 'Escalated', mr: 'वरिष्ठांकडे', kn: 'ಮೇಲ್ದರ್ಜೆಗೆ' },

  // Milk Diary Print & PDF Export
  milkExportHeaderLine: {
    en: '{dairyName} - Milk Collection Dairy Book',
    mr: '{dairyName} - दूध संकलन पासबुक',
    kn: '{dairyName} - ಹಾಲು ಸಂಗ್ರಹಣೆ ಡೈರಿ ಪುಸ್ತಕ',
  },
  milkExportMetaLine: {
    en: 'Producer: {producer} | Period: {period} | Shift: {shift} | Type: {animal}',
    mr: 'उत्पादक: {producer} | कालावधी: {period} | पाळी: {shift} | प्रकार: {animal}',
    kn: 'ಉತ್ಪಾದಕ: {producer} | ಅವಧಿ: {period} | ಶಿಫ್ಟ್: {shift} | ಪ್ರಕಾರ: {animal}',
  },
  milkExportColDate: { en: 'Date', mr: 'तारीख', kn: 'ದಿನಾಂಕ' },
  milkExportColShift: { en: 'Shift', mr: 'पाळी', kn: 'ಶಿಫ್ಟ್' },
  milkExportColMilk: { en: 'Milk', mr: 'दूध', kn: 'ಹಾಲು' },
  milkExportColQty: { en: 'Qty (L)', mr: 'प्रमाण (लि)', kn: 'ಪ್ರಮಾಣ (ಲೀ)' },
  milkExportColRate: { en: 'Rate', mr: 'दर', kn: 'ದರ' },
  milkExportColAmount: { en: 'Amount', mr: 'रक्कम', kn: 'ಮೊತ್ತ' },
  milkExportGrandTotal: {
    en: 'Grand Total ({count} Pours)',
    mr: 'एकूण बेरीज ({count} नोंदी)',
    kn: 'ಒಟ್ಟು ಮೊತ್ತ ({count} ಪೂರೈಕೆಗಳು)',
  },
  milkExportPrintPreviewMsg: {
    en: 'Print preview opened for your filtered milk collection dairy book.',
    mr: 'तुमच्या दूध संकलन पासबुकचे प्रिंट पूर्वावलोकन उघडले आहे.',
    kn: 'ನಿಮ್ಮ ಹಾಲು ಸಂಗ್ರಹಣೆ ಡೈರಿ ಪುಸ್ತಕದ ಪ್ರಿಂಟ್ ಪೂರ್ವವೀಕ್ಷಣೆ ತೆರೆಯಲಾಗಿದೆ.',
  },
  milkExportPrintDialogMsg: {
    en: 'Print dialog opened for your filtered milk collection dairy book.',
    mr: 'तुमच्या दूध संकलन पासबुकसाठी प्रिंट विंडो उघडली आहे.',
    kn: 'ನಿಮ್ಮ ಹಾಲು ಸಂಗ್ರಹಣೆ ಡೈರಿ ಪುಸ್ತಕಕ್ಕಾಗಿ ಪ್ರಿಂಟ್ ಸಂವಾದ ತೆರೆಯಲಾಗಿದೆ.',
  },
  milkExportDownloadedMsg: {
    en: 'Downloaded {filename}',
    mr: 'डाउनलोड पूर्ण: {filename}',
    kn: 'ಡೌನ್‌ಲೋಡ್ ಆಗಿದೆ: {filename}',
  },
  milkExportSavedFolderMsg: {
    en: 'Saved {filename} to your selected folder.',
    mr: '{filename} निवडलेल्या फोल्डरमध्ये जतन केले.',
    kn: '{filename} ಆಯ್ಕೆಮಾಡಿದ ಫೋಲ್ಡರ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ.',
  },
  milkExportViewerPrintMsg: {
    en: 'Opened PDF viewer. Tap Print or Share in the viewer.',
    mr: 'PDF व्ह्यूअर उघडला आहे. प्रिंट किंवा शेअर करा.',
    kn: 'PDF ವೀಕ್ಷಕ ತೆರೆಯಲಾಗಿದೆ. ಪ್ರಿಂಟ್ ಅಥವಾ ಹಂಚಿಕೆ ಟ್ಯಾಪ್ ಮಾಡಿ.',
  },
  milkExportViewerSaveMsg: {
    en: 'Opened PDF diary book. You can save, print, or share it.',
    mr: 'PDF पासबुक उघडले आहे. तुम्ही ते जतन, प्रिंट किंवा शेअर करू शकता.',
    kn: 'PDF ಡೈರಿ ಪುಸ್ತಕ ತೆರೆಯಲಾಗಿದೆ. ನೀವು ಅದನ್ನು ಉಳಿಸಬಹುದು, ಪ್ರಿಂಟ್ ಮಾಡಬಹುದು ಅಥವಾ ಹಂಚಿಕೊಳ್ಳಬಹುದು.',
  },
  milkExportSessionExpiredErr: {
    en: 'Authentication session expired. Please sign in again to export PDF.',
    mr: 'लॉगिन सत्र संपले आहे. PDF डाउनलोड करण्यासाठी कृपया पुन्हा लॉगिन करा.',
    kn: 'ಪ್ರಮಾಣೀಕರಣ ಅವಧಿ ಮುಗಿದಿದೆ. PDF ರಫ್ತು ಮಾಡಲು ದಯವಿಟ್ಟು ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  },
  loading: {
    en: 'Loading...',
    mr: 'लोड होत आहे...',
    kn: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ...',
  },

  // Phase 6 Shared Business Operations, Feedback & Offline Guards
  modShellPhase6ActiveBadge: {
    en: 'Online Operations',
    mr: 'ऑनलाइन कामकाज',
    kn: 'ಆನ್‌ಲೈನ್ ಕಾರ್ಯಾಚರಣೆ',
  },
  modShellOnlineMemoryNote: {
    en: 'Online-first memory-only session. Sensitive dairy records are never written to offline local storage.',
    mr: 'ऑनलाइन-प्रथम मेमरी सत्र. संवेदनशील डेअरी नोंदी ऑफलाइन संचयनात साठवल्या जात नाहीत.',
    kn: 'ಆನ್‌ಲೈನ್-ಮೊದಲ ಮೆಮೊರಿ ಅವಧಿ. ಸೂಕ್ಷ್ಮ ಡೈರಿ ದಾಖಲೆಗಳನ್ನು ಆಫ್‌ಲೈನ್ ಸಂಗ್ರಹದಲ್ಲಿ ಉಳಿಸಲಾಗುವುದಿಲ್ಲ.',
  },
  offlineSensitiveBannerTitle: {
    en: 'Offline — Live Server Required',
    mr: 'ऑफलाइन — सर्व्हर संपर्क आवश्यक',
    kn: 'ಆಫ್‌ಲೈನ್ — ಲೈವ್ ಸರ್ವರ್ ಅಗತ್ಯವಿದೆ',
  },
  offlineSensitiveBannerDesc: {
    en: 'Dairy records and business submissions require an active internet connection. Pending sensitive records are never queued in unapproved local storage.',
    mr: 'दुग्ध नोंदी व आर्थिक व्यवहारांसाठी इंटरनेट व सर्व्हर संपर्क आवश्यक आहे. ऑफलाइन असुरक्षित साठवणूक बंद आहे.',
    kn: 'ಹಾಲು ದಾಖಲೆಗಳು ಮತ್ತು ಆರ್ಥಿಕ ವಹಿವಾಟುಗಳಿಗೆ ಸಕ್ರಿಯ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ. ಅನುಮೋದಿತವಲ್ಲದ ಆಫ್‌ಲೈನ್ ಸಂಗ್ರಹಣೆ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ.',
  },
  opsSuccessTitle: { en: 'Action Completed', mr: 'कारवाई पूर्ण झाली', kn: 'ಕ್ರಿಯೆ ಪೂರ್ಣಗೊಂಡಿದೆ' },
  opsCancelBtn: { en: 'Cancel', mr: 'रद्द करा', kn: 'ರದ್ದುಮಾಡಿ' },
  opsConfirmBtn: { en: 'Confirm', mr: 'निश्चित करा', kn: 'ದೃಢೀಕರಿಸಿ' },
  opsSubmitBtn: { en: 'Submit', mr: 'सबमिट करा', kn: 'ಸಲ್ಲಿಸಿ' },
  opsCloseBtn: { en: 'Close', mr: 'बंद करा', kn: 'ಮುಚ್ಚಿ' },
  opsProcessingLabel: { en: 'Processing...', mr: 'प्रक्रिया सुरू आहे...', kn: 'ಪ್ರಕ್ರಿಯೆ ನಡೆಯುತ್ತಿದೆ...' },
  opsSelectFarmerLabel: { en: 'Selected Farmer', mr: 'निवडलेला शेतकरी', kn: 'ಆಯ್ಕೆಮಾಡಿದ ರೈತ' },
  opsSelectItemLabel: {
    en: 'Tap a record below to select',
    mr: 'निवडण्यासाठी खालील नोंदीवर टॅप करा',
    kn: 'ಆಯ್ಕೆ ಮಾಡಲು ಕೆಳಗಿನ ದಾಖಲೆಯನ್ನು ಟ್ಯಾಪ್ ಮಾಡಿ',
  },
  opsCenterRequiredErr: {
    en: 'Verified center context is required for this operation.',
    mr: 'या कारवाईसाठी अधिकृत केंद्र संदर्भ आवश्यक आहे.',
    kn: 'ಈ ಕ್ರಿಯೆಗೆ ಪರಿಶೀಲಿಸಿದ ಕೇಂದ್ರದ ಸಂದರ್ಭ ಅಗತ್ಯವಿದೆ.',
  },
  opsAmountLabel: { en: 'Amount (₹)', mr: 'रक्कम (₹)', kn: 'ಮೊತ್ತ (₹)' },
  opsReasonLabel: { en: 'Reason / Note', mr: 'कारण / नोंद', kn: 'ಕಾರಣ / ಟಿಪ್ಪಣಿ' },
  opsReferenceLabel: {
    en: 'Transaction / UTR Reference',
    mr: 'व्यवहार / UTR संदर्भ',
    kn: 'ವಹಿವಾಟು / UTR ಉಲ್ಲೇಖ',
  },

  // Gate 6.1 Farmer Lifecycle
  opsFarmerSelectedTitle: {
    en: 'Farmer Profile & Lifecycle',
    mr: 'शेतकरी तपशील व व्यवस्थापन',
    kn: 'ರೈತರ ವಿವರ ಮತ್ತು ನಿರ್ವಹಣೆ',
  },
  opsFarmerCodeOptLabel: {
    en: 'Farmer Code (Optional)',
    mr: 'शेतकरी कोड (ऐच्छिक)',
    kn: 'ರೈತ ಕೋಡ್ (ಐಚ್ಛಿಕ)',
  },
  opsFarmerVillageLabel: { en: 'Village / Area', mr: 'गाव / विभाग', kn: 'ಗ್ರಾಮ / ಪ್ರದೇಶ' },
  opsFarmerNameLabel: { en: 'Farmer Name', mr: 'शेतकरी नाव', kn: 'ರೈತರ ಹೆಸರು' },
  opsFarmerCategoriesLabel: {
    en: 'Supply Categories',
    mr: 'दूध प्रकार',
    kn: 'ಹಾಲಿನ ವರ್ಗಗಳು',
  },
  opsFarmerApproveBtn: {
    en: 'Approve Registration',
    mr: 'नोंदणी मंजूर करा',
    kn: 'ನೋಂದಣಿ ಅನುಮೋದಿಸಿ',
  },
  opsFarmerRejectBtn: { en: 'Reject', mr: 'नाकारा', kn: 'ತಿರಸ್ಕರಿಸಿ' },
  opsFarmerSuspendBtn: { en: 'Suspend', mr: 'निलंबित करा', kn: 'ಅಮಾನತುಗೊಳಿಸಿ' },
  opsFarmerReactivateBtn: {
    en: 'Reactivate',
    mr: 'पुन्हा सक्रिय करा',
    kn: 'ಮತ್ತೆ ಸಕ್ರಿಯಗೊಳಿಸಿ',
  },
  opsFarmerSaveEditBtn: {
    en: 'Update Profile',
    mr: 'माहिती अद्यतनित करा',
    kn: 'ಪ್ರೊಫೈಲ್ ನವೀಕರಿಸಿ',
  },
  opsFarmerBiometricTag: {
    en: 'Biometric: {status}',
    mr: 'चेहरा ओळख: {status}',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್: {status}',
  },
  opsFarmerCenterLabel: {
    en: 'Assigned Center: {center}',
    mr: 'नेमलेले केंद्र: {center}',
    kn: 'ನಿಯೋಜಿತ ಕೇಂದ್ರ: {center}',
  },

  // Gate 6.2 Daily Milk Collection
  opsMilkShiftControlsTitle: {
    en: 'Shift Session Controls',
    mr: 'पाळी सत्र नियंत्रण',
    kn: 'ಪಾಳಿ ಅವಧಿ ನಿಯಂತ್ರಣ',
  },
  opsMilkOpenShiftBtn: {
    en: 'Open Shift Session',
    mr: 'पाळी सत्र सुरू करा',
    kn: 'ಪಾಳಿ ಅವಧಿ ತೆರೆಯಿರಿ',
  },
  opsMilkCloseShiftBtn: {
    en: 'Close Active Shift',
    mr: 'सक्रिय पाळी बंद करा',
    kn: 'ಸಕ್ರಿಯ ಪಾಳಿ ಮುಚ್ಚಿ',
  },
  opsMilkReopenShiftBtn: {
    en: 'Reopen Closed Shift',
    mr: 'बंद पाळी पुन्हा उघडा',
    kn: 'ಮುಚ್ಚಿದ ಪಾಳಿ ಮತ್ತೆ ತೆರೆಯಿರಿ',
  },
  opsMilkCloseShiftConfirm: {
    en: 'Confirm closing shift {code}? Totals will be finalized on the server.',
    mr: 'पाळी {code} बंद करायची का? एकूण नोंदी सर्व्हरवर अंतिम होतील.',
    kn: 'ಪಾಳಿ {code} ಮುಚ್ಚಲು ದೃಢೀಕರಿಸುವಿರಾ? ಒಟ್ಟು ಲೆಕ್ಕ ಸರ್ವರ್‌ನಲ್ಲಿ ಅಂತಿಮಗೊಳ್ಳುತ್ತದೆ.',
  },
  opsMilkIntakeFormTitle: {
    en: 'Record Daily Milk Intake',
    mr: 'दैनिक दूध संकलन नोंदवा',
    kn: 'ದೈನಂದಿನ ಹಾಲು ಸಂಗ್ರಹಣೆ ದಾಖಲಿಸಿ',
  },
  opsMilkConfigLine: {
    en: 'Pricing Axes: {mode}',
    mr: 'दर प्रणाली: {mode}',
    kn: 'ದರ ವಿಧಾನ: {mode}',
  },
  opsMilkSearchFarmerHint: {
    en: 'Search farmer by name/code or tap RFID lookup',
    mr: 'नाव/कोडने शेतकरी शोधा किंवा RFID तपासा',
    kn: 'ಹೆಸರು/ಕೋಡ್ ಮೂಲಕ ರೈತರನ್ನು ಹುಡುಕಿ ಅಥವಾ RFID ಪರಿಶೀಲಿಸಿ',
  },
  opsMilkRfidUidLabel: { en: 'RFID Card UID', mr: 'RFID कार्ड क्रमांक', kn: 'RFID ಕಾರ್ಡ್ ಸಂಖ್ಯೆ' },
  opsMilkLookupRfidBtn: { en: 'Lookup RFID', mr: 'RFID शोधा', kn: 'RFID ಹುಡುಕಿ' },
  opsMilkCategoryLabel: { en: 'Milk Category', mr: 'दुधाचा प्रकार', kn: 'ಹಾಲಿನ ಪ್ರಕಾರ' },
  opsMilkCategoryCow: { en: 'Cow', mr: 'गाय', kn: 'ಹಸು' },
  opsMilkCategoryBuffalo: { en: 'Buffalo', mr: 'म्हैस', kn: 'ಎಮ್ಮೆ' },
  opsMilkCategoryMixed: { en: 'Mixed', mr: 'मिश्र', kn: 'ಮಿಶ್ರ' },
  opsMilkQuantityLitersLabel: { en: 'Quantity (L)', mr: 'प्रमाण (लि)', kn: 'ಪ್ರಮಾಣ (ಲೀ)' },
  opsMilkFatLabel: { en: 'FAT %', mr: 'फॅट %', kn: 'ಫ್ಯಾಟ್ %' },
  opsMilkSnfLabel: { en: 'SNF %', mr: 'एसएनएफ %', kn: 'ಎಸ್ಎನ್ಎಫ್ %' },
  opsMilkDegreeLabel: { en: 'Degree', mr: 'डिग्री', kn: 'ಡಿಗ್ರಿ' },
  opsMilkPreviewRateBtn: {
    en: 'Calculate Server Rate',
    mr: 'सर्व्हर दर तपासा',
    kn: 'ಸರ್ವರ್ ದರ ಲೆಕ್ಕಹಾಕಿ',
  },
  opsMilkSubmitIntakeBtn: {
    en: 'Submit Milk Intake',
    mr: 'दूध संकलन नोंदवा',
    kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ಸಲ್ಲಿಸಿ',
  },
  opsMilkPreviewBox: {
    en: 'Server Rate: {rate} · Total: {total}',
    mr: 'सर्व्हर दर: {rate} · एकूण: {total}',
    kn: 'ಸರ್ವರ್ ದರ: {rate} · ಒಟ್ಟು: {total}',
  },
  opsMilkReceiptSuccess: {
    en: 'Saved Receipt {receipt} · Total {total}',
    mr: 'पावती {receipt} जतन · एकूण {total}',
    kn: 'ರಸೀದಿ {receipt} ಉಳಿಸಲಾಗಿದೆ · ಒಟ್ಟು {total}',
  },
  opsMilkAdjustTitle: {
    en: 'Adjust Collection Weight',
    mr: 'संकलन वजन दुरुस्त करा',
    kn: 'ಸಂಗ್ರಹಣೆ ತೂಕ ಸರಿಪಡಿಸಿ',
  },
  opsMilkAdjustBtn: { en: 'Adjust Weight', mr: 'वजन बदला', kn: 'ತೂಕ ಬದಲಿಸಿ' },
  opsMilkNewWeightLabel: {
    en: 'New Quantity (L)',
    mr: 'नवीन प्रमाण (लि)',
    kn: 'ಹೊಸ ಪ್ರಮಾಣ (ಲೀ)',
  },

  // Gate 6.3 Billing, Payments & Ledger
  opsBillGenerateTitle: {
    en: 'Generate Customer Bill',
    mr: 'शेतकरी बिल तयार करा',
    kn: 'ರೈತರ ಬಿಲ್ ರಚಿಸಿ',
  },
  opsBillStartDateLabel: { en: 'Period Start', mr: 'सुरुवातीची तारीख', kn: 'ಪ್ರಾರಂಭ ದಿನಾಂಕ' },
  opsBillEndDateLabel: { en: 'Period End', mr: 'अखेरची तारीख', kn: 'ಅಂತಿಮ ದಿನಾಂಕ' },
  opsBillCycleNameLabel: { en: 'Cycle Label', mr: 'बिल हंगाम नाव', kn: 'ಬಿಲ್ ಅವಧಿ ಹೆಸರು' },
  opsBillRecoverAdvToggle: {
    en: 'Deduct active advance if available',
    mr: 'उपलब्ध उचल कपात लागू करा',
    kn: 'ಲಭ್ಯವಿದ್ದರೆ ಸಕ್ರಿಯ ಮುಂಗಡ ಕಡಿತಗೊಳಿಸಿ',
  },
  opsBillGenerateBtn: { en: 'Generate Bill', mr: 'बिल तयार करा', kn: 'ಬಿಲ್ ರಚಿಸಿ' },
  opsBillCancelBtn: {
    en: 'Cancel Selected Bill',
    mr: 'निवडलेले बिल रद्द करा',
    kn: 'ಆಯ್ಕೆಮಾಡಿದ ಬಿಲ್ ರದ್ದುಮಾಡಿ',
  },
  opsPayPayoutTitle: {
    en: 'Record Farmer Payout',
    mr: 'शेतकरी देयक नोंदवा',
    kn: 'ರೈತರ ಪಾವತಿ ದಾಖಲಿಸಿ',
  },
  opsPayMethodLabel: { en: 'Payment Method', mr: 'देयक माध्यम', kn: 'ಪಾವತಿ ವಿಧಾನ' },
  opsPayMethodBank: { en: 'Bank Transfer', mr: 'बँक हस्तांतरण', kn: 'ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ' },
  opsPayMethodCash: { en: 'Cash', mr: 'रोख', kn: 'ನಗದು' },
  opsPayMethodUpi: { en: 'UPI', mr: 'UPI द्वारे', kn: 'UPI ಮೂಲಕ' },
  opsPaySubmitBtn: { en: 'Submit Payout', mr: 'देयक सबमिट करा', kn: 'ಪಾವತಿ ಸಲ್ಲಿಸಿ' },
  opsPayMarkBatchSubmitted: {
    en: 'Mark Batch Submitted',
    mr: 'गट सादर नोंदवा',
    kn: 'ಬ್ಯಾಚ್ ಸಲ್ಲಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಿ',
  },
  opsPayPayableBal: {
    en: 'Payable: {amount}',
    mr: 'देय शिल्लक: {amount}',
    kn: 'ಪಾವತಿಸಬೇಕಾದ್ದು: {amount}',
  },
  opsLedCashEntryTitle: {
    en: 'Record Cash / Bank Entry',
    mr: 'रोख / बँक नोंद करा',
    kn: 'ನಗದು / ಬ್ಯಾಂಕ್ ನಮೂದು ದಾಖಲಿಸಿ',
  },
  opsLedDirectionIn: { en: 'Inflow', mr: 'जमा', kn: 'ಒಳಹರಿವು' },
  opsLedDirectionOut: { en: 'Outflow', mr: 'खर्च', kn: 'ಹೊರಹರಿವು' },
  opsLedLookupCustomerTitle: {
    en: 'Farmer Khata Inspection',
    mr: 'शेतकरी खतावणी तपासणी',
    kn: 'ರೈತರ ಖಾತೆ ಪರಿಶೀಲನೆ',
  },
  opsLedAdjustTitle: {
    en: 'Manual Ledger Adjustment',
    mr: 'हस्ते खाते समायोजन',
    kn: 'ಹಸ್ತಚಾಲಿತ ಖಾತೆ ಹೊಂದಾಣಿಕೆ',
  },
  opsLedAdjustCredit: { en: 'Credit (+)', mr: 'जमा (+)', kn: 'ಜಮಾ (+)' },
  opsLedAdjustDebit: { en: 'Debit (-)', mr: 'नावे (-)', kn: 'ಖರ್ಚು (-)' },
  opsLedPostAdjustBtn: {
    en: 'Post Adjustment',
    mr: 'समायोजन नोंदवा',
    kn: 'ಹೊಂದಾಣಿಕೆ ದಾಖಲಿಸಿ',
  },

  // Gate 6.4 Advances & Bonus
  opsAdvRequestTitle: {
    en: 'Request Farmer Advance',
    mr: 'नवीन उचल विनंती',
    kn: 'ರೈತ ಮುಂಗಡ ವಿನಂತಿಸಿ',
  },
  opsAdvRequestBtn: {
    en: 'Create Advance Request',
    mr: 'उचल मागणी नोंदवा',
    kn: 'ಮುಂಗಡ ವಿನಂತಿ ರಚಿಸಿ',
  },
  opsAdvApproveBtn: { en: 'Approve', mr: 'मंजूर करा', kn: 'ಅನುಮೋದಿಸಿ' },
  opsAdvRejectBtn: { en: 'Reject', mr: 'नाकारा', kn: 'ತಿರಸ್ಕರಿಸಿ' },
  opsAdvDisburseBtn: { en: 'Disburse', mr: 'वितरित करा', kn: 'ವಿತರಿಸಿ' },
  opsAdvRecoverBtn: { en: 'Record Recovery', mr: 'वसुली नोंदवा', kn: 'ವಸೂಲಿ ದಾಖಲಿಸಿ' },
  opsBonSchemesTitle: {
    en: 'Bonus Schemes & Actions',
    mr: 'बोनस योजना व कार्यवाही',
    kn: 'ಬೋನಸ್ ಯೋಜನೆಗಳು ಮತ್ತು ಕ್ರಿಯೆಗಳು',
  },
  opsBonNewPeriodTitle: {
    en: 'Create Financial Bonus Period',
    mr: 'नवीन बोनस कालावधी तयार करा',
    kn: 'ಹೊಸ ಬೋನಸ್ ಅವಧಿ ರಚಿಸಿ',
  },
  opsBonPeriodNameLabel: { en: 'Period Name', mr: 'कालावधीचे नाव', kn: 'ಅವಧಿಯ ಹೆಸರು' },
  opsBonFyLabel: { en: 'Financial Year', mr: 'आर्थिक वर्ष', kn: 'ಆರ್ಥಿಕ ವರ್ಷ' },
  opsBonCreatePeriodBtn: {
    en: 'Create Period',
    mr: 'कालावधी तयार करा',
    kn: 'ಅವಧಿ ರಚಿಸಿ',
  },
  opsBonCalcBtn: { en: 'Calculate', mr: 'गणना करा', kn: 'ಲೆಕ್ಕಹಾಕಿ' },
  opsBonSubmitBtn: {
    en: 'Submit Scheme',
    mr: 'मंजुरीसाठी पाठवा',
    kn: 'ಅನುಮೋದನೆಗೆ ಕಳುಹಿಸಿ',
  },
  opsBonApproveBtn: { en: 'Approve Scheme', mr: 'योजना मंजूर करा', kn: 'ಯೋಜನೆ ಅನುಮೋದಿಸಿ' },
  opsBonPostBtn: {
    en: 'Post Bonus to Ledgers',
    mr: 'बोनस खात्यात जमा करा',
    kn: 'ಬೋನಸ್ ಖಾತೆಗೆ ಜಮಾ ಮಾಡಿ',
  },

  // Gate 6.5 Feed Inventory, Retail & Bulk Dispatch
  opsFeedStockInTitle: {
    en: 'Add Feed Stock Inflow',
    mr: 'पशुखाद्य साठा वाढवा',
    kn: 'ಮೇವು ದಾಸ್ತಾನು ಸೇರಿಸಿ',
  },
  opsFeedQtyLabel: { en: 'Quantity', mr: 'प्रमाण', kn: 'ಪ್ರಮಾಣ' },
  opsFeedCostLabel: { en: 'Unit Cost (₹)', mr: 'खरेदी दर (₹)', kn: 'ಖರೀದಿ ದರ (₹)' },
  opsFeedAddStockBtn: { en: 'Add Stock', mr: 'साठा जमा करा', kn: 'ದಾಸ್ತಾನು ಸೇರಿಸಿ' },
  opsFeedSaleTitle: {
    en: 'Record Farmer Feed Sale',
    mr: 'शेतकरी पशुखाद्य विक्री',
    kn: 'ರೈತ ಮೇವು ಮಾರಾಟ ದಾಖಲಿಸಿ',
  },
  opsFeedSaleBtn: { en: 'Record Feed Sale', mr: 'विक्री नोंदवा', kn: 'ಮಾರಾಟ ದಾಖಲಿಸಿ' },
  opsFeedNewProdTitle: {
    en: 'Create Feed Product',
    mr: 'नवीन पशुखाद्य उत्पादन',
    kn: 'ಹೊಸ ಮೇವು ಉತ್ಪನ್ನ ರಚಿಸಿ',
  },
  opsFeedProdNameLabel: { en: 'Product Name', mr: 'उत्पादनाचे नाव', kn: 'ಉತ್ಪನ್ನದ ಹೆಸರು' },
  opsFeedUnitLabel: { en: 'Base Unit', mr: 'मूळ एकक', kn: 'ಮೂಲ ಘಟಕ' },
  opsFeedSellPriceLabel: { en: 'Selling Price (₹)', mr: 'विक्री दर (₹)', kn: 'ಮಾರಾಟ ದರ (₹)' },
  opsFeedCreateProdBtn: { en: 'Save Product', mr: 'उत्पादन जतन करा', kn: 'ಉತ್ಪನ್ನ ಉಳಿಸಿ' },
  opsFeedMovementsTitle: {
    en: 'Recent Stock Movements',
    mr: 'अलीकडील साठा हालचाली',
    kn: 'ಇತ್ತೀಚಿನ ದಾಸ್ತಾನು ಚಲನೆಗಳು',
  },
  opsRetNewSaleTitle: {
    en: 'Record Retail Milk Sale',
    mr: 'किरकोळ दूध विक्री नोंदवा',
    kn: 'ಚಿಲ್ಲರೆ ಹಾಲು ಮಾರಾಟ ದಾಖಲಿಸಿ',
  },
  opsRetBuyerLabel: { en: 'Buyer Name', mr: 'खरेदीदाराचे नाव', kn: 'ಖರೀದಿದಾರರ ಹೆಸರು' },
  opsRetRateLabel: { en: 'Rate / L (₹)', mr: 'दर / लि (₹)', kn: 'ದರ / ಲೀ (₹)' },
  opsRetCreateSaleBtn: {
    en: 'Record Retail Sale',
    mr: 'किरकोळ विक्री नोंदवा',
    kn: 'ಚಿಲ್ಲರೆ ಮಾರಾಟ ದಾಖಲಿಸಿ',
  },
  opsRetRecentTitle: {
    en: 'Recent Retail Sales',
    mr: 'अलीकडील किरकोळ विक्री',
    kn: 'ಇತ್ತೀಚಿನ ಚಿಲ್ಲರೆ ಮಾರಾಟಗಳು',
  },
  opsBulkCreateTitle: {
    en: 'Create Bulk Tanker Dispatch',
    mr: 'मोठे टँकर प्रेषण तयार करा',
    kn: 'ಬಲ್ಕ್ ಟ್ಯಾಂಕರ್ ರವಾನೆ ರಚಿಸಿ',
  },
  opsBulkTankerLabel: { en: 'Tanker Number', mr: 'टँकर क्रमांक', kn: 'ಟ್ಯಾಂಕರ್ ಸಂಖ್ಯೆ' },
  opsBulkDispatchBtn: {
    en: 'Issue Bulk Dispatch',
    mr: 'प्रेषण नोंदवा',
    kn: 'ರವಾನೆ ಸಲ್ಲಿಸಿ',
  },
  opsBulkSettleBtn: { en: 'Settle Selected', mr: 'जमा नोंदवा', kn: 'ಇತ್ಯರ್ಥಗೊಳಿಸಿ' },
  opsBulkRecentTitle: {
    en: 'Recent Tanker Dispatches',
    mr: 'अलीकडील टँकर प्रेषणे',
    kn: 'ಇತ್ತೀಚಿನ ಟ್ಯಾಂಕರ್ ರವಾನೆಗಳು',
  },

  // Gate 6.6 Rate Charts, RFID/Biometrics, Reports & Settings
  opsRatePreviewTitle: {
    en: 'Rate Calculator Preview',
    mr: 'दर तक्ता कॅल्क्युलेटर',
    kn: 'ದರ ಪಟ್ಟಿ ಕ್ಯಾಲ್ಕುಲೇಟರ್',
  },
  opsRateDraftTitle: {
    en: 'Create New Rate Chart Draft',
    mr: 'नवीन दरपत्रक मसुदा तयार करा',
    kn: 'ಹೊಸ ದರ ಪಟ್ಟಿ ಕರಡು ರಚಿಸಿ',
  },
  opsRateChartNameLabel: { en: 'Chart Title', mr: 'दरपत्रक शीर्षक', kn: 'ದರ ಪಟ್ಟಿ ಶೀರ್ಷಿಕೆ' },
  opsRateBaseRateLabel: { en: 'Base Rate (₹)', mr: 'मूळ दर (₹)', kn: 'ಮೂಲ ದರ (₹)' },
  opsRateCreateDraftBtn: { en: 'Create Draft', mr: 'मसुदा तयार करा', kn: 'ಕರಡು ರಚಿಸಿ' },
  opsRateSubmitBtn: { en: 'Submit', mr: 'सबमिट', kn: 'ಸಲ್ಲಿಸಿ' },
  opsRateApproveBtn: { en: 'Approve', mr: 'मंजूर', kn: 'ಅನುಮೋದಿಸಿ' },
  opsRateActivateBtn: { en: 'Activate', mr: 'सक्रिय करा', kn: 'ಸಕ್ರಿಯಗೊಳಿಸಿ' },
  opsRateCellsTitle: {
    en: 'Matrix Rate Cells Preview',
    mr: 'तक्त्यातील दर नमुना',
    kn: 'ದರ ಕೋಷ್ಟಕದ ಮಾದರಿ',
  },
  opsRfidAssignTitle: {
    en: 'Lookup & Assign RFID Card',
    mr: 'RFID कार्ड तपासणी व वाटप',
    kn: 'RFID ಕಾರ್ಡ್ ಹುಡುಕಾಟ ಮತ್ತು ಹಂಚಿಕೆ',
  },
  opsRfidAssignBtn: { en: 'Assign Card', mr: 'कार्ड जोडा', kn: 'ಕಾರ್ಡ್ ನಿಯೋಜಿಸಿ' },
  opsRfidMarkLostBtn: {
    en: 'Mark Lost',
    mr: 'हरवले नोंदवा',
    kn: 'ಕಳೆದಿದೆ ಎಂದು ಗುರುತಿಸಿ',
  },
  opsRfidUnassignBtn: { en: 'Unassign', mr: 'वेगळे करा', kn: 'ಹಂಚಿಕೆ ರದ್ದುಮಾಡಿ' },
  opsRepLoadBtn: { en: 'Load Report Data', mr: 'अहवाल पहा', kn: 'ವರದಿ ಲೋಡ್ ಮಾಡಿ' },
  opsSettingsMeasurementTitle: {
    en: 'Measurement & Shift Config',
    mr: 'मापन व पाळी संरचना',
    kn: 'ಮಾಪನ ಮತ್ತು ಪಾಳಿ ವಿನ್ಯಾಸ',
  },
  opsSettingsStaffRosterTitle: {
    en: 'Dairy Staff Directory',
    mr: 'डेअरी कर्मचारी यादी',
    kn: 'ಡೈರಿ ಸಿಬ್ಬಂದಿ ಪಟ್ಟಿ',
  },
  opsSettingsOfflineSecTitle: {
    en: 'Local Storage Security Status',
    mr: 'स्थानिक सुरक्षा स्थिती',
    kn: 'ಸ್ಥಳೀಯ ಸಂಗ್ರಹ ಭದ್ರತಾ ಸ್ಥಿತಿ',
  },
  repExportPdfBtn: {
    en: 'PDF',
    mr: 'PDF डाउनलोड',
    kn: 'PDF ಡೌನ್‌ಲೋಡ್',
  },
  repExportExcelBtn: {
    en: 'Excel',
    mr: 'एक्सेल डाउनलोड',
    kn: 'ಎಕ್ಸೆಲ್ ಡೌನ್‌ಲೋಡ್',
  },
  repExportCsvBtn: {
    en: 'CSV',
    mr: 'CSV डाउनलोड',
    kn: 'CSV ಡೌನ್‌ಲೋಡ್',
  },
  repPrintBtn: {
    en: 'Print',
    mr: 'प्रिंट काढा',
    kn: 'ಮುದ್ರಿಸಿ',
  },
  repStatementsTitle: {
    en: 'Official Farmer Statements',
    mr: 'अधिकृत शेतकरी विवरणपत्रे',
    kn: 'ಅಧಿಕೃತ ರೈತ ವಿವರಣೆ ಪತ್ರಗಳು',
  },
  repStaffReportsTitle: {
    en: 'Authorized Center & Staff Reports',
    mr: 'अधिकृत केंद्र व कर्मचारी अहवाल',
    kn: 'ಅಧಿಕೃತ ಕೇಂದ್ರ ಮತ್ತು ಸಿಬ್ಬಂದಿ ವರದಿಗಳು',
  },
  repDocAccount: {
    en: 'Account Statement',
    mr: 'खाते विवरणपत्र',
    kn: 'ಖಾತೆ ವಿವರಣೆ',
  },
  repDocCollections: {
    en: 'Milk Statement',
    mr: 'दूध संकलन विवरणपत्र',
    kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ವಿವರಣೆ',
  },
  repDocBills: {
    en: 'Monthly Bill',
    mr: 'मासिक दूध बिल',
    kn: 'ಮಾಸಿಕ ಹಾಲಿನ ಬಿಲ್',
  },
  repDocReceipts: {
    en: 'Payment Receipt',
    mr: 'देयक पावती',
    kn: 'ಪಾವತಿ ರಸೀದಿ',
  },
  repDocAdvances: {
    en: 'Advance Statement',
    mr: 'उचल विवरणपत्र',
    kn: 'ಮುಂಗಡ ವಿವರಣೆ',
  },
  repDocAdvRecovery: {
    en: 'Recovery Statement',
    mr: 'उचल वसुली विवरणपत्र',
    kn: 'ವಸೂಲಾತಿ ವಿವರಣೆ',
  },
  repDocBonus: {
    en: 'Bonus Statement',
    mr: 'बोनस विवरणपत्र',
    kn: 'ಬೋನಸ್ ವಿವರಣೆ',
  },
  repDocOutstanding: {
    en: 'Balance Statement',
    mr: 'बाकी शिल्लक विवरणपत्र',
    kn: 'ಬಾಕಿ ಉಳಿಕೆ ವಿವರಣೆ',
  },
  repShiftSummaryName: {
    en: 'Shift Summary',
    mr: 'पाळी सारांश अहवाल',
    kn: 'ಪಾಳಿ ಸಾರಾಂಶ ವರದಿ',
  },
  repPeriodSummaryName: {
    en: 'Monthly Collection',
    mr: 'मासिक संकलन अहवाल',
    kn: 'ಮಾಸಿಕ ಸಂಗ್ರಹಣೆ ವರದಿ',
  },
  repCenterPerfName: {
    en: 'Center Performance',
    mr: 'केंद्र कामगिरी अहवाल',
    kn: 'ಕೇಂದ್ರ ಕಾರ್ಯಕ್ಷಮತೆ ವರದಿ',
  },
  repFarmerCollName: {
    en: 'Farmer Collections',
    mr: 'शेतकरीनिहाय संकलन',
    kn: 'ರೈತವಾರು ಸಂಗ್ರಹಣೆ',
  },
  repRateChartsName: {
    en: 'Rate Charts Report',
    mr: 'दरपत्रक अहवाल',
    kn: 'ದರ ಪಟ್ಟಿ ವರದಿ',
  },
  repPendingApprName: {
    en: 'Pending Approvals',
    mr: 'प्रलंबित मंजुरी अहवाल',
    kn: 'ಬಾಕಿ ಅನುಮೋದನೆ ವರದಿ',
  },
  repRegDirName: {
    en: 'Farmer Directory',
    mr: 'शेतकरी नोंदणी यादी',
    kn: 'ರೈತ ನೋಂದಣಿ ಪಟ್ಟಿ',
  },
  repExportSuccessFmt: {
    en: 'Prepared {filename}',
    mr: 'दस्तऐवज तयार: {filename}',
    kn: 'ದಾಖಲೆ ಸಿದ್ಧವಾಗಿದೆ: {filename}',
  },
  repPrintDoneMsg: {
    en: 'Opened print layout.',
    mr: 'प्रिंट पृष्ठ उघडले आहे.',
    kn: 'ಮುದ್ರಣ ಪುಟ ತೆರೆಯಲಾಗಿದೆ.',
  },
  modHwTitle: {
    en: 'Hardware Devices & Diagnostics',
    mr: 'हार्डवेअर उपकरणे आणि निदान',
    kn: 'ಹಾರ್ಡ್‌ವೇರ್ ಸಾಧನಗಳು ಮತ್ತು ರೋಗನಿರ್ಣಯ',
  },
  modHwNoNativeHardwareNote: {
    en: 'Physical hardware adapters (BLE, USB serial, thermal printer) require native drivers on physical devices; protocol verification stays pending until connected.',
    mr: 'प्रत्यक्ष हार्डवेअर उपकरणे (BLE, USB, थर्मल प्रिंटर) प्रत्यक्ष उपकरणावर जोडल्यानंतरच सत्यापित मानली जातात; सद्यस्थितीत तपासणी प्रलंबित आहे.',
    kn: 'ನೇರ ಹಾರ್ಡ್‌ವೇರ್ ಸಾಧನಗಳು (BLE, USB, ಥರ್ಮಲ್ ಪ್ರಿಂಟರ್) ಭೌತಿಕ ಸಾಧನವನ್ನು ಸಂಪರ್ಕಿಸಿದ ನಂತರವೇ ದೃಢೀಕರಿಸಲ್ಪಡುತ್ತವೆ; ಪ್ರಸ್ತುತ ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ.',
  },
  modHwRegisteredDevicesHeading: {
    en: 'Registered Center Devices',
    mr: 'नोंदणीकृत केंद्र उपकरणे',
    kn: 'ನೋಂದಾಯಿತ ಕೇಂದ್ರ ಸಾಧನಗಳು',
  },
  modHwNoDevicesFound: {
    en: 'No center hardware stations registered yet.',
    mr: 'या केंद्रावर अद्याप कोणतीही हार्डवेअर उपकरणे नोंदवलेली नाहीत.',
    kn: 'ಈ ಕೇಂದ್ರದಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ಹಾರ್ಡ್‌ವೇರ್ ಸಾಧನಗಳು ನೋಂದಾಯಿಸಲಾಗಿಲ್ಲ.',
  },
  modHwFirmwareLabel: {
    en: 'Firmware',
    mr: 'फर्मवेअर',
    kn: 'ಫರ್ಮ್‌ವೇರ್',
  },
  modHwSignalLabel: {
    en: 'Signal',
    mr: 'सिग्नल',
    kn: 'ಸಿಗ್ನಲ್',
  },
  modHwBatteryLabel: {
    en: 'Battery',
    mr: 'बॅटरी',
    kn: 'ಬ್ಯಾಟರಿ',
  },
  modHwLastReadingLabel: {
    en: 'Last Reading',
    mr: 'शेवटचे वाचन',
    kn: 'ಕೊನೆಯ ಓದುವಿಕೆ',
  },
  modHwRevokeBtn: {
    en: 'Revoke Device',
    mr: 'उपकरण रद्द करा',
    kn: 'ಸಾಧನ ರದ್ದುಗೊಳಿಸಿ',
  },
  modHwRevokeReasonLabel: {
    en: 'Revocation Reason',
    mr: 'रद्द करण्याचे कारण',
    kn: 'ರದ್ದತಿ ಕಾರಣ',
  },
  modHwRefreshDiagnosticsBtn: {
    en: 'Refresh Diagnostics',
    mr: 'निदान अद्ययावत करा',
    kn: 'ರೋಗನಿರ್ಣಯ ನವೀಕರಿಸಿ',
  },
  modHwDiagnosticsSubmittedMsg: {
    en: 'Device diagnostics recorded safely (no PII).',
    mr: 'उपकरण निदान सुरक्षितपणे नोंदवले आहे.',
    kn: 'ಸಾಧನ ರೋಗನಿರ್ಣಯವನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ದಾಖಲಿಸಲಾಗಿದೆ.',
  },
  modCalibTitle: {
    en: 'EKOMILK Calibration & Keypad',
    mr: 'EKOMILK कॅलिब्रेशन आणि कीपॅड',
    kn: 'EKOMILK ಕ್ಯಾಲಿಬ್ರೇಶನ್ ಮತ್ತು ಕೀಪ್ಯಾಡ್',
  },
  modCalibSafetyHint: {
    en: 'Owner/Admin only. RS232 UART (GPIO17) remains strictly read-only. Automatic OEM passcode sequences are disabled until physically verified.',
    mr: 'फक्त मालक/प्रशासकांसाठी. RS232 UART (GPIO17) फक्त वाचण्यासाठी आहे. प्रत्यक्ष तपासणी होईपर्यंत स्वयंचलित पासकोड क्रम बंद आहे.',
    kn: 'ಮಾಲೀಕ/ನಿರ್ವಾಹಕರಿಗೆ ಮಾತ್ರ. RS232 UART (GPIO17) ಕೇವಲ ಓದಲು ಮಾತ್ರ. ಭೌತಿಕ ಪರಿಶೀಲನೆಯವರೆಗೆ ಸ್ವಯಂಚಾಲಿತ ಪಾಸ್‌ಕೋಡ್ ಕ್ರಮ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.',
  },
  modCalibKeypadHeading: {
    en: 'Isolated GPIO Keypad Controls',
    mr: 'स्वतंत्र GPIO कीपॅड नियंत्रणे',
    kn: 'ಪ್ರತ್ಯೇಕ GPIO ಕೀಪ್ಯಾಡ್ ನಿಯಂತ್ರಣಗಳು',
  },
  modCalibDevModeHeading: {
    en: 'Developer Mode Confirmation',
    mr: 'डेव्हलपर मोड पुष्टीकरण',
    kn: 'ಡೆವಲಪರ್ ಮೋಡ್ ದೃಢೀಕರಣ',
  },
  modCalibPasscodesHeading: {
    en: 'Encrypted Machine Passcodes',
    mr: 'एनक्रिप्टेड मशीन पासकोड',
    kn: 'ಎನ್‌ಕ್ರಿಪ್ಟ್ ಯಂತ್ರ ಪಾಸ್‌ಕೋಡ್‌ಗಳು',
  },
  modCalibAdjustHeading: {
    en: 'Fixed-Point Adjustment (±0.10)',
    mr: 'स्थिर-बिंदू समायोजन (±0.10)',
    kn: 'ಸ್ಥಿರ-ಬಿಂದು ಹೊಂದಾಣಿಕೆ (±0.10)',
  },
  modCalibAuditHeading: {
    en: 'Calibration & Keypad Audit Log',
    mr: 'कॅलिब्रेशन आणि कीपॅड ऑडिट नोंद',
    kn: 'ಕ್ಯಾಲಿಬ್ರೇಶನ್ ಮತ್ತು ಕೀಪ್ಯಾಡ್ ಆಡಿಟ್ ಲಾಗ್',
  },
  modHwPrintReceiptBtn: {
    en: 'Print Committed Receipt',
    mr: 'नोंदवलेली पावती प्रिंट करा',
    kn: 'ದಾಖಲಾದ ರಶೀದಿ ಮುದ್ರಿಸಿ',
  },
  modHwReprintReceiptBtn: {
    en: 'Reprint Receipt Copy',
    mr: 'पावतीची दुय्यम प्रत प्रिंट करा',
    kn: 'ರಶೀದಿಯ ಮರುಮುದ್ರಣ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  modHwUnitMismatchBlocked: {
    en: 'Unit mismatch: scale reading cannot be auto-converted between KG and L.',
    mr: 'एकक विसंगती: वजन आणि लिटर (KG / L) आपोआप रूपांतरित केले जात नाहीत.',
    kn: 'ಘಟಕ ವ್ಯತ್ಯಾಸ: ತೂಕ ಮತ್ತು ಲೀಟರ್ (KG / L) ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಪರಿವರ್ತನೆಯಾಗುವುದಿಲ್ಲ.',
  },
  modHwDuplicatePacketBlocked: {
    en: 'Duplicate hardware packet ignored to prevent double collection.',
    mr: 'दुहेरी संकलन टाळण्यासाठी पुनरावृत्त हार्डवेअर पॅकेट दुर्लक्षित केले.',
    kn: 'ಎರಡು ಬಾರಿ ಸಂಗ್ರಹಣೆಯನ್ನು ತಡೆಯಲು ಪುನರಾವರ್ತಿತ ಹಾರ್ಡ್‌ವೇರ್ ಪ್ಯಾಕೆಟ್ ನಿರ್ಲಕ್ಷಿಸಲಾಗಿದೆ.',
  },
  modHwReceiptPrintedFallback: {
    en: 'Prepared text/PDF receipt fallback because no thermal printer is paired.',
    mr: 'थर्मल प्रिंटर जोडलेला नसल्याने PDF पावती तयार केली आहे.',
    kn: 'ಥರ್ಮಲ್ ಪ್ರಿಂಟರ್ ಜೋಡಿಯಾಗದ ಕಾರಣ PDF ರಶೀದಿ ಸಿದ್ಧಪಡಿಸಲಾಗಿದೆ.',
  },
  modHwAnalyzerUnavailableValue: {
    en: 'Unavailable',
    mr: 'अनुपलब्ध',
    kn: 'ಲಭ್ಯವಿಲ್ಲ',
  },
  modHwReprintSafeNote: {
    en: 'Printing uses saved receipt {receipt} and never creates a duplicate collection.',
    mr: 'प्रिंटिंगसाठी जतन केलेली पावती {receipt} वापरली जाते; नवीन नोंद तयार होत नाही.',
    kn: 'ಮುದ್ರಣಕ್ಕಾಗಿ ಉಳಿಸಲಾದ ರಶೀದಿ {receipt} ಅನ್ನು ಬಳಸಲಾಗುತ್ತದೆ; ಹೊಸ ಸಂಗ್ರಹಣೆ ರಚನೆಯಾಗುವುದಿಲ್ಲ.',
  },
  modHwBridgeTrustUnverified: {
    en: 'Bridge: Disconnected / Unverified',
    mr: 'ब्रिज: असत्यापित / जोडलेला नाही',
    kn: 'ಬ್ರಿಡ್ಜ್: ಪರಿಶೀಲಿಸದ / ಸಂಪರ್ಕವಿಲ್ಲ',
  },
  modHwAnalyzerChannelsLabel: {
    en: 'Analyzer Channels (Missing fields remain N/A, never zero)',
    mr: 'विश्लेषक घटक (गहाळ मूल्ये शून्य नव्हे तर अनुपलब्ध राहतात)',
    kn: 'ವಿಶ್ಲೇಷಕ ಅಂಶಗಳು (ಲಭ್ಯವಿಲ್ಲದ ಮೌಲ್ಯಗಳು ಶೂನ್ಯವಲ್ಲದೆ ಅನುಪಲಬ್ಧವಾಗಿರುತ್ತವೆ)',
  },
  opsSettingsWebXssDisclaimer: {
    en: 'Browser storage note: WebCrypto AES-GCM encrypts stored records on disk, but cannot protect tokens or unlocked keys from active XSS script execution in the same origin.',
    mr: 'ब्राउझर टीप: ब्राउझरमधील कूटबद्ध साठवण डिस्कवरील डेटा सुरक्षित ठेवते, परंतु सक्रिय स्क्रिप्ट हल्ल्यांपासून संपूर्ण संरक्षण देऊ शकत नाही.',
    kn: 'ಬ್ರೌಸರ್ ಸೂಚನೆ: ಬ್ರೌಸರ್‌ನಲ್ಲಿನ ಗೂಢಲಿಪಿ ಸಂಗ್ರಹಣೆಯು ಡಿಸ್ಕ್‌ನಲ್ಲಿರುವ ಡೇಟಾವನ್ನು ರಕ್ಷಿಸುತ್ತದೆ, ಆದರೆ ಸಕ್ರಿಯ ಸ್ಕ್ರಿಪ್ಟ್ ದಾಳಿಗಳಿಂದ ಸಂಪೂರ್ಣ ರಕ್ಷಣೆ ನೀಡುವುದಿಲ್ಲ.',
  },
  farmerProfPrivacySectionTitle: {
    en: 'Privacy & Account Deletion',
    mr: 'गोपनीयता व खाते हटवणे',
    kn: 'ಗೌಪ್ಯತೆ ಮತ್ತು ಖಾತೆ ಅಳಿಸುವಿಕೆ',
  },
  farmerProfPrivacyPolicyBtn: {
    en: 'Privacy Policy & Data Safety',
    mr: 'गोपनीयता धोरण आणि डेटा सुरक्षा',
    kn: 'ಗೌಪ್ಯತಾ ನೀತಿ ಮತ್ತು ಡೇಟಾ ಸುರಕ್ಷತೆ',
  },
  farmerProfDeleteAccountBtn: {
    en: 'Request Account & Biometric Deletion',
    mr: 'खाते व चेहरा नोंदणी हटवण्याची विनंती',
    kn: 'ಖಾತೆ ಮತ್ತು ಮುಖ ನೋಂದಣಿ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ',
  },
  farmerProfPrivacyModalSub: {
    en: 'How DDFarm collects, secures, and deletes your operational and biometric data',
    mr: 'DDFARM तुमचा डेटा आणि चेहरा नोंदणी कशी सुरक्षित ठेवते व हटवते',
    kn: 'DDFARM ನಿಮ್ಮ ಡೇಟಾ ಮತ್ತು ಮುಖ ನೋಂದಣಿಯನ್ನು ಹೇಗೆ ಸುರಕ್ಷಿತವಾಗಿರಿಸುತ್ತದೆ ಮತ್ತು ಅಳಿಸುತ್ತದೆ',
  },
  farmerProfPrivacySummaryBody: {
    en: 'Your collection ledger, billing, and biometric profile remain isolated to your dairy tenant. Face recognition templates are never written to unencrypted plaintext local storage and can be revoked anytime via support or account deletion.',
    mr: 'तुमचे संकलन, बिले आणि चेहरा नोंदणी केवळ तुमच्या डेअरीपुरती मर्यादित असते. चेहऱ्याची माहिती कधीही साध्या स्थानिक साठवणुकीत ठेवली जात नाही आणि विनंतीवरून कायमची हटवता येते.',
    kn: 'ನಿಮ್ಮ ಹಾಲು ಸಂಗ್ರಹಣೆ, ಬಿಲ್ ಮತ್ತು ಮುಖ ನೋಂದಣಿ ನಿಮ್ಮ ಡೈರಿಗೆ ಮಾತ್ರ ಸೀಮಿತವಾಗಿರುತ್ತದೆ. ಮುಖದ ಮಾಹಿತಿಯನ್ನು ಎಂದಿಗೂ ಸರಳ ಸ್ಥಳೀಯ ಸಂಗ್ರಹಣೆಯಲ್ಲಿ ಉಳಿಸುವುದಿಲ್ಲ ಮತ್ತು ವಿನಂತಿಯ ಮೇರೆಗೆ ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಬಹುದು.',
  },
  farmerProfDeletePrefillSubject: {
    en: 'Account and biometric data deletion request',
    mr: 'खाते आणि चेहरा डेटा हटवण्याची विनंती',
    kn: 'ಖಾತೆ ಮತ್ತು ಮುಖದ ಡೇಟಾ ಅಳಿಸುವಿಕೆ ವಿನಂತಿ',
  },
  farmerProfDeletePrefillDesc: {
    en: 'Please revoke my DDFarm app access and permanently purge my stored facial recognition templates in accordance with the account deletion policy.',
    mr: 'कृपया माझा DDFARM अ‍ॅप प्रवेश बंद करावा आणि गोपनीयता धोरणानुसार माझी चेहरा ओळख नोंदणी कायमची हटवावी.',
    kn: 'ದಯವಿಟ್ಟು ನನ್ನ DDFARM ಅಪ್ಲಿಕೇಶನ್ ಪ್ರವೇಶವನ್ನು ರದ್ದುಗೊಳಿಸಿ ಮತ್ತು ಗೌಪ್ಯತಾ ನೀತಿಯ ಪ್ರಕಾರ ನನ್ನ ಮುಖ ಗುರುತಿಸುವಿಕೆ ಮಾಹಿತಿಯನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಿ.',
  },
  farmerProfCloseBtn: {
    en: 'Close',
    mr: 'बंद करा',
    kn: 'ಮುಚ್ಚಿ',
  },
  farmerProfPrivacyPathsNote: {
    en: 'Privacy Policy: {privacyPath} · Deletion Policy: {deletionPath} · Support: {supportEmail}',
    mr: 'गोपनीयता धोरण: {privacyPath} · खाते हटवणे: {deletionPath} · मदत ईमेल: {supportEmail}',
    kn: 'ಗೌಪ್ಯತಾ ನೀತಿ: {privacyPath} · ಖಾತೆ ಅಳಿಸುವಿಕೆ: {deletionPath} · ಬೆಂಬಲ: {supportEmail}',
  },
  legalPublicUnauthDeleteNote: {
    en: 'Do not have the app installed or cannot sign in? Submit an OTP-verified request below at {deletionPath}, or email {supportEmail} with your registered mobile number and dairy name.',
    mr: 'अ‍ॅप इंस्टॉल नसल्यास किंवा लॉगिन करता येत नसल्यास, खालील OTP पडताळणीद्वारे {deletionPath} येथे विनंती पाठवा किंवा {supportEmail} वर ईमेल करा.',
    kn: 'ಅಪ್ಲಿಕೇಶನ್ ಇಲ್ಲದಿದ್ದರೆ ಅಥವಾ ಸೈನ್ ಇನ್ ಆಗಲು ಸಾಧ್ಯವಾಗದಿದ್ದರೆ, ಕೆಳಗಿನ OTP ಪರಿಶೀಲನೆಯೊಂದಿಗೆ {deletionPath} ನಲ್ಲಿ ವಿನಂತಿ ಸಲ್ಲಿಸಿ ಅಥವಾ {supportEmail} ಗೆ ಇಮೇಲ್ ಮಾಡಿ.',
  },
  legalViewPolicyScreenTitle: {
    en: 'DDFarm Privacy Policy',
    mr: 'DDFARM गोपनीयता धोरण',
    kn: 'DDFARM ಗೌಪ್ಯತಾ ನೀತಿ',
  },
  legalAccountDeletionScreenTitle: {
    en: 'Account & Data Deletion',
    mr: 'खाते आणि डेटा हटवणे',
    kn: 'ಖಾತೆ ಮತ್ತು ಡೇಟಾ ಅಳಿಸುವಿಕೆ',
  },
  legalDataDeletedHeading: {
    en: 'Data Deleted Upon Verification (Reasonably Quick Period · Internal Target: 30 Days)',
    mr: 'पडताळणीनंतर हटवला जाणारा डेटा (योग्य व जलद कालावधी · अंतर्गत लक्ष्य: ३० दिवस)',
    kn: 'ಪರಿಶೀಲನೆಯ ನಂತರ ಅಳಿಸಲಾಗುವ ಡೇಟಾ (ಸೂಕ್ತ ತ್ವರಿತ ಅವಧಿ · ಆಂತರಿಕ ಗುರಿ: 30 ದಿನಗಳು)',
  },
  legalDataDeletedBody: {
    en: 'App login access, personal device bindings, active sessions, notification preferences, optional facial recognition templates, and local cached profile drafts are permanently revoked and purged. Google Play requires completion within a reasonably quick period; DDFarm targets processing within 30 calendar days internally after verification.',
    mr: 'अ‍ॅप लॉगिन प्रवेश, मोबाईल डिव्हाइस नोंदणी, सक्रिय सत्रे, सूचना सेटिंग्ज, चेहरा ओळख नमुने व स्थानिक मसुदे कायमचे हटवले जातात. गुगल प्ले धोरणानुसार विनंती योग्य वेळेत पूर्ण करणे आवश्यक आहे; पडताळणीनंतर DDFarm अंतर्गत ३० दिवसांत पूर्ण करण्याचे लक्ष्य ठेवते.',
    kn: 'ಅಪ್ಲಿಕೇಶನ್ ಲಾಗಿನ್ ಪ್ರವೇಶ, ಸಾಧನ ಬಂಧನಗಳು, ಸಕ್ರಿಯ ಸೆಷನ್‌ಗಳು, ಸೂಚನೆ ಆದ್ಯತೆಗಳು, ಮುಖ ಗುರುತಿಸುವಿಕೆ ಮಾದರಿಗಳು ಮತ್ತು ಸ್ಥಳೀಯ ಡ್ರಾಫ್ಟ್‌ಗಳನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಲಾಗುತ್ತದೆ. ಗೂಗಲ್ ಪ್ಲೇ ನಿಯಮದಂತೆ ವಿನಂತಿಯನ್ನು ಸೂಕ್ತ ತ್ವರಿತ ಅವಧಿಯಲ್ಲಿ ಪೂರ್ಣಗೊಳಿಸಲಾಗುತ್ತದೆ; ಪರಿಶೀಲನೆಯ ನಂತರ DDFarm ಆಂತರಿಕವಾಗಿ 30 ದಿನಗಳಲ್ಲಿ ಪೂರ್ಣಗೊಳಿಸುವ ಗುರಿ ಹೊಂದಿದೆ.',
  },
  legalWebRequestHeading: {
    en: 'Submit Verified Deletion Request Without Reinstalling the App',
    mr: 'अ‍ॅप पुन्हा इंस्टॉल न करता पडताळलेली खाते हटवण्याची विनंती पाठवा',
    kn: 'ಅಪ್ಲಿಕೇಶನ್ ಮರುಸ್ಥಾಪಿಸದೆ ಪರಿಶೀಲಿಸಿದ ಖಾತೆ ಅಳಿಸುವಿಕೆ ವಿನಂತಿಯನ್ನು ಸಲ್ಲಿಸಿ',
  },
  legalMobileInputLabel: {
    en: 'Registered Mobile Number',
    mr: 'नोंदणीकृत मोबाईल क्रमांक',
    kn: 'ನೋಂದಾಯಿತ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
  },
  legalSendOtpBtn: {
    en: 'Send Verification OTP',
    mr: 'पडताळणी OTP पाठवा',
    kn: 'ಪರಿಶೀಲನೆ OTP ಕಳುಹಿಸಿ',
  },
  legalOtpInputLabel: {
    en: '6-Digit Verification OTP',
    mr: '६-अंकी पडताळणी OTP',
    kn: '6-ಅಂಕಿಯ ಪರಿಶೀಲನೆ OTP',
  },
  legalReasonInputLabel: {
    en: 'Reason or Dairy Name (Optional)',
    mr: 'कारण किंवा डेअरीचे नाव (ऐच्छिक)',
    kn: 'ಕಾರಣ ಅಥವಾ ಡೈರಿ ಹೆಸರು (ಐಚ್ಛಿಕ)',
  },
  legalScopeFullAccount: {
    en: 'Delete Full App Account & Biometrics',
    mr: 'संपूर्ण अ‍ॅप खाते व बायोमेट्रिक हटवा',
    kn: 'ಸಂಪೂರ್ಣ ಖಾತೆ ಮತ್ತು ಬಯೋಮೆಟ್ರಿಕ್ ಅಳಿಸಿ',
  },
  legalScopeBiometricOnly: {
    en: 'Erase Facial Biometrics Only',
    mr: 'फक्त चेहरा ओळख बायोमेट्रिक हटवा',
    kn: 'ಮುಖದ ಬಯೋಮೆಟ್ರಿಕ್ ಮಾತ್ರ ಅಳಿಸಿ',
  },
  legalSubmitDeletionBtn: {
    en: 'Verify OTP & Submit Deletion Request',
    mr: 'OTP तपासा आणि विनंती पाठवा',
    kn: 'OTP ಪರಿಶೀಲಿಸಿ ವಿನಂತಿ ಸಲ್ಲಿಸಿ',
  },
  legalCheckStatusHeading: {
    en: 'Check Existing Request Status',
    mr: 'विद्यमान विनंतीची स्थिती तपासा',
    kn: 'ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ವಿನಂತಿಯ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ',
  },
  legalReferenceCodeLabel: {
    en: 'Deletion Reference Code',
    mr: 'विनंती संदर्भ क्रमांक',
    kn: 'ವಿನಂತಿ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ',
  },
  legalCheckStatusBtn: {
    en: 'Verify OTP & Check Status',
    mr: 'OTP तपासून स्थिती पहा',
    kn: 'OTP ಪರಿಶೀಲಿಸಿ ಸ್ಥಿತಿ ನೋಡಿ',
  },
  legalDataRetainedHeading: {
    en: 'Statutorily Retained Records',
    mr: 'कायद्यानुसार जतन केलेले अभिलेख',
    kn: 'ಕಾನೂನುಬದ್ಧವಾಗಿ ಉಳಿಸಿಕೊಳ್ಳುವ ದಾಖಲೆಗಳು',
  },
  legalDataRetainedBody: {
    en: 'Historical milk collection entries, settled payout receipts, advance/bonus postings, and immutable audit trails are retained only where required by cooperative accounting and tax law.',
    mr: 'दूध संकलन नोंदी, जमा देयक पावत्या, उचल/बोनस व्यवहार व ऑडिट नोंदी केवळ सहकारी लेखा व कर कायद्यानुसार जतन केल्या जातात.',
    kn: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ದಾಖಲೆಗಳು, ಪಾವತಿ ರಶೀದಿಗಳು, ಮುಂಗಡ/ಬೋನಸ್ ವಹಿವಾಟುಗಳು ಮತ್ತು ಆಡಿಟ್ ದಾಖಲೆಗಳನ್ನು ಸಹಕಾರಿ ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ತೆರಿಗೆ ಕಾನೂನಿನ ಪ್ರಕಾರ ಮಾತ್ರ ಉಳಿಸಿಕೊಳ್ಳಲಾಗುತ್ತದೆ.',
  },
  legalOpenPrivacyAction: {
    en: 'Open Privacy Policy',
    mr: 'गोपनीयता धोरण पहा',
    kn: 'ಗೌಪ್ಯತಾ ನೀತಿ ತೆರೆಯಿರಿ',
  },
  legalOpenDeletionAction: {
    en: 'Open Deletion Policy',
    mr: 'खाते हटवण्याचे धोरण पहा',
    kn: 'ಖಾತೆ ಅಳಿಸುವಿಕೆ ನೀತಿ ತೆರೆಯಿರಿ',
  },
  legalBackToLoginBtn: {
    en: 'Back to Sign In',
    mr: 'लॉगिनकडे परत जा',
    kn: 'ಸೈನ್ ಇನ್‌ಗೆ ಹಿಂತಿರುಗಿ',
  },
  // Member Home & Collection Redesign Labels
  memberBrandTagline: {
    en: 'Smart Dairy Operations',
    mr: 'स्मार्ट डेअरी कामकाज',
    kn: 'ಸ್ಮಾರ್ಟ್ ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ',
  },
  memberTotalLabel: { en: 'Total', mr: 'एकूण', kn: 'ಒಟ್ಟು' },
  memberRatePerUnitLabel: {
    en: 'Rate (per {unit})',
    mr: 'दर (प्रति {unit}.)',
    kn: 'ದರ (ಪ್ರತಿ {unit})',
  },
  memberViewDetailsBtn: { en: 'View Details', mr: 'तपशील पहा', kn: 'ವಿವರ ನೋಡಿ' },
  memberSeeAllBtn: { en: 'See All', mr: 'सर्व पहा', kn: 'ಎಲ್ಲ ನೋಡಿ' },
  memberRecentEntriesTitle: { en: 'Recent Entries', mr: 'मागील नोंदी', kn: 'ಇತ್ತೀಚಿನ ನಮೂದುಗಳು' },
  memberNoRecentEntries: {
    en: 'No recent milk deliveries recorded yet.',
    mr: 'अद्याप मागील दूध नोंदी उपलब्ध नाहीत.',
    kn: 'ಇನ್ನೂ ಯಾವುದೇ ಇತ್ತೀಚಿನ ಹಾಲು ನಮೂದುಗಳಿಲ್ಲ.',
  },
  memberCollectionHistoryTitle: {
    en: 'Collection History',
    mr: 'संकलन इतिहास',
    kn: 'ಸಂಗ್ರಹಣೆ ಇತಿಹಾಸ',
  },
  memberMorningShiftTitle: { en: 'Morning Shift', mr: 'सकाळची पाळी', kn: 'ಬೆಳಗಿನ ಶಿಫ್ಟ್' },
  memberEveningShiftTitle: { en: 'Evening Shift', mr: 'संध्याकाळची पाळी', kn: 'ಸಂಜೆಯ ಶಿಫ್ಟ್' },
  memberFilterDateRangeLabel: { en: 'Date Range:', mr: 'कालावधी:', kn: 'ದಿನಾಂಕ:' },
  memberFilterMilkTypeLabel: { en: 'Milk Type:', mr: 'दूध प्रकार:', kn: 'ಹಾಲಿನ ಪ್ರಕಾರ:' },
  memberFilterShiftLabel: { en: 'Shift:', mr: 'पाळी:', kn: 'ಶಿಫ್ಟ್:' },
  memberFilterAllShort: { en: 'All', mr: 'सर्व', kn: 'ಎಲ್ಲಾ' },
  memberTodaySummaryTitle: {
    en: "Today's Collection",
    mr: 'आजचे संकलन',
    kn: 'ಇಂದಿನ ಸಂಗ್ರಹಣೆ',
  },
  memberPeriodSummaryTitle: {
    en: 'Collection Summary',
    mr: 'संकलन सारांश',
    kn: 'ಸಂಗ್ರಹಣೆ ಸಾರಾಂಶ',
  },
  memberMixedUnitsNotice: {
    en: 'Mixed units recorded (kg and L) — kept separate without summing.',
    mr: 'मिश्र मोजमाप एकके आहेत (किलो आणि लि) — बेरीज न करता वेगळे दर्शवले आहे.',
    kn: 'ಮಿಶ್ರ ಅಳತೆ ಘಟಕಗಳಿವೆ (ಕೆ.ಜಿ ಮತ್ತು ಲೀ) — ಕೂಡಿಸದೆ ಪ್ರತ್ಯೇಕವಾಗಿ ತೋರಿಸಲಾಗಿದೆ.',
  },
  memberSponsoredLabel: { en: 'Sponsored', mr: 'प्रायोजित', kn: 'ಪ್ರಾಯೋಜಿತ' },
  memberLearnMoreBtn: { en: 'Learn More', mr: 'अधिक माहिती', kn: 'ಇನ್ನಷ್ಟು ತಿಳಿಯಿರಿ' },
  memberVerifiedBadge: { en: 'Verified', mr: 'प्रमाणित', kn: 'ದೃಢೀಕರಿಸಿದ' },
  memberFilterDateModalTitle: {
    en: 'Select Date Range',
    mr: 'कालावधी निवडा',
    kn: 'ದಿನಾಂಕ ಶ್ರೇಣಿ ಆಯ್ಕೆ',
  },
  memberDate7dShort: { en: '7 Days', mr: '७ दिवस', kn: '7 ದಿನ' },
  memberDate30dShort: { en: '30 Days', mr: '३० दिवस', kn: '30 ದಿನ' },
  onbFaceSkipBtn: {
    en: 'Skip for Now',
    mr: 'आत्ता वगळा (नंतर नोंदवा)',
    kn: 'ಈಗ ಬಿಟ್ಟುಬಿಡಿ (ನಂತರ ಸೇರಿಸಿ)',
  },
  onbFaceSkipHint: {
    en: 'Face enrollment is optional. You can complete registration now and enroll later from Profile.',
    mr: 'चेहरा नोंदणी ऐच्छिक आहे. तुम्ही आता नोंदणी पूर्ण करून नंतर प्रोफाइलमधून चेहरा नोंदवू शकता.',
    kn: 'ಮುಖ ನೋಂದಣಿ ಐಚ್ಛಿಕವಾಗಿದೆ. ನೀವು ಈಗ ನೋಂದಣಿ ಪೂರ್ಣಗೊಳಿಸಿ ನಂತರ ಪ್ರೊಫೈಲ್‌ನಿಂದ ಸೇರಿಸಬಹುದು.',
  },
  onbFaceSkipSubmittingBtn: {
    en: 'Submitting Registration...',
    mr: 'नोंदणी पाठवत आहे...',
    kn: 'ನೋಂದಣಿ ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ...',
  },
  onbPendingBioSkippedVal: {
    en: 'Skipped (Optional — enroll from Profile)',
    mr: 'वगळले (ऐच्छिक — प्रोफाइलमधून नोंदवा)',
    kn: 'ಬಿಟ್ಟುಬಿಡಲಾಗಿದೆ (ಐಚ್ಛಿಕ — ಪ್ರೊಫೈಲ್‌ನಿಂದ ಸೇರಿಸಿ)',
  },
  farmerHomeLatestBillTitle: {
    en: 'Latest Bill Status',
    mr: 'नवीनतम बिल स्थिती',
    kn: 'ಇತ್ತೀಚಿನ ಬಿಲ್ ಸ್ಥಿತಿ',
  },
  farmerHomeNoBillsShort: {
    en: 'No bill generated yet',
    mr: 'अद्याप कोणतेही बिल तयार नाही',
    kn: 'ಇನ್ನೂ ಯಾವುದೇ ಬಿಲ್ ರಚನೆಯಾಗಿಲ್ಲ',
  },
  commonLoadingText: {
    en: 'Loading...',
    mr: 'लोड होत आहे...',
    kn: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ...',
  },
  commonLoadErrorMsg: {
    en: 'Could not load data from server. Please retry.',
    mr: 'सर्व्हरवरून माहिती मिळू शकली नाही. कृपया पुन्हा प्रयत्न करा.',
    kn: 'ಸರ್ವರ್‌ನಿಂದ ಡೇಟಾ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  farmerBillsOpeningBal: {
    en: 'Opening Balance',
    mr: 'प्रारंभिक शिल्लक',
    kn: 'ಆರಂಭಿಕ ಶಿಲ್ಕು',
  },
  farmerBillsClosingBal: {
    en: 'Closing Balance',
    mr: 'अखेरची शिल्लक',
    kn: 'ಅಂತಿಮ ಶಿಲ್ಕು',
  },
  farmerBillsFeedRepayCredit: {
    en: 'Feed Repayments (Credit)',
    mr: 'पशुखाद्य परतफेड (जमा)',
    kn: 'ಪಶು ಆಹಾರ ಮರುಪಾವತಿ (ಜಮಾ)',
  },
  farmerBillsFeedReturnCredit: {
    en: 'Feed Returns (Credit)',
    mr: 'पशुखाद्य परत (जमा)',
    kn: 'ಪಶು ಆಹಾರ ವಾಪಸ್ (ಜಮಾ)',
  },
  farmerBillsAdvanceInstallment: {
    en: 'Advance Installment Due',
    mr: 'उचल हप्ता वजावट',
    kn: 'ಮುಂಗಡ ಕಂತು ಕಡಿತ',
  },
  farmerBillsPriorPayouts: {
    en: 'Previous Settled Payouts',
    mr: 'मागील पूर्ण पेमेंट्स',
    kn: 'ಹಿಂದಿನ ಪಾವತಿಸಿದ ಮೊತ್ತ',
  },
};

export type TranslationKey = keyof typeof MESSAGES;
export type TranslationParams = Record<string, string | number>;

export function getTranslationDictionaries() {
  return MESSAGES;
}

export function translateMessage(
  key: TranslationKey | string,
  locale: CustomerLocale,
  params?: TranslationParams
): string {
  const row = (MESSAGES as Record<string, { en: string; mr: string; kn: string }>)[
    String(key)
  ];
  if (!row) {
    observedMissingTranslationKeys.add(String(key));
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn(`[i18n] Missing translation key: ${String(key)}`);
    }
    return '—';
  }
  const loc = normalizeCustomerLocale(locale);
  const template = (row[loc] && row[loc].trim().length > 0 ? row[loc] : row.en) || '—';
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token) =>
    Object.prototype.hasOwnProperty.call(params, token) && params[token] !== undefined
      ? String(params[token])
      : match
  );
}

export function useCustomerTranslation() {
  const locale = useCustomerLanguageStore((s) => s.locale);
  const setLocale = useCustomerLanguageStore((s) => s.setLocale);
  const toggleLocale = useCustomerLanguageStore((s) => s.toggleLocale);

  const t = (key: TranslationKey, params?: TranslationParams): string =>
    translateMessage(key, locale, params);

  return { locale, setLocale, toggleLocale, t };
}
