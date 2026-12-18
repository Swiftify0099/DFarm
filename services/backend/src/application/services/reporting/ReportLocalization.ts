export type ReportLocale = 'en' | 'mr' | 'kn';

export function normalizeReportLocale(raw?: unknown): ReportLocale {
  const s = String(raw ?? 'en').trim().toLowerCase();
  if (s === 'mr' || s.startsWith('mr-') || s === 'marathi') return 'mr';
  if (s === 'kn' || s.startsWith('kn-') || s === 'kannada') return 'kn';
  return 'en';
}

const LOCALE_BCP47: Record<ReportLocale, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
};

export function maskPhoneNumber(raw?: string | null): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function maskAccountNumber(raw?: string | null): string {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return '—';
  if (cleaned.startsWith('****') || cleaned.startsWith('XXXX')) return cleaned;
  if (cleaned.length <= 4) return `****${cleaned}`;
  return `****${cleaned.slice(-4)}`;
}

export function formatReportCurrency(amount: number, locale: ReportLocale = 'en'): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(LOCALE_BCP47[locale], {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return value < 0 ? `-₹${formatted.replace(/^-/, '')}` : `₹${formatted}`;
}

export function formatReportNumber(
  value: number | null | undefined,
  locale: ReportLocale = 'en',
  decimals = 2
): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat(LOCALE_BCP47[locale], {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value));
}

