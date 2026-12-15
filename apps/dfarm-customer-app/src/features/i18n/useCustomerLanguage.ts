import { create } from 'zustand';

export type CustomerLocale = 'en' | 'mr' | 'kn';

interface CustomerLanguageState {
  locale: CustomerLocale;
  setLocale: (locale: CustomerLocale) => void;
  toggleLocale: () => void;
}

export const useCustomerLanguageStore = create<CustomerLanguageState>((set) => ({
  locale: 'en',
  setLocale: (locale) => set({ locale }),
  toggleLocale: () =>
    set((s) => ({
      locale: s.locale === 'en' ? 'mr' : s.locale === 'mr' ? 'kn' : 'en',
    })),
}));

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

  // Staff Home
  staffDashboardTitle: {
    en: 'DDFarm Operations',
    mr: 'DDFarm डेअरी कामकाज',
    kn: 'DDFarm ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ',
  },
  staffScopeLabel: { en: 'Authorized Scope', mr: 'अधिकृत कार्यक्षेत्र', kn: 'ಅಧಿಕೃತ ವ್ಯಾಪ್ತಿ' },
  staffPermissionsHeading: { en: 'Active Staff Permissions', mr: 'सक्रिय कर्मचारी अधिकार', kn: 'ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿ ಅನುಮತಿಗಳು' },
  logoutBtnLabel: { en: 'Secure Logout', mr: 'सुरक्षित लॉगआउट', kn: 'ಸುರಕ್ಷಿತ ಲಾಗ್‌ಔಟ್' },
};

export type TranslationKey = keyof typeof MESSAGES;

export function getTranslationDictionaries() {
  return MESSAGES;
}

export function useCustomerTranslation() {
  const locale = useCustomerLanguageStore((s) => s.locale);
  const setLocale = useCustomerLanguageStore((s) => s.setLocale);
  const toggleLocale = useCustomerLanguageStore((s) => s.toggleLocale);

  const t = (key: TranslationKey): string => {
    const row = MESSAGES[key];
    if (!row) return String(key);
    return row[locale] || row.en;
  };

  return { locale, setLocale, toggleLocale, t };
}
