import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'

export type SupportedLanguage = 'en' | 'mr' | 'kn'

const STORAGE_KEY = 'dfarm_unified_lang'

export const DAIRY_ADMIN_TRANSLATIONS: Record<SupportedLanguage, Record<string, string>> = {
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
    'nav.dairyStore': 'Dairy Store Products',
    'nav.dairyOrders': 'Buyer Orders & Delivery',
    'nav.rateCharts': 'Rate Charts (FAT / SNF / CLR)',
    'nav.customers': 'Farmer Directory',
    'nav.buyers': 'Buyer Management',
    'nav.approvals': 'Pending Approvals',
    'nav.biometrics': 'Face Biometrics',
    'nav.rfid': 'RFID Cards',
    'nav.devices': 'Devices & Hardware',
    'nav.reports': 'Reports Hub',
    'nav.staff': 'Staff & Permissions',
    'nav.hrGroup': 'HR & Payroll',
    'nav.employeesHr': 'Employees & Salary',
    'nav.attendance': 'Attendance & Leave',
    'nav.payroll': 'Payroll & Payslips',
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
    'login.unifiedTab': 'Unified Sign In',
    'login.selectWorkspace': 'Choose Your Dairy Workspace',
    'login.mobileLabel': 'Registered Mobile Number',
    'login.sendOtp': 'Send Authentication OTP',
    'login.verifyOtp': 'Verify OTP & Access Dairy',
    'status.offline': 'Offline Mode (Fail-Closed)',
    'status.online': 'Online',
    'status.restricted': 'Access Restricted',
    'status.pendingApproval': 'Approval Pending',
    'common.printPdf': 'Print / Download PDF',
    'common.exportCsv': 'Export CSV',
    'common.exportExcel': 'Export Excel',
    'common.printA4': 'Print A4',
    'common.signOut': 'Sign Out',
    'reports.title': 'Authoritative Reports & Document Center',
    'reports.subtitle': 'Server-verified analytics, PDF/Excel/CSV exports & print layouts',
    'reports.ownerGroup': 'Dairy & Business Performance',
    'reports.staffGroup': 'Staff & Center Operations',
    'reports.farmerDocsGroup': 'Farmer Statements & Documents',
    'reports.dateFrom': 'From Date',
    'reports.dateTo': 'To Date',
    'reports.centerScope': 'Authorized Center Scope',
    'reports.allAuthorized': 'All Authorized Centers',
    'reports.granularityDaily': 'Daily',
    'reports.granularityMonthly': 'Monthly',
    'reports.granularityYearly': 'Yearly',
    'reports.selectFarmer': 'Select Farmer',
    'reports.noRecords': 'No verified records found for this filter and scope.',
    'reports.mixedUnitNotice': 'KG and Liters are shown separately and never added together.',
    'reports.privacyNotice': 'Sensitive Aadhaar, PAN, and full bank account details are masked.',
    'reports.previewPrint': 'A4 Preview & Print',
    'reports.generating': 'Generating verified document...',
    'reports.exportedOk': 'Document generated successfully.',
    'reports.r.dailyCollection': 'Daily Milk Collection',
    'reports.r.shiftSummary': 'Morning / Evening Shift Summary',
    'reports.r.periodCollection': 'Monthly / Yearly Collection Summary',
    'reports.r.centerPerformance': 'Center-Wise Performance',
    'reports.r.farmerCollection': 'Farmer-Wise Milk Collection',
    'reports.r.profitLoss': 'Dairy Income, Expenditure & P&L',
    'reports.r.billingObligations': 'Billing Status & Payment Obligations',
    'reports.r.cashBankBook': 'Cash & Bank Book',
    'reports.r.outstandingBalance': 'Farmer Outstanding Balances',
    'reports.r.advances': 'Advances & Recovery Register',
    'reports.r.annualBonus': 'Annual Bonus Distribution',
    'reports.r.milkSalesDispatch': 'Retail Sales & Bulk Dispatch',
    'reports.r.feedInventory': 'Feed Inventory & Valuation',
    'reports.r.staffActivity': 'Staff Operational Activity',
    'reports.r.deviceHealth': 'Device Health & Sync Status',
    'reports.r.pendingApprovals': 'Pending Approvals & Queue',
    'reports.r.auditHistory': 'System Audit History',
    'reports.r.rateCharts': 'Rate Charts & Versions',
    'reports.r.registrationDirectory': 'Farmer Registration Directory',
    'doc.ACCOUNT_STATEMENT': 'Farmer Account Statement',
    'doc.MILK_COLLECTION': 'Milk Collection Statement',
    'doc.MONTHLY_BILL': 'Monthly Milk Bill',
    'doc.PAYMENT_RECEIPT': 'Payment Receipt Voucher',
    'doc.ADVANCE_STATEMENT': 'Advance Statement',
    'doc.ADVANCE_RECOVERY': 'Advance Recovery Statement',
    'doc.ANNUAL_BONUS': 'Annual Bonus Statement',
    'doc.OUTSTANDING_BALANCE': 'Outstanding Balance Statement',
    'unit.KG': 'KG',
    'unit.LITERS': 'Liters',
    'status.PAID': 'Paid',
    'status.UNPAID': 'Unpaid',
    'status.PARTIALLY_PAID': 'Partially Paid',
    'status.PENDING': 'Pending',
    'status.PENDING_APPROVAL': 'Pending Approval',
    'status.APPROVED': 'Approved',
    'status.REJECTED': 'Rejected',
    'status.CANCELLED': 'Cancelled',
    'status.COMPLETED': 'Completed',
    'calib.title': 'EKOMILK Calibration & Keypad Control',
    'calib.subtitle': 'One-click secure calibration execution using encrypted server vault passcodes, device-bound BLE tickets & secret-free audit log.',
    'calib.autoHeading': 'Automatic Calibration Setup',
    'calib.diagnosticsHeading': 'Diagnostics / Expert Tools (Optional)',
    'calib.keypadHeading': 'ESP32 BLE Keypad Controls',
    'calib.devModeHeading': 'Developer Mode Confirmation',
    'calib.passcodesHeading': 'Machine Passcodes (Encrypted)',
    'calib.adjustHeading': 'Manual Pending Adjustment Log',
    'calib.auditHeading': 'Machine Calibration & Keypad Audit Trail',
    'status.SETTLED': 'Settled',
    'status.ACTIVE': 'Active',
    'status.INACTIVE': 'Inactive',
    'status.ON_LEAVE': 'On Leave',
    'status.TERMINATED': 'Terminated',
    'status.DRAFT': 'Draft',
    'status.UNDER_REVIEW': 'Under Review',
    'status.FINALIZED': 'Finalized',
    'status.PRESENT': 'Present',
    'status.ABSENT': 'Absent',
    'status.HALF_DAY': 'Half Day',
    'status.OPEN': 'Open',
    'status.CLOSED': 'Closed',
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
    'nav.dairyStore': 'डेअरी स्टोअर उत्पादने',
    'nav.dairyOrders': 'खरेदीदार ऑर्डर्स व वितरण',
    'nav.rateCharts': 'दूध दर तक्ता (FAT / SNF / CLR)',
    'nav.customers': 'शेतकरी यादी',
    'nav.buyers': 'खरेदीदार व्यवस्थापन',
    'nav.approvals': 'प्रलंबित मंजुरी',
    'nav.biometrics': 'चेहरा ओळख नोंदणी',
    'nav.rfid': 'RFID कार्ड व्यवस्थापन',
    'nav.devices': 'मशीन व हार्डवेअर स्थिती',
    'nav.reports': 'संपूर्ण अहवाल केंद्र',
    'nav.staff': 'कर्मचारी व अधिकार',
    'nav.hrGroup': 'मानव संसाधन व वेतन',
    'nav.employeesHr': 'कर्मचारी व वेतन रचना',
    'nav.attendance': 'हजेरी व रजा व्यवस्थापन',
    'nav.payroll': 'पगार व वेतन पावती',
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
    'login.unifiedTab': 'एकत्रित लॉगिन',
    'login.selectWorkspace': 'तुमचे डेअरी कार्यक्षेत्र निवडा',
    'login.mobileLabel': 'नोंदणीकृत मोबाईल क्रमांक',
    'login.sendOtp': 'OTP पाठवा',
    'login.verifyOtp': 'OTP तपासा व प्रवेश करा',
    'status.offline': 'ऑफलाइन स्थिती (तात्पुरते बंद)',
    'status.online': 'ऑनलाइन',
    'status.restricted': 'प्रवेश मर्यादित',
    'status.pendingApproval': 'मंजुरी प्रलंबित',
    'common.printPdf': 'प्रिंट / PDF डाउनलोड',
    'common.exportCsv': 'CSV डाउनलोड',
    'common.exportExcel': 'Excel डाउनलोड',
    'common.printA4': 'A4 प्रिंट करा',
    'common.signOut': 'बाहेर पडा (Sign Out)',
    'reports.title': 'अधिकृत अहवाल व दस्तऐवज केंद्र',
    'reports.subtitle': 'सर्व्हर-प्रमाणित अहवाल, PDF/Excel/CSV डाउनलोड व A4 मुद्रण',
    'reports.ownerGroup': 'डेअरी व व्यवसाय कामगिरी',
    'reports.staffGroup': 'कर्मचारी व केंद्र कामकाज',
    'reports.farmerDocsGroup': 'शेतकरी विवरणपत्रे व दस्तऐवज',
    'reports.dateFrom': 'सुरुवात दिनांक',
    'reports.dateTo': 'अंतिम दिनांक',
    'reports.centerScope': 'अधिकृत केंद्र कार्यक्षेत्र',
    'reports.allAuthorized': 'सर्व अधिकृत केंद्रे',
    'reports.granularityDaily': 'दैनिक',
    'reports.granularityMonthly': 'मासिक',
    'reports.granularityYearly': 'वार्षिक',
    'reports.selectFarmer': 'शेतकरी निवडा',
    'reports.noRecords': 'निवडलेल्या अटीनुसार सर्व्हर-प्रमाणित नोंदी नाहीत.',
    'reports.mixedUnitNotice': 'किलो (KG) आणि लिटर (L) मोजमापे स्वतंत्र ठेवली आहेत.',
    'reports.privacyNotice': 'आधार, पॅन व पूर्ण बँक खाते क्रमांक गोपनीयतेनुसार लपविलेले आहेत.',
    'reports.previewPrint': 'A4 प्रिव्ह्यू व प्रिंट',
    'reports.generating': 'अधिकृत दस्तऐवज तयार होत आहे...',
    'reports.exportedOk': 'अहवाल यशस्वीरित्या तयार झाला.',
    'reports.r.dailyCollection': 'दैनिक दूध संकलन अहवाल',
    'reports.r.shiftSummary': 'सकाळ / संध्याकाळ सत्र सारांश',
    'reports.r.periodCollection': 'मासिक / वार्षिक संकलन अहवाल',
    'reports.r.centerPerformance': 'केंद्रनिहाय कामगिरी अहवाल',
    'reports.r.farmerCollection': 'शेतकरीनिहाय दूध संकलन',
    'reports.r.profitLoss': 'डेअरी उत्पन्न, खर्च व नफा-तोटा',
    'reports.r.billingObligations': 'बिल स्थिती व शेतकरी देय दायित्व',
    'reports.r.cashBankBook': 'रोख व बँक व्यवहार नोंदवही',
    'reports.r.outstandingBalance': 'शेतकरी थकबाकी व देय शिल्लक',
    'reports.r.advances': 'अॅडव्हान्स व वसुली नोंदवही',
    'reports.r.annualBonus': 'वार्षिक बोनस वाटप अहवाल',
    'reports.r.milkSalesDispatch': 'किरकोळ विक्री व टँकर डिस्पॅच',
    'reports.r.feedInventory': 'पशुखाद्य साठा व मूल्यांकन',
    'reports.r.staffActivity': 'कर्मचारी कार्यक्षमता अहवाल',
    'reports.r.deviceHealth': 'डिव्हाइस स्थिती व सिंक अहवाल',
    'reports.r.pendingApprovals': 'प्रलंबित मंजुरी व कामे',
    'reports.r.auditHistory': 'प्रणाली ऑडिट इतिहास',
    'reports.r.rateCharts': 'दरपत्रक व आवृत्ती इतिहास',
    'reports.r.registrationDirectory': 'शेतकरी नोंदणी व मंजुरी यादी',
    'doc.ACCOUNT_STATEMENT': 'शेतकरी खाते विवरणपत्र',
    'doc.MILK_COLLECTION': 'दूध संकलन विवरणपत्र',
    'doc.MONTHLY_BILL': 'मासिक दूध बिल',
    'doc.PAYMENT_RECEIPT': 'देयक पावती (व्हाउचर)',
    'doc.ADVANCE_STATEMENT': 'अॅडव्हान्स विवरणपत्र',
    'doc.ADVANCE_RECOVERY': 'अॅडव्हान्स वसुली विवरणपत्र',
    'doc.ANNUAL_BONUS': 'वार्षिक बोनस विवरणपत्र',
    'doc.OUTSTANDING_BALANCE': 'देय / थकबाकी शिल्लक विवरणपत्र',
    'unit.KG': 'किलो (KG)',
    'unit.LITERS': 'लिटर (L)',
    'status.PAID': 'भरणा पूर्ण',
    'status.UNPAID': 'देय बाकी',
    'status.PARTIALLY_PAID': 'अंशतः भरणा',
    'status.PENDING': 'प्रलंबित',
    'status.PENDING_APPROVAL': 'मंजुरी प्रलंबित',
    'status.APPROVED': 'मंजूर',
    'status.REJECTED': 'नाकारले',
    'status.CANCELLED': 'रद्द',
    'status.COMPLETED': 'पूर्ण',
    'calib.title': 'EKOMILK कॅलिब्रेशन आणि कीपॅड नियंत्रण',
    'calib.subtitle': 'एनक्रिप्टेड सर्व्हर व्हॉल्ट पासकोड, डिव्हाइस-बाउंड BLE तिकीट आणि ऑडिट नोंदीसह सुरक्षित स्वयंचलित कॅलिब्रेशन.',
    'calib.autoHeading': 'स्वयंचलित कॅलिब्रेशन सेटअप',
    'calib.diagnosticsHeading': 'डायग्नोस्टिक्स / तज्ञ साधने (पर्यायी)',
    'calib.keypadHeading': 'ESP32 BLE कीपॅड नियंत्रणे',
    'calib.devModeHeading': 'डेव्हलपर मोड पुष्टीकरण',
    'calib.passcodesHeading': 'मशीन पासकोड (एनक्रिप्टेड)',
    'calib.adjustHeading': 'मॅन्युअल प्रलंबित समायोजन नोंद',
    'calib.auditHeading': 'मशीन कॅलिब्रेशन आणि कीपॅड ऑडिट इतिहास',
    'status.SETTLED': 'निपटारा पूर्ण',
    'status.ACTIVE': 'सक्रिय',
    'status.INACTIVE': 'निष्क्रिय',
    'status.ON_LEAVE': 'रजेवर',
    'status.TERMINATED': 'सेवा समाप्त',
    'status.DRAFT': 'मसुदा',
    'status.UNDER_REVIEW': 'पुनरावलोकनाधीन',
    'status.FINALIZED': 'अंतिम',
    'status.PRESENT': 'हजर',
    'status.ABSENT': 'गैरहजर',
    'status.HALF_DAY': 'अर्धा दिवस',
    'status.OPEN': 'सुरू',
    'status.CLOSED': 'बंद',
  },
  kn: {
    'app.title': 'ಡಿಫಾರ್ಮ್ ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ',
    'app.subtitle': 'ಏಕೀಕೃತ ಬಹು-ಪಾತ್ರ ಡೈರಿ ಮತ್ತು ರೈತ ಪೋರ್ಟಲ್',
    'nav.overview': 'ಸಾರಾಂಶ',
    'nav.dailyOps': 'ದೈನಂದಿನ ಡೈರಿ ಕಾರ್ಯಾಚರಣೆ',
    'nav.ratesAccounting': 'ದರಗಳು, ಮಾರಾಟ ಮತ್ತು ಲೆಕ್ಕಪತ್ರ',
    'nav.governance': 'ಆಡಳಿತ, ಯಂತ್ರೋಪಕರಣ ಮತ್ತು ಸಹಾಯ',
    'nav.farmerWorkspace': 'ರೈತ ಸ್ವಯಂ ಸೇವೆ',
    'nav.dashboard': 'ಮುಖ್ಯ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
    'nav.liveCollection': 'ನೇರ ಹಾಲು ಸಂಗ್ರಹಣೆ ಕೇಂದ್ರ',
    'nav.collections': 'ಹಾಲು ಸಂಗ್ರಹಣೆ ದಾಖಲೆ',
    'nav.sessions': 'ಪಾಳಿ ಮತ್ತು ಸೆಷನ್‌ಗಳು',
    'nav.milkSales': 'ಹಾಲು ಮಾರಾಟ ಮತ್ತು ಬಲ್ಕ್ ರವಾನೆ',
    'nav.advances': 'ಮುಂಗಡ ಮತ್ತು ಸಾಲಗಳು',
    'nav.bonus': 'ವಾರ್ಷಿಕ ಬೋನಸ್ ಮತ್ತು ಪ್ರೋತ್ಸಾಹಧನ',
    'nav.billing': 'ಹಾಲಿನ ಬಿಲ್‌ಗಳು ಮತ್ತು ವಿವರ',
    'nav.payments': 'ಪಾವತಿ ದಾಖಲೆ',
    'nav.ledger': 'ರೈತ ಖಾತೆ ಪುಸ್ತಕ (ಖಾತಾ)',
    'nav.cashBook': 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಪುಸ್ತಕ',
    'nav.feed': 'ಪಶು ಆಹಾರ ಮತ್ತು ದಾಸ್ತಾನು',
    'nav.dairyStore': 'ಡೈರಿ ಸ್ಟೋರ್ ಉತ್ಪನ್ನಗಳು',
    'nav.dairyOrders': 'ಖರೀದಿದಾರ ಆರ್ಡರ್‌ಗಳು ಮತ್ತು ವಿತರಣೆ',
    'nav.rateCharts': 'ಹಾಲಿನ ದರ ಪಟ್ಟಿ (FAT / SNF / CLR)',
    'nav.customers': 'ರೈತರ ಪಟ್ಟಿ',
    'nav.buyers': 'ಖರೀದಿದಾರರ ನಿರ್ವಹಣೆ',
    'nav.approvals': 'ಬಾಕಿ ಅನುಮೋದನೆಗಳು',
    'nav.biometrics': 'ಮುಖ ಗುರುತಿನ ನೋಂದಣಿ',
    'nav.rfid': 'RFID ಕಾರ್ಡ್ ನಿರ್ವಹಣೆ',
    'nav.devices': 'ಸಾಧನಗಳು ಮತ್ತು ಹಾರ್ಡ್‌ವೇರ್',
    'nav.reports': 'ವರದಿಗಳ ಕೇಂದ್ರ',
    'nav.staff': 'ಸಿಬ್ಬಂದಿ ಮತ್ತು ಅನುಮತಿಗಳು',
    'nav.hrGroup': 'ಮಾನವ ಸಂಪನ್ಮೂಲ ಮತ್ತು ವೇತನ',
    'nav.employeesHr': 'ಉದ್ಯೋಗಿಗಳು ಮತ್ತು ವೇತನ ರಚನೆ',
    'nav.attendance': 'ಹಾಜರಾತಿ ಮತ್ತು ರಜೆ',
    'nav.payroll': 'ವೇತನ ಪಟ್ಟಿ ಮತ್ತು ಪೇಸ್ಲಿಪ್',
    'nav.audit': 'ಆಡಿಟ್ ದಾಖಲೆ',
    'nav.profile': 'ಡೈರಿ ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    'nav.support': 'ಸಹಾಯ ಮತ್ತು ದೂರು ಕೇಂದ್ರ',
    'nav.farmerHome': 'ರೈತ ಮುಖಪುಟ',
    'nav.farmerCollections': 'ನನ್ನ ಹಾಲಿನ ಡೈರಿ',
    'nav.farmerLedger': 'ನನ್ನ ಖಾತಾ ಮತ್ತು ಮುಂಗಡ',
    'nav.farmerBills': 'ನನ್ನ ಬಿಲ್‌ಗಳು ಮತ್ತು ಪಾವತಿ',
    'nav.farmerBonus': 'ನನ್ನ ವಾರ್ಷಿಕ ಬೋನಸ್',
    'login.staffTab': 'ಡೈರಿ ಸಿಬ್ಬಂದಿ / ಮಾಲೀಕರು',
    'login.farmerTab': 'ರೈತ / ಹಾಲು ಉತ್ಪಾದಕರು',
    'login.unifiedTab': 'ಏಕೀಕೃತ ಲಾಗಿನ್',
    'login.selectWorkspace': 'ನಿಮ್ಮ ಡೈರಿ ಕಾರ್ಯಕ್ಷೇತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    'login.mobileLabel': 'ನೋಂದಾಯಿತ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    'login.sendOtp': 'ಪರಿಶೀಲನಾ OTP ಕಳುಹಿಸಿ',
    'login.verifyOtp': 'OTP ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಪ್ರವೇಶಿಸಿ',
    'status.offline': 'ಆಫ್‌ಲೈನ್ ಮೋಡ್ (ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿತ)',
    'status.online': 'ಆನ್‌ಲೈನ್',
    'status.restricted': 'ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ',
    'status.pendingApproval': 'ಅನುಮೋದನೆ ಬಾಕಿ ಇದೆ',
    'common.printPdf': 'ಮುದ್ರಣ / PDF ಡೌನ್‌ಲೋಡ್',
    'common.exportCsv': 'CSV ರಫ್ತು',
    'common.exportExcel': 'Excel ರಫ್ತು',
    'common.printA4': 'A4 ಮುದ್ರಣ',
    'common.signOut': 'ಹೊರಬನ್ನಿ (Sign Out)',
    'reports.title': 'ಅಧಿಕೃತ ವರದಿಗಳು ಮತ್ತು ದಾಖಲೆ ಕೇಂದ್ರ',
    'reports.subtitle': 'ಸರ್ವರ್-ಪರಿಶೀಲಿತ ವರದಿಗಳು, PDF/Excel/CSV ರಫ್ತು ಮತ್ತು A4 ಮುದ್ರಣ',
    'reports.ownerGroup': 'ಡೈರಿ ಮತ್ತು ವ್ಯಾಪಾರ ಕಾರ್ಯಕ್ಷಮತೆ',
    'reports.staffGroup': 'ಸಿಬ್ಬಂದಿ ಮತ್ತು ಕೇಂದ್ರ ಕಾರ್ಯಾಚರಣೆ',
    'reports.farmerDocsGroup': 'ರೈತರ ವಿವರಣೆ ಪತ್ರಗಳು ಮತ್ತು ದಾಖಲೆಗಳು',
    'reports.dateFrom': 'ಪ್ರಾರಂಭ ದಿನಾಂಕ',
    'reports.dateTo': 'ಅಂತಿಮ ದಿನಾಂಕ',
    'reports.centerScope': 'ಅಧಿಕೃತ ಕೇಂದ್ರ ವ್ಯಾಪ್ತಿ',
    'reports.allAuthorized': 'ಎಲ್ಲಾ ಅಧಿಕೃತ ಕೇಂದ್ರಗಳು',
    'reports.granularityDaily': 'ದೈನಂದಿನ',
    'reports.granularityMonthly': 'ಮಾಸಿಕ',
    'reports.granularityYearly': 'ವಾರ್ಷಿಕ',
    'reports.selectFarmer': 'ರೈತರನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    'reports.noRecords': 'ಆಯ್ದ ಅವಧಿ ಮತ್ತು ಕೇಂದ್ರಕ್ಕೆ ಸರ್ವರ್-ಪರಿಶೀಲಿತ ದಾಖಲೆಗಳಿಲ್ಲ.',
    'reports.mixedUnitNotice': 'ಕೆಜಿ (KG) ಮತ್ತು ಲೀಟರ್ (L) ಅಳತೆಗಳನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ತೋರಿಸಲಾಗಿದೆ.',
    'reports.privacyNotice': 'ಗೌಪ್ಯತೆ ನೀತಿಯಂತೆ ಆಧಾರ್, ಪ್ಯಾನ್ ಮತ್ತು ಪೂರ್ಣ ಬ್ಯಾಂಕ್ ಸಂಖ್ಯೆಗಳನ್ನು ಮರೆಮಾಡಲಾಗಿದೆ.',
    'reports.previewPrint': 'A4 ಪೂರ್ವವೀಕ್ಷಣೆ ಮತ್ತು ಮುದ್ರಣ',
    'reports.generating': 'ಅಧಿಕೃತ ದಾಖಲೆ ಸಿದ್ಧವಾಗುತ್ತಿದೆ...',
    'reports.exportedOk': 'ವರದಿ ಯಶಸ್ವಿಯಾಗಿ ಸಿದ್ಧವಾಗಿದೆ.',
    'reports.r.dailyCollection': 'ದೈನಂದಿನ ಹಾಲು ಸಂಗ್ರಹಣೆ',
    'reports.r.shiftSummary': 'ಬೆಳಗ್ಗೆ / ಸಂಜೆ ಪಾಳಿ ಸಾರಾಂಶ',
    'reports.r.periodCollection': 'ಮಾಸಿಕ / ವಾರ್ಷಿಕ ಸಂಗ್ರಹಣೆ ವರದಿ',
    'reports.r.centerPerformance': 'ಕೇಂದ್ರವಾರು ಕಾರ್ಯಕ್ಷಮತೆ',
    'reports.r.farmerCollection': 'ರೈತವಾರು ಹಾಲು ಸಂಗ್ರಹಣೆ',
    'reports.r.profitLoss': 'ಡೈರಿ ಆದಾಯ, ವೆಚ್ಚ ಮತ್ತು ಲಾಭ-ನಷ್ಟ',
    'reports.r.billingObligations': 'ಬಿಲ್ ಸ್ಥಿತಿ ಮತ್ತು ರೈತ ಪಾವತಿ ಬಾಧ್ಯತೆ',
    'reports.r.cashBankBook': 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಪುಸ್ತಕ',
    'reports.r.outstandingBalance': 'ರೈತರ ಬಾಕಿ ಉಳಿಕೆ ವರದಿ',
    'reports.r.advances': 'ಮುಂಗಡ ಮತ್ತು ವಸೂಲಾತಿ ವರದಿ',
    'reports.r.annualBonus': 'ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿತರಣೆ',
    'reports.r.milkSalesDispatch': 'ಚಿಲ್ಲರೆ ಮಾರಾಟ ಮತ್ತು ಬಲ್ಕ್ ರವಾನೆ',
    'reports.r.feedInventory': 'ಪಶು ಆಹಾರ ದಾಸ್ತಾನು ಮತ್ತು ಮೌಲ್ಯ',
    'reports.r.staffActivity': 'ಸಿಬ್ಬಂದಿ ಕಾರ್ಯಾಚರಣೆ ವರದಿ',
    'reports.r.deviceHealth': 'ಸಾಧನ ಸ್ಥಿತಿ ಮತ್ತು ಸಿಂಕ್ ವರದಿ',
    'reports.r.pendingApprovals': 'ಬಾಕಿ ಅನುಮೋದನೆಗಳ ಪಟ್ಟಿ',
    'reports.r.auditHistory': 'ವ್ಯವಸ್ಥೆಯ ಆಡಿಟ್ ಇತಿಹಾಸ',
    'reports.r.rateCharts': 'ದರ ಪಟ್ಟಿ ಮತ್ತು ಆವೃತ್ತಿಗಳು',
    'reports.r.registrationDirectory': 'ರೈತರ ನೋಂದಣಿ ಮತ್ತು ಅನುಮೋದನೆ ಪಟ್ಟಿ',
    'doc.ACCOUNT_STATEMENT': 'ರೈತರ ಖಾತೆ ವಿವರಣೆ ಪತ್ರ',
    'doc.MILK_COLLECTION': 'ಹಾಲು ಸಂಗ್ರಹಣೆ ವಿವರಣೆ ಪತ್ರ',
    'doc.MONTHLY_BILL': 'ಮಾಸಿಕ ಹಾಲಿನ ಬಿಲ್',
    'doc.PAYMENT_RECEIPT': 'ಪಾವತಿ ರಸೀದಿ (ವೋಚರ್)',
    'doc.ADVANCE_STATEMENT': 'ಮುಂಗಡ ವಿವರಣೆ ಪತ್ರ',
    'doc.ADVANCE_RECOVERY': 'ಮುಂಗಡ ವಸೂಲಾತಿ ವಿವರಣೆ ಪತ್ರ',
    'doc.ANNUAL_BONUS': 'ವಾರ್ಷಿಕ ಬೋನಸ್ ವಿವರಣೆ ಪತ್ರ',
    'doc.OUTSTANDING_BALANCE': 'ಬಾಕಿ ಉಳಿಕೆ ವಿವರಣೆ ಪತ್ರ',
    'unit.KG': 'ಕೆಜಿ (KG)',
    'unit.LITERS': 'ಲೀಟರ್ (L)',
    'status.PAID': 'ಪಾವತಿಸಲಾಗಿದೆ',
    'status.UNPAID': 'ಪಾವತಿ ಬಾಕಿ',
    'status.PARTIALLY_PAID': 'ಭಾಗಶಃ ಪಾವತಿ',
    'status.PENDING': 'ಬಾಕಿ ಇದೆ',
    'status.PENDING_APPROVAL': 'ಅನುಮೋದನೆ ಬಾಕಿ',
    'status.APPROVED': 'ಅನುಮೋದಿತ',
    'status.REJECTED': 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
    'status.CANCELLED': 'ರದ್ದುಗೊಂಡಿದೆ',
    'status.COMPLETED': 'ಪೂರ್ಣಗೊಂಡಿದೆ',
    'calib.title': 'EKOMILK ಕ್ಯಾಲಿಬ್ರೇಶನ್ ಮತ್ತು ಕೀಪ್ಯಾಡ್ ನಿಯಂತ್ರಣ',
    'calib.subtitle': 'ಎನ್‌ಕ್ರಿಪ್ಟ್ ಸರ್ವರ್ ವಾಲ್ಟ್ ಪಾಸ್‌ಕೋಡ್, ಡಿವೈಸ್-ಬೌಂಡ್ BLE ಟಿಕೆಟ್ ಮತ್ತು ಆಡಿಟ್ ದಾಖಲೆಯೊಂದಿಗೆ ಸುರಕ್ಷಿತ ಸ್ವಯಂಚಾಲಿತ ಕ್ಯಾಲಿಬ್ರೇಶನ್.',
    'calib.autoHeading': 'ಸ್ವಯಂಚಾಲಿತ ಕ್ಯಾಲಿಬ್ರೇಶನ್ ಸೆಟಪ್',
    'calib.diagnosticsHeading': 'ಡಯಾಗ್ನೋಸ್ಟಿಕ್ಸ್ / ತಜ್ಞ ಪರಿಕರಗಳು (ಐಚ್ಛಿಕ)',
    'calib.keypadHeading': 'ESP32 BLE ಕೀಪ್ಯಾಡ್ ನಿಯಂತ್ರಣಗಳು',
    'calib.devModeHeading': 'ಡೆವಲಪರ್ ಮೋಡ್ ದೃಢೀಕರಣ',
    'calib.passcodesHeading': 'ಯಂತ್ರ ಪಾಸ್‌ಕೋಡ್‌ಗಳು (ಎನ್‌ಕ್ರಿಪ್ಟ್)',
    'calib.adjustHeading': 'ಮ್ಯಾನುಯಲ್ ಬಾಕಿ ಹೊಂದಾಣಿಕೆ ದಾಖಲೆ',
    'calib.auditHeading': 'ಯಂತ್ರ ಕ್ಯಾಲಿಬ್ರೇಶನ್ ಮತ್ತು ಕೀಪ್ಯಾಡ್ ಆಡಿಟ್ ಇತಿಹಾಸ',
    'status.SETTLED': 'ತೀರುವಳಿ ಆಗಿದೆ',
    'status.ACTIVE': 'ಸಕ್ರಿಯ',
    'status.INACTIVE': 'ನಿಷ್ಕ್ರಿಯ',
    'status.ON_LEAVE': 'ರಜೆಯಲ್ಲಿದೆ',
    'status.TERMINATED': 'ಸೇವೆ ಮುಕ್ತಾಯ',
    'status.DRAFT': 'ಕರಡು',
    'status.UNDER_REVIEW': 'ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ',
    'status.FINALIZED': 'ಅಂತಿಮಗೊಂಡಿದೆ',
    'status.PRESENT': 'ಹಾಜರು',
    'status.ABSENT': 'ಗೈರು',
    'status.HALF_DAY': 'ಅರ್ಧ ದಿನ',
    'status.OPEN': 'ತೆರೆದಿದೆ',
    'status.CLOSED': 'ಮುಚ್ಚಿದೆ',
  },
}