export function formatReportDate(raw: string | Date | null | undefined, locale: ReportLocale = 'en'): string {
  if (!raw) return '—';
  const d = raw instanceof Date ? raw : new Date(String(raw).length === 10 ? `${raw}T00:00:00+05:30` : raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10) || '—';
  return new Intl.DateTimeFormat(LOCALE_BCP47[locale], {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatReportDateTime(raw: string | Date | null | undefined, locale: ReportLocale = 'en'): string {
  if (!raw) return '—';
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return new Intl.DateTimeFormat(LOCALE_BCP47[locale], {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export const REPORT_STRINGS: Record<ReportLocale, Record<string, string>> = {
  en: {
    brandSubtitle: 'DDFarm Smart Dairy Operations Platform',
    authorizedCenter: 'Authorized Center',
    allAuthorizedCenters: 'All Authorized Centers',
    periodLabel: 'Reporting Period',
    generatedAtLabel: 'Generated (IST)',
    docRefLabel: 'Document Ref',
    farmerLabel: 'Farmer',
    farmerCodeLabel: 'Farmer Code',
    scopeLabel: 'Scope',
    pageOf: 'Page {page} of {total}',
    computerGeneratedFooter: 'DDFarm Authoritative Server-Verified Document • Do not alter manually',
    totalsRowLabel: 'Totals / Summary',
    noRecordsFound: 'No server-verified records match the selected period and scope.',
    unitKg: 'KG',
    unitLiters: 'L',
    unitLitersFull: 'Liters',
    mixedUnitNote: 'KG and Liters are tracked separately and never summed together.',
    privacyNote: 'Sensitive KYC/identity and full bank numbers are masked per privacy policy.',

    // Status labels
    status_PAID: 'Paid',
    status_UNPAID: 'Unpaid',
    status_PARTIALLY_PAID: 'Partially Paid',
    status_PENDING: 'Pending',
    status_PENDING_APPROVAL: 'Pending Approval',
    status_APPROVED: 'Approved',
    status_DISBURSED: 'Disbursed',
    status_ACTIVE: 'Active',
    status_PARTIALLY_RECOVERED: 'Partially Recovered',
    status_RECOVERED: 'Recovered',
    status_FULLY_RECOVERED: 'Fully Recovered',
    status_REJECTED: 'Rejected',
    status_CANCELLED: 'Cancelled',
    status_COMPLETED: 'Completed',
    status_SETTLED: 'Settled',
    status_FAILED: 'Failed',
    status_REVERSED: 'Reversed',
    status_DRAFT: 'Draft',
    status_GENERATED: 'Generated',
    status_FINALIZED: 'Finalized',
    status_OPEN: 'Open',
    status_CLOSED: 'Closed',
    status_MORNING: 'Morning',
    status_EVENING: 'Evening',
    status_COW: 'Cow',
    status_BUFFALO: 'Buffalo',
    status_MIXED: 'Mixed',
    status_CREDIT: 'Credit',
    status_DEBIT: 'Debit',
    status_INFLOW: 'Inflow',
    status_OUTFLOW: 'Outflow',
    status_ONLINE: 'Online',
    status_OFFLINE: 'Offline',
    status_SUSPENDED: 'Suspended',

    // 8 Farmer Documents
    doc_ACCOUNT_STATEMENT: 'Farmer Account Statement',
    doc_MILK_COLLECTION: 'Milk Collection Statement',
    doc_MONTHLY_BILL: 'Monthly Milk Bill',
    doc_PAYMENT_RECEIPT: 'Payment Receipt Voucher',
    doc_ADVANCE_STATEMENT: 'Advance Statement',
    doc_ADVANCE_RECOVERY: 'Advance Recovery Statement',
    doc_ANNUAL_BONUS: 'Annual Bonus Statement',
    doc_OUTSTANDING_BALANCE: 'Outstanding Balance Statement',

    // Report Titles
    rpt_DAIRY_PERFORMANCE: 'Dairy Performance Summary',
    rpt_DAILY_COLLECTION: 'Daily Milk Collection Report',
    rpt_SHIFT_SUMMARY: 'Morning / Evening Shift Summary',
    rpt_PERIOD_COLLECTION: 'Monthly / Yearly Collection Summary',
    rpt_CENTER_PERFORMANCE: 'Center-Wise Performance Report',
    rpt_FARMER_COLLECTION: 'Farmer-Wise Milk Collection Report',
    rpt_PROFIT_LOSS: 'Dairy Income, Expenditure & Purchase/Sales Summary',
    rpt_BILLING_OBLIGATIONS: 'Billing Status & Farmer Payment Obligations',
    rpt_CASH_BANK_BOOK: 'Cash & Bank Movement Register',
    rpt_OUTSTANDING_BALANCE: 'Farmer Outstanding & Recoverable Balances',
    rpt_ADVANCES: 'Advances & Recovery Register',
    rpt_ANNUAL_BONUS: 'Annual Bonus Distribution Report',
    rpt_DISPATCH: 'Retail Sales & Bulk Milk Dispatch Report',
    rpt_FEED_INVENTORY: 'Feed & Inventory Valuation Report',
    rpt_STAFF_ACTIVITY: 'Staff Operational Activity Report',
    rpt_DEVICE_HEALTH: 'Device Health & Synchronization Status',
    rpt_PENDING_APPROVALS: 'Pending Approvals & Registrations Report',
    rpt_AUDIT_HISTORY: 'System Audit & Governance History',
    rpt_RATE_CHARTS: 'Rate Charts & Version History Report',
    rpt_REGISTRATION_STATUS: 'Farmer Registration & Approval Directory',

    // Common Column Headers
    colDate: 'Date',
    colTime: 'Time',
    colShift: 'Shift',
    colCenter: 'Center',
    colFarmerCode: 'Code',
    colFarmerName: 'Farmer Name',
    colCategory: 'Category',
    colUnit: 'Unit',
    colQuantityKg: 'Qty (KG)',
    colQuantityLiters: 'Qty (L)',
    colQuantity: 'Quantity',
    colFat: 'FAT %',
    colSnf: 'SNF %',
    colClr: 'CLR',
    colRate: 'Rate (₹)',
    colAmount: 'Amount (₹)',
    colDebit: 'Debit (₹)',
    colCredit: 'Credit (₹)',
    colBalance: 'Balance (₹)',
    colStatus: 'Status',
    colPaymentStatus: 'Payment Status',
    colReference: 'Reference',
    colDescription: 'Description',
    colType: 'Type',
    colChannel: 'Channel',
    colMode: 'Mode',
    colBuyer: 'Buyer / Counterparty',
    colProduct: 'Product',
    colStock: 'Stock',
    colValue: 'Valuation (₹)',
    colBillNumber: 'Bill No.',
    colPaidAmount: 'Paid (₹)',
    colRemainingDue: 'Due (₹)',
    colPrincipal: 'Principal (₹)',
    colRecovered: 'Recovered (₹)',
    colOutstanding: 'Outstanding (₹)',
    colDevice: 'Device ID',
    colLastSync: 'Last Sync',
    colOperator: 'Staff / Operator',
    colAction: 'Action',
    colRateChart: 'Rate Chart',
    colVersion: 'Version',
    colEffectiveFrom: 'Effective From',
  },

  mr: {
    brandSubtitle: 'डीडीफार्म स्मार्ट डेअरी ऑपरेशन्स प्लॅटफॉर्म',
    authorizedCenter: 'अधिकृत केंद्र',
    allAuthorizedCenters: 'सर्व अधिकृत केंद्रे',
    periodLabel: 'अहवाल कालावधी',
    generatedAtLabel: 'निर्मिती वेळ (IST)',
    docRefLabel: 'दस्तऐवज क्र.',
    farmerLabel: 'शेतकरी',
    farmerCodeLabel: 'शेतकरी कोड',
    scopeLabel: 'कार्यक्षेत्र',
    pageOf: 'पृष्ठ {page} पैकी {total}',
    computerGeneratedFooter: 'डीडीफार्म सर्व्हर-प्रमाणित अधिकृत दस्तऐवज • अनधिकृत बदल करू नका',
    totalsRowLabel: 'एकूण / सारांश',
    noRecordsFound: 'निवडलेल्या कालावधीत व केंद्रात सर्व्हर-प्रमाणित नोंदी उपलब्ध नाहीत.',
    unitKg: 'किलो',
    unitLiters: 'लिटर',
    unitLitersFull: 'लिटर',
    mixedUnitNote: 'किलो (KG) आणि लिटर (L) मोजमापे स्वतंत्र ठेवली आहेत; त्यांची एकत्र बेरीज केलेली नाही.',
    privacyNote: 'गोपनीयता धोरणानुसार आधार/पॅन व पूर्ण बँक खाते क्रमांक लपविलेले आहेत.',

    status_PAID: 'भरणा पूर्ण',
    status_UNPAID: 'देय बाकी',
    status_PARTIALLY_PAID: 'अंशतः भरणा',
    status_PENDING: 'प्रलंबित',
    status_PENDING_APPROVAL: 'मंजुरी प्रलंबित',
    status_APPROVED: 'मंजूर',
    status_DISBURSED: 'वितरित',
    status_ACTIVE: 'सक्रिय',
    status_PARTIALLY_RECOVERED: 'अंशतः वसुली',
    status_RECOVERED: 'वसूल पूर्ण',
    status_FULLY_RECOVERED: 'पूर्ण वसूल',
    status_REJECTED: 'नाकारले',
    status_CANCELLED: 'रद्द',
    status_COMPLETED: 'पूर्ण',
    status_SETTLED: 'निपटारा पूर्ण',
    status_FAILED: 'अयशस्वी',
    status_REVERSED: 'उलटवले',
    status_DRAFT: 'मसुदा',
    status_GENERATED: 'तयार',
    status_FINALIZED: 'अंतिम',
    status_OPEN: 'सुरू',
    status_CLOSED: 'बंद',
    status_MORNING: 'सकाळ',
    status_EVENING: 'संध्याकाळ',
    status_COW: 'गाय',
    status_BUFFALO: 'म्हैस',
    status_MIXED: 'मिश्र',
    status_CREDIT: 'जमा',
    status_DEBIT: 'नावे',
    status_INFLOW: 'आवक',
    status_OUTFLOW: 'जावक',
    status_ONLINE: 'ऑनलाईन',
    status_OFFLINE: 'ऑफलाईन',
    status_SUSPENDED: 'निलंबित',

    doc_ACCOUNT_STATEMENT: 'शेतकरी खाते विवरणपत्र',
    doc_MILK_COLLECTION: 'दूध संकलन विवरणपत्र',
    doc_MONTHLY_BILL: 'मासिक दूध बिल',
    doc_PAYMENT_RECEIPT: 'देयक पावती (व्हाउचर)',
    doc_ADVANCE_STATEMENT: 'आगाऊ रक्कम (अॅडव्हान्स) विवरणपत्र',
    doc_ADVANCE_RECOVERY: 'अॅडव्हान्स वसुली विवरणपत्र',
    doc_ANNUAL_BONUS: 'वार्षिक बोनस विवरणपत्र',
    doc_OUTSTANDING_BALANCE: 'थकबाकी / देय शिल्लक विवरणपत्र',

    rpt_DAIRY_PERFORMANCE: 'डेअरी कामगिरी सारांश अहवाल',
    rpt_DAILY_COLLECTION: 'दैनिक दूध संकलन अहवाल',
    rpt_SHIFT_SUMMARY: 'सकाळ / संध्याकाळ सत्र सारांश',
    rpt_PERIOD_COLLECTION: 'मासिक / वार्षिक संकलन अहवाल',
    rpt_CENTER_PERFORMANCE: 'केंद्रनिहाय कामगिरी अहवाल',
    rpt_FARMER_COLLECTION: 'शेतकरीनिहाय दूध संकलन अहवाल',
    rpt_PROFIT_LOSS: 'डेअरी उत्पन्न, खर्च आणि खरेदी-विक्री सारांश',
    rpt_BILLING_OBLIGATIONS: 'मासिक बिल स्थिती व शेतकरी देय दायित्व',
    rpt_CASH_BANK_BOOK: 'रोख व बँक व्यवहार नोंदवही',
    rpt_OUTSTANDING_BALANCE: 'शेतकरी देय व वसुलीपात्र शिल्लक अहवाल',
    rpt_ADVANCES: 'अॅडव्हान्स व वसुली नोंदवही',
    rpt_ANNUAL_BONUS: 'वार्षिक बोनस वाटप अहवाल',
    rpt_DISPATCH: 'किरकोळ विक्री व टँकर डिस्पॅच अहवाल',
    rpt_FEED_INVENTORY: 'पशुखाद्य साठा व मूल्यांकन अहवाल',
    rpt_STAFF_ACTIVITY: 'कर्मचारी कार्यक्षमता व हालचाल अहवाल',
    rpt_DEVICE_HEALTH: 'डिव्हाइस स्थिती व सिंक अहवाल',
    rpt_PENDING_APPROVALS: 'प्रलंबित मंजुरी व नोंदणी अहवाल',
    rpt_AUDIT_HISTORY: 'ऑडिट व प्रणाली इतिहास अहवाल',
    rpt_RATE_CHARTS: 'दरपत्रक (रेट चार्ट) व आवृत्ती अहवाल',
    rpt_REGISTRATION_STATUS: 'शेतकरी नोंदणी व मंजुरी स्थिती अहवाल',

    colDate: 'दिनांक',
    colTime: 'वेळ',
    colShift: 'सत्र',
    colCenter: 'केंद्र',
    colFarmerCode: 'कोड',
    colFarmerName: 'शेतकरी नाव',
    colCategory: 'प्रकार',
    colUnit: 'एकक',
    colQuantityKg: 'प्रमाण (KG)',
    colQuantityLiters: 'प्रमाण (L)',
    colQuantity: 'प्रमाण',
    colFat: 'FAT %',
    colSnf: 'SNF %',
    colClr: 'CLR',
    colRate: 'दर (₹)',
    colAmount: 'रक्कम (₹)',
    colDebit: 'नावे (₹)',
    colCredit: 'जमा (₹)',
    colBalance: 'शिल्लक (₹)',
    colStatus: 'स्थिती',
    colPaymentStatus: 'देयक स्थिती',
    colReference: 'संदर्भ क्र.',
    colDescription: 'तपशील',
    colType: 'प्रकार',
    colChannel: 'माध्यम',
    colMode: 'पद्धत',
    colBuyer: 'खरेदीदार / पक्ष',
    colProduct: 'उत्पादन',
    colStock: 'साठा',
    colValue: 'मूल्य (₹)',
    colBillNumber: 'बिल क्र.',
    colPaidAmount: 'दिलेली रक्कम (₹)',
    colRemainingDue: 'बाकी देय (₹)',
    colPrincipal: 'मूळ रक्कम (₹)',
    colRecovered: 'वसूल (₹)',
    colOutstanding: 'येणे बाकी (₹)',
    colDevice: 'डिव्हाइस आयडी',
    colLastSync: 'शेवटचा सिंक',
    colOperator: 'कर्मचारी',
    colAction: 'कृती',
    colRateChart: 'दरपत्रक',
    colVersion: 'आवृत्ती',
    colEffectiveFrom: 'लागू दिनांक',
  },

  kn: {
    brandSubtitle: 'ಡಿಡಿಫಾರ್ಮ್ ಸ್ಮಾರ್ಟ್ ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ ವೇದಿಕೆ',
    authorizedCenter: 'ಅಧಿಕೃತ ಕೇಂದ್ರ',
    allAuthorizedCenters: 'ಎಲ್ಲಾ ಅಧಿಕೃತ ಕೇಂದ್ರಗಳು',
    periodLabel: 'ವರದಿ ಅವಧಿ',
    generatedAtLabel: 'ರಚಿಸಿದ ಸಮಯ (IST)',
    docRefLabel: 'ದಾಖಲೆ ಸಂಖ್ಯೆ',
    farmerLabel: 'ರೈತ',
    farmerCodeLabel: 'ರೈತ ಕೋಡ್',
    scopeLabel: 'ವ್ಯಾಪ್ತಿ',
    pageOf: 'ಪುಟ {page} / {total}',
    computerGeneratedFooter: 'ಡಿಡಿಫಾರ್ಮ್ ಸರ್ವರ್-ಪರಿಶೀಲಿತ ಅಧಿಕೃತ ದಾಖಲೆ • ಹಸ್ತಚಾಲಿತ ಬದಲಾವಣೆ ಮಾಡಬೇಡಿ',
    totalsRowLabel: 'ಒಟ್ಟು / ಸಾರಾಂಶ',
    noRecordsFound: 'ಆಯ್ದ ಅವಧಿ ಮತ್ತು ಕೇಂದ್ರದಲ್ಲಿ ಸರ್ವರ್-ಪರಿಶೀಲಿತ ದಾಖಲೆಗಳು ಲಭ್ಯವಿಲ್ಲ.',
    unitKg: 'ಕೆಜಿ',
    unitLiters: 'ಲೀಟರ್',
    unitLitersFull: 'ಲೀಟರ್',
    mixedUnitNote: 'ಕೆಜಿ (KG) ಮತ್ತು ಲೀಟರ್ (L) ಅಳತೆಗಳನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ತೋರಿಸಲಾಗಿದೆ; ಒಟ್ಟಾಗಿ ಸೇರಿಸಲಾಗಿಲ್ಲ.',
    privacyNote: 'ಗೌಪ್ಯತೆ ನೀತಿಯಂತೆ ಆಧಾರ್/ಪ್ಯಾನ್ ಮತ್ತು ಪೂರ್ಣ ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಂಖ್ಯೆಗಳನ್ನು ಮರೆಮಾಡಲಾಗಿದೆ.',

    status_PAID: 'ಪಾವತಿಸಲಾಗಿದೆ',
    status_UNPAID: 'ಪಾವತಿ ಬಾಕಿ',
    status_PARTIALLY_PAID: 'ಭಾಗಶಃ ಪಾವತಿ',
    status_PENDING: 'ಬಾಕಿ ಇದೆ',
    status_PENDING_APPROVAL: 'ಅನುಮೋದನೆ ಬಾಕಿ',
    status_APPROVED: 'ಅನುಮೋದಿತ',
    status_DISBURSED: 'ವಿತರಿಸಲಾಗಿದೆ',
    status_ACTIVE: 'ಸಕ್ರಿಯ',
    status_PARTIALLY_RECOVERED: 'ಭಾಗಶಃ ವಸೂಲಾತಿ',
    status_RECOVERED: 'ಪೂರ್ಣ ವಸೂಲಾತಿ',
    status_FULLY_RECOVERED: 'ಪೂರ್ಣ ವಸೂಲಾತಿ',
    status_REJECTED: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
    status_CANCELLED: 'ರದ್ದುಗೊಂಡಿದೆ',
    status_COMPLETED: 'ಪೂರ್ಣಗೊಂಡಿದೆ',
    status_SETTLED: 'ತೀರುವಳಿ ಆಗಿದೆ',
    status_FAILED: 'ವಿಫಲವಾಗಿದೆ',
    status_REVERSED: 'ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ',
    status_DRAFT: 'ಕರಡು',
    status_GENERATED: 'ರಚಿಸಲಾಗಿದೆ',
    status_FINALIZED: 'ಅಂತಿಮ',
    status_OPEN: 'ತೆರೆದಿದೆ',
    status_CLOSED: 'ಮುಚ್ಚಿದೆ',
    status_MORNING: 'ಬೆಳಗ್ಗೆ',
    status_EVENING: 'ಸಂಜೆ',
    status_COW: 'ಹಸು',
    status_BUFFALO: 'ಎಮ್ಮೆ',
    status_MIXED: 'ಮಿಶ್ರ',
    status_CREDIT: 'ಜಮಾ',
    status_DEBIT: 'ಖರ್ಚು',
    status_INFLOW: 'ಒಳಹರಿವು',
    status_OUTFLOW: 'ಹೊರಹರಿವು',
    status_ONLINE: 'ಆನ್‌ಲೈನ್',
    status_OFFLINE: 'ಆಫ್‌ಲೈನ್',
    status_SUSPENDED: 'ಅಮಾನತು',

    doc_ACCOUNT_STATEMENT: 'ರೈತರ ಖಾತೆ ವಿವರಣೆ ಪತ್ರ',
    doc_MILK_COLLECTION: 'ಹಾಲು ಸಂಗ್ರಹಣೆ ವಿವರಣೆ ಪತ್ರ',
    doc_MONTHLY_BILL: 'ಮಾಸಿಕ ಹಾಲಿನ ಬಿಲ್',
    doc_PAYMENT_RECEIPT: 'ಪಾವತಿ ರಸೀದಿ (ವೋಚರ್)',
    doc_ADVANCE_STATEMENT: 'ಮುಂಗಡ (ಅಡ್ವಾನ್ಸ್) ವಿವರಣೆ ಪತ್ರ',
    doc_ADVANCE_RECOVERY: 'ಮುಂಗಡ ವಸೂಲಾತಿ ವಿವರಣೆ ಪತ್ರ',
    doc_ANNUAL_BONUS: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿವರಣೆ ಪತ್ರ',
    doc_OUTSTANDING_BALANCE: 'ಬಾಕಿ ಉಳಿಕೆ ವಿವರಣೆ ಪತ್ರ',

    rpt_DAIRY_PERFORMANCE: 'ಡೈರಿ ಕಾರ್ಯಕ್ಷಮತೆ ಸಾರಾಂಶ ವರದಿ',
    rpt_DAILY_COLLECTION: 'ದೈನಂದಿನ ಹಾಲು ಸಂಗ್ರಹಣೆ ವರದಿ',
    rpt_SHIFT_SUMMARY: 'ಬೆಳಗ್ಗೆ / ಸಂಜೆ ಪಾಳಿ ಸಾರಾಂಶ',
    rpt_PERIOD_COLLECTION: 'ಮಾಸಿಕ / ವಾರ್ಷಿಕ ಸಂಗ್ರಹಣೆ ವರದಿ',
    rpt_CENTER_PERFORMANCE: 'ಕೇಂದ್ರವಾರು ಕಾರ್ಯಕ್ಷಮತೆ ವರದಿ',
    rpt_FARMER_COLLECTION: 'ರೈತವಾರು ಹಾಲು ಸಂಗ್ರಹಣೆ ವರದಿ',
    rpt_PROFIT_LOSS: 'ಡೈರಿ ಆದಾಯ, ವೆಚ್ಚ ಮತ್ತು ಖರೀದಿ-ಮಾರಾಟ ಸಾರಾಂಶ',
    rpt_BILLING_OBLIGATIONS: 'ಬಿಲ್ ಸ್ಥಿತಿ ಮತ್ತು ರೈತ ಪಾವತಿ ಬಾಧ್ಯತೆಗಳು',
    rpt_CASH_BANK_BOOK: 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ವಹಿವಾಟು ಪುಸ್ತಕ',
    rpt_OUTSTANDING_BALANCE: 'ರೈತರ ಪಾವತಿ ಮತ್ತು ವಸೂಲಾತಿ ಬಾಕಿ ವರದಿ',
    rpt_ADVANCES: 'ಮುಂಗಡ ಮತ್ತು ವಸೂಲಾತಿ ವರದಿ',
    rpt_ANNUAL_BONUS: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿತರಣಾ ವರದಿ',
    rpt_DISPATCH: 'ಚಿಲ್ಲರೆ ಮಾರಾಟ ಮತ್ತು ಬಲ್ಕ್ ಟ್ಯಾಂಕರ್ ರವಾನೆ ವರದಿ',
    rpt_FEED_INVENTORY: 'ಪಶು ಆಹಾರ ದಾಸ್ತಾನು ಮತ್ತು ಮೌಲ್ಯಮಾಪನ ವರದಿ',
    rpt_STAFF_ACTIVITY: 'ಸಿಬ್ಬಂದಿ ಕಾರ್ಯಾಚರಣೆ ವರದಿ',
    rpt_DEVICE_HEALTH: 'ಸಾಧನ ಸ್ಥಿತಿ ಮತ್ತು ಸಿಂಕ್ ವರದಿ',
    rpt_PENDING_APPROVALS: 'ಬಾಕಿ ಅನುಮೋದನೆ ಮತ್ತು ನೋಂದಣಿ ವರದಿ',
    rpt_AUDIT_HISTORY: 'ಆಡಿಟ್ ಮತ್ತು ವ್ಯವಸ್ಥೆಯ ಇತಿಹಾಸ ವರದಿ',
    rpt_RATE_CHARTS: 'ದರ ಪಟ್ಟಿ (ರೇಟ್ ಚಾರ್ಟ್) ಮತ್ತು ಆವೃತ್ತಿ ವರದಿ',
    rpt_REGISTRATION_STATUS: 'ರೈತರ ನೋಂದಣಿ ಮತ್ತು ಅನುಮೋದನೆ ಸ್ಥಿತಿ ವರದಿ',

    colDate: 'ದಿನಾಂಕ',
    colTime: 'ಸಮಯ',
    colShift: 'ಪಾಳಿ',
    colCenter: 'ಕೇಂದ್ರ',
    colFarmerCode: 'ಕೋಡ್',
    colFarmerName: 'ರೈತರ ಹೆಸರು',
    colCategory: 'ವರ್ಗ',
    colUnit: 'ಘಟಕ',
    colQuantityKg: 'ಪ್ರಮಾಣ (KG)',
    colQuantityLiters: 'ಪ್ರಮಾಣ (L)',
    colQuantity: 'ಪ್ರಮಾಣ',
    colFat: 'FAT %',
    colSnf: 'SNF %',
    colClr: 'CLR',
    colRate: 'ದರ (₹)',
    colAmount: 'ಮೊತ್ತ (₹)',
    colDebit: 'ಡೆಬಿಟ್ (₹)',
    colCredit: 'ಕ್ರೆಡಿಟ್ (₹)',
    colBalance: 'ಉಳಿಕೆ (₹)',
    colStatus: 'ಸ್ಥಿತಿ',
    colPaymentStatus: 'ಪಾವತಿ ಸ್ಥಿತಿ',
    colReference: 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ',
    colDescription: 'ವಿವರಣೆ',
    colType: 'ವಿಧ',
    colChannel: 'ಮಾಧ್ಯಮ',
    colMode: 'ವಿಧಾನ',
    colBuyer: 'ಖರೀದಿದಾರರು',
    colProduct: 'ಉತ್ಪನ್ನ',
    colStock: 'ದಾಸ್ತಾನು',
    colValue: 'ಮೌಲ್ಯ (₹)',
    colBillNumber: 'ಬಿಲ್ ಸಂಖ್ಯೆ',
    colPaidAmount: 'ಪಾವತಿಸಿದ ಮೊತ್ತ (₹)',
    colRemainingDue: 'ಬಾಕಿ ಮೊತ್ತ (₹)',
    colPrincipal: 'ಮೂಲ ಮೊತ್ತ (₹)',
    colRecovered: 'ವಸೂಲಾದ ಮೊತ್ತ (₹)',
    colOutstanding: 'ಬಾಕಿ ಉಳಿಕೆ (₹)',
    colDevice: 'ಸಾಧನ ಐಡಿ',
    colLastSync: 'ಕೊನೆಯ ಸಿಂಕ್',
    colOperator: 'ಸಿಬ್ಬಂದಿ',
    colAction: 'ಕ್ರಿಯೆ',
    colRateChart: 'ದರ ಪಟ್ಟಿ',
    colVersion: 'ಆವೃತ್ತಿ',
    colEffectiveFrom: 'ಜಾರಿ ದಿನಾಂಕ',
  },
};

export function tr(
  locale: ReportLocale,
  key: string,
  params?: Record<string, string | number>
): string {
  const dict = REPORT_STRINGS[locale] || REPORT_STRINGS.en;
  let text = dict[key] || REPORT_STRINGS.en[key] || key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function trStatus(locale: ReportLocale, raw?: string | null): string {
  const upper = String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) return '—';
  const key = `status_${upper}`;
  const dict = REPORT_STRINGS[locale] || REPORT_STRINGS.en;
  return dict[key] || REPORT_STRINGS.en[key] || upper.replace(/_/g, ' ');
}
