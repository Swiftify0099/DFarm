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