const BCP47_BY_LANG: Record<SupportedLanguage, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
}

export function formatAdminCurrency(amount: number, lang: SupportedLanguage): string {
  const n = Number.isFinite(amount) ? amount : 0
  const formatted = new Intl.NumberFormat(BCP47_BY_LANG[lang] || 'en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)
  return n < 0 ? `-₹${formatted.replace(/^-/, '')}` : `₹${formatted}`
}

export function formatAdminNumber(value: number, lang: SupportedLanguage, decimals = 2): string {
  const n = Number.isFinite(value) ? value : 0
  return new Intl.NumberFormat(BCP47_BY_LANG[lang] || 'en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n)
}

export function formatAdminDate(raw: string | Date | null | undefined, lang: SupportedLanguage): string {
  if (!raw) return '—'
  const d = raw instanceof Date ? raw : new Date(String(raw).length === 10 ? `${raw}T00:00:00+05:30` : raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return new Intl.DateTimeFormat(BCP47_BY_LANG[lang] || 'en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d)
}

export function formatAdminDateTime(raw: string | Date | null | undefined, lang: SupportedLanguage): string {
  if (!raw) return '—'
  const d = raw instanceof Date ? raw : new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return new Intl.DateTimeFormat(BCP47_BY_LANG[lang] || 'en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d)
}

export function translateAdminStatus(rawStatus: string | null | undefined, lang: SupportedLanguage): string {
  const upper = String(rawStatus || '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (!upper) return '—'
  const key = `status.${upper}`
  return DAIRY_ADMIN_TRANSLATIONS[lang]?.[key] || DAIRY_ADMIN_TRANSLATIONS.en[key] || upper.replace(/_/g, ' ')
}

const TRANSLATIONS = DAIRY_ADMIN_TRANSLATIONS

interface I18nContextValue {
  lang: SupportedLanguage
  setLang: (next: SupportedLanguage) => void
  t: (key: string, fallback?: string) => string
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined)

function getInitialLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'mr' || saved === 'en' || saved === 'kn') return saved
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
  const btnClass = (active: boolean) =>
    `px-2 py-1 rounded-lg transition-colors cursor-pointer ${
      active
        ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
        : 'text-[#4B6358] hover:text-[#1C2C25]'
    }`

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#DDE9DC] bg-[#F7F5EB] p-0.5 text-[11px] font-bold ${className}`}
      role="group"
      aria-label="Language selection"
    >
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')} className={btnClass(lang === 'en')}>
        EN
      </button>
      <button type="button" aria-pressed={lang === 'mr'} onClick={() => setLang('mr')} className={btnClass(lang === 'mr')}>
        मराठी
      </button>
      <button type="button" aria-pressed={lang === 'kn'} onClick={() => setLang('kn')} className={btnClass(lang === 'kn')}>
        ಕನ್ನಡ
      </button>
    </div>
  )
}
