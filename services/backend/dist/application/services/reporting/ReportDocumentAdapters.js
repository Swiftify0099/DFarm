import { formatReportCurrency, formatReportNumber, maskPhoneNumber, tr, trStatus, } from './ReportLocalization.js';
function round2(n) {
    return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}
function round3(n) {
    return Math.round((Number(n || 0) + Number.EPSILON) * 1000) / 1000;
}
function ref(prefix, ctx) {
    return `DF-${prefix}-${ctx.generatedAtIso.slice(0, 10).replace(/-/g, '')}`;
}
export function adaptCollectionsToDocument(ctx, summary, rows) {
    const L = ctx.locale;
    return {
        documentType: 'COLLECTIONS_REGISTER',
        title: tr(L, 'rpt_DAILY_COLLECTION'),
        referenceNumber: ref('COL', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: tr(L, 'colQuantityLiters'), value: `${formatReportNumber(summary.totalLiters, L, 3)} ${tr(L, 'unitLiters')}` },
            { label: tr(L, 'colQuantityKg'), value: `${formatReportNumber(summary.totalKg, L, 3)} ${tr(L, 'unitKg')}` },
            { label: tr(L, 'colAmount'), value: formatReportCurrency(summary.totalAmount, L), tone: 'good' },
            { label: `${tr(L, 'colFat')} / ${tr(L, 'colSnf')}`, value: `${formatReportNumber(summary.averageFat, L, 1)}% / ${formatReportNumber(summary.averageSnf, L, 1)}%` },
        ],
        sheets: [
            {
                name: 'Collections Register',
                title: tr(L, 'rpt_DAILY_COLLECTION'),
                columns: [
                    { key: 'date', header: tr(L, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'shift', header: tr(L, 'colShift'), type: 'string', widthRatio: 0.8 },
                    { key: 'farmerCode', header: tr(L, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'customerName', header: tr(L, 'colFarmerName'), type: 'string', widthRatio: 1.4 },
                    { key: 'milkCategory', header: tr(L, 'colCategory'), type: 'string', widthRatio: 0.8 },
                    { key: 'qtyLiters', header: tr(L, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 0.9 },
                    { key: 'qtyKg', header: tr(L, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 0.9 },
                    { key: 'fatPercentage', header: tr(L, 'colFat'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'snfPercentage', header: tr(L, 'colSnf'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'ratePerUnit', header: tr(L, 'colRate'), type: 'currency', widthRatio: 0.9 },
                    { key: 'totalAmount', header: tr(L, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 0.9 },
                ],
                rows: rows.map((r) => {
                    const unit = String(r.measurementUnit || '').toUpperCase();
                    return {
                        date: r.date,
                        shift: trStatus(L, r.shift),
                        farmerCode: r.farmerCode || '—',
                        customerName: r.customerName || '—',
                        milkCategory: trStatus(L, r.milkCategory),
                        qtyLiters: unit === 'LITERS' ? round3(r.quantity) : null,
                        qtyKg: unit === 'KG' ? round3(r.quantity) : null,
                        fatPercentage: r.fatPercentage,
                        snfPercentage: r.snfPercentage,
                        ratePerUnit: round2(r.ratePerUnit),
                        totalAmount: round2(r.totalAmount),
                        status: trStatus(L, r.status),
                    };
                }),
                totalsRow: {
                    date: '',
                    shift: tr(L, 'totalsRowLabel'),
                    farmerCode: `${summary.totalRecords}`,
                    customerName: '',
                    milkCategory: '',
                    qtyLiters: round3(summary.totalLiters),
                    qtyKg: round3(summary.totalKg),
                    fatPercentage: round2(summary.averageFat),
                    snfPercentage: round2(summary.averageSnf),
                    ratePerUnit: '',
                    totalAmount: round2(summary.totalAmount),
                    status: summary.unknownUnitCount > 0 ? `${summary.unknownUnitCount} unknown unit excluded` : '',
                },
            },
        ],
        notes: [tr(L, 'mixedUnitNote')],
    };
}
export function adaptProfitLossToDocument(ctx, pnl) {
    const L = ctx.locale;
    const rows = [
        {
            section: 'Revenue',
            metric: 'Dairy Milk Sales Revenue (POS + RFID)',
            quantityInfo: `${formatReportNumber(pnl.revenue.milkSalesLiters || 0, L, 2)} ${tr(L, 'unitLiters')}`,
            amount: round2(pnl.revenue.milkSalesRevenue || 0),
            notes: `${pnl.revenue.milkSaleCount || 0} sales`,
        },
        {
            section: 'Revenue',
            metric: 'Bulk Plant Dispatch Revenue',
            quantityInfo: `${formatReportNumber(pnl.revenue.bulkDispatchLiters || 0, L, 2)} ${tr(L, 'unitLiters')}`,
            amount: round2(pnl.revenue.bulkDispatchRevenue || 0),
            notes: `${pnl.revenue.bulkDispatchCount || 0} dispatches`,
        },
        {
            section: 'Revenue',
            metric: 'Feed Net Sales Revenue',
            quantityInfo: `Gross ₹${Number(pnl.revenue.feedGrossSalesRevenue || 0).toFixed(2)}`,
            amount: round2(pnl.revenue.feedNetSalesRevenue || 0),
            notes: `Returns ₹${Number(pnl.revenue.feedReturnsAmount || 0).toFixed(2)}`,
        },
        {
            section: 'Revenue',
            metric: 'Total Operating Revenue',
            quantityInfo: '',
            amount: round2(pnl.revenue.totalOperatingRevenue || 0),
            notes: '',
        },
        {
            section: 'Direct Cost',
            metric: 'Milk Procurement Obligation',
            quantityInfo: `${formatReportNumber(pnl.directCosts.milkProcurementLitersOnly || 0, L, 2)} L | ${formatReportNumber(pnl.directCosts.milkProcurementKgOnly || 0, L, 2)} KG`,
            amount: round2(pnl.directCosts.milkProcurementCost || 0),
            notes: `${pnl.directCosts.milkCollectionCount || 0} collections`,
        },
        {
            section: 'Direct Cost',
            metric: 'Feed COGS (Weighted Avg Cost)',
            quantityInfo: '',
            amount: round2(pnl.directCosts.feedCogs || 0),
            notes: pnl.directCosts.feedCostBasisComplete ? 'WAC Complete' : 'WAC Incomplete',
        },
        {
            section: 'Direct Cost',
            metric: 'Annual Bonus Allocation',
            quantityInfo: '',
            amount: round2(pnl.directCosts.annualBonusExpense || 0),
            notes: '',
        },
        {
            section: 'Gross Margin',
            metric: 'Gross Profit',
            quantityInfo: '',
            amount: round2(pnl.grossProfit || 0),
            notes: '',
        },
        {
            section: 'Operating Expenses',
            metric: 'Total Operating Expenses',
            quantityInfo: '',
            amount: round2(pnl.operatingExpenses.totalOperatingExpenses || 0),
            notes: `${pnl.operatingExpenses.expenseCount || 0} posted vouchers`,
        },
        {
            section: 'Net Result',
            metric: 'Net Operating Profit / (Loss)',
            quantityInfo: '',
            amount: round2(pnl.netProfitLoss || 0),
            notes: `Completeness: ${pnl.completenessStatus}`,
        },
        {
            section: 'Balance Sheet Only',
            metric: 'Farmer Payouts Settled',
            quantityInfo: '',
            amount: round2(pnl.settlements.farmerPayoutsSettled || 0),
            notes: pnl.settlements.note || '',
        },
    ];
    return {
        documentType: 'DAIRY_PROFIT_LOSS',
        title: tr(L, 'rpt_PROFIT_LOSS'),
        referenceNumber: ref('PNL', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'portrait',
        kpis: [
            { label: 'Operating Revenue', value: formatReportCurrency(pnl.revenue.totalOperatingRevenue || 0, L) },
            { label: 'Direct Costs', value: formatReportCurrency(pnl.directCosts.totalDirectCosts || 0, L) },
            { label: 'Operating Expenses', value: formatReportCurrency(pnl.operatingExpenses.totalOperatingExpenses || 0, L) },
            {
                label: 'Net Result',
                value: formatReportCurrency(pnl.netProfitLoss || 0, L),
                tone: pnl.netProfitLoss >= 0 ? 'good' : 'bad',
            },
        ],
        sheets: [
            {
                name: 'Profit & Loss',
                title: tr(L, 'rpt_PROFIT_LOSS'),
                columns: [
                    { key: 'section', header: tr(L, 'colType'), type: 'string', widthRatio: 1.0 },
                    { key: 'metric', header: tr(L, 'colDescription'), type: 'string', widthRatio: 2.0 },
                    { key: 'quantityInfo', header: tr(L, 'colQuantity'), type: 'string', widthRatio: 1.2 },
                    { key: 'amount', header: tr(L, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                    { key: 'notes', header: tr(L, 'colStatus'), type: 'string', widthRatio: 1.6 },
                ],
                rows,
            },
        ],
        notes: [...(pnl.incompleteReasons || []), tr(L, 'mixedUnitNote')],
    };
}
export function adaptAdvancesToDocument(ctx, report) {
    const L = ctx.locale;
    const rows = (report.activeAdvances || []).map((a) => ({
        advanceNumber: a.advanceNumber,
        advanceDate: a.advanceDate,
        farmerCode: a.farmerCode || '—',
        customerName: a.customerName || '—',
        centerName: a.centerName || 'Main',
        principalAmount: round2(a.principalAmount),
        totalRecoveredAmount: round2(a.totalRecoveredAmount),
        outstandingAmount: round2(a.outstandingAmount),
        status: trStatus(L, a.status),
    }));
    return {
        documentType: 'ADVANCES_REGISTER',
        title: tr(L, 'rpt_ADVANCES'),
        referenceNumber: ref('ADV', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: tr(L, 'colPrincipal'), value: formatReportCurrency(report.summary?.totalDisbursedPrincipal || 0, L) },
            { label: tr(L, 'colRecovered'), value: formatReportCurrency(report.summary?.totalRecovered || 0, L), tone: 'good' },
            { label: tr(L, 'colOutstanding'), value: formatReportCurrency(report.summary?.totalActiveOutstanding || 0, L), tone: 'warn' },
        ],
        sheets: [
            {
                name: 'Advances',
                title: tr(L, 'rpt_ADVANCES'),
                columns: [
                    { key: 'advanceNumber', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.1 },
                    { key: 'advanceDate', header: tr(L, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'farmerCode', header: tr(L, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'customerName', header: tr(L, 'colFarmerName'), type: 'string', widthRatio: 1.4 },
                    { key: 'centerName', header: tr(L, 'colCenter'), type: 'string', widthRatio: 1.1 },
                    { key: 'principalAmount', header: tr(L, 'colPrincipal'), type: 'currency', widthRatio: 1.0 },
                    { key: 'totalRecoveredAmount', header: tr(L, 'colRecovered'), type: 'currency', widthRatio: 1.0 },
                    { key: 'outstandingAmount', header: tr(L, 'colOutstanding'), type: 'currency', widthRatio: 1.0 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 1.0 },
                ],
                rows,
                totalsRow: {
                    advanceNumber: tr(L, 'totalsRowLabel'),
                    advanceDate: '',
                    farmerCode: `${rows.length}`,
                    customerName: '',
                    centerName: '',
                    principalAmount: round2(rows.reduce((s, r) => s + r.principalAmount, 0)),
                    totalRecoveredAmount: round2(rows.reduce((s, r) => s + r.totalRecoveredAmount, 0)),
                    outstandingAmount: round2(rows.reduce((s, r) => s + r.outstandingAmount, 0)),
                    status: '',
                },
            },
        ],
    };
}
export function adaptBonusToDocument(ctx, report) {
    const L = ctx.locale;
    const rows = (report.schemes || []).map((s) => ({
        schemeCode: s.schemeCode,
        name: s.name,
        financialYear: s.financialYear,
        startDate: s.startDate,
        endDate: s.endDate,
        model: s.calculationModel,
        eligibleFarmersCount: Number(s.eligibleFarmersCount || 0),
        totalEstimatedPayout: round2(s.totalEstimatedPayout || 0),
        totalPostedAmount: round2(s.totalPostedAmount || 0),
        status: trStatus(L, s.status),
    }));
    return {
        documentType: 'ANNUAL_BONUS_REPORT',
        title: tr(L, 'rpt_ANNUAL_BONUS'),
        referenceNumber: ref('BON', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: tr(L, 'rpt_ANNUAL_BONUS'), value: String(rows.length) },
            { label: tr(L, 'colAmount'), value: formatReportCurrency(rows.reduce((a, r) => a + r.totalEstimatedPayout, 0), L) },
            { label: trStatus(L, 'POSTED'), value: formatReportCurrency(rows.reduce((a, r) => a + r.totalPostedAmount, 0), L), tone: 'good' },
        ],
        sheets: [
            {
                name: 'Bonus Schemes',
                title: tr(L, 'rpt_ANNUAL_BONUS'),
                columns: [
                    { key: 'schemeCode', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.0 },
                    { key: 'name', header: tr(L, 'colDescription'), type: 'string', widthRatio: 1.6 },
                    { key: 'financialYear', header: tr(L, 'periodLabel'), type: 'string', widthRatio: 0.9 },
                    { key: 'startDate', header: 'Start', type: 'date', widthRatio: 0.9 },
                    { key: 'endDate', header: 'End', type: 'date', widthRatio: 0.9 },
                    { key: 'eligibleFarmersCount', header: tr(L, 'farmerLabel'), type: 'number', widthRatio: 0.8 },
                    { key: 'totalEstimatedPayout', header: 'Estimated (₹)', type: 'currency', widthRatio: 1.1 },
                    { key: 'totalPostedAmount', header: 'Posted (₹)', type: 'currency', widthRatio: 1.1 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 0.9 },
                ],
                rows,
                totalsRow: {
                    schemeCode: tr(L, 'totalsRowLabel'),
                    name: `${rows.length}`,
                    financialYear: '',
                    startDate: '',
                    endDate: '',
                    eligibleFarmersCount: rows.reduce((a, r) => a + r.eligibleFarmersCount, 0),
                    totalEstimatedPayout: round2(rows.reduce((a, r) => a + r.totalEstimatedPayout, 0)),
                    totalPostedAmount: round2(rows.reduce((a, r) => a + r.totalPostedAmount, 0)),
                    status: '',
                },
            },
        ],
    };
}
export function adaptMilkSalesToDocument(ctx, summary, retailSales, bulkDispatches) {
    const L = ctx.locale;
    const retailRows = retailSales.map((s) => ({
        code: s.saleCode,
        date: s.businessDate,
        buyer: s.buyerName,
        category: trStatus(L, s.milkCategory),
        mode: s.paymentMode,
        liters: round2(Number(s.quantityLiters || 0) - Number(s.returnedQuantityLiters || 0)),
        netAmount: round2(Number(s.netAmount || 0)),
        status: trStatus(L, s.status),
    }));
    const bulkRows = bulkDispatches.map((d) => ({
        challanNumber: d.challanNumber,
        dispatchDate: d.dispatchDate,
        buyer: d.buyerName || '—',
        category: trStatus(L, d.milkCategory),
        dispatchedLiters: round2(Number(d.dispatchedQuantityLiters || 0)),
        acceptedLiters: round2(Number(d.acceptedQuantityLiters ?? d.dispatchedQuantityLiters ?? 0)),
        netReceivable: round2(Number(d.netReceivableAmount || 0)),
        settledAmount: round2(Number(d.settledAmount || 0)),
        status: trStatus(L, d.status),
    }));
    return {
        documentType: 'MILK_SALES_AND_DISPATCH',
        title: tr(L, 'rpt_DISPATCH'),
        referenceNumber: ref('DISP', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: 'Retail Net', value: formatReportCurrency(summary.retailNetRevenue || 0, L) },
            { label: 'Bulk Receivable', value: formatReportCurrency(summary.bulkNetReceivable || 0, L) },
            { label: 'Bulk Settled', value: formatReportCurrency(summary.bulkSettled || 0, L), tone: 'good' },
            { label: 'Bulk Outstanding', value: formatReportCurrency(summary.bulkOutstanding || 0, L), tone: (summary.bulkOutstanding || 0) > 0 ? 'warn' : 'good' },
        ],
        sheets: [
            {
                name: 'Retail Milk Sales',
                title: 'Retail POS Milk Sales',
                columns: [
                    { key: 'code', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.1 },
                    { key: 'date', header: tr(L, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'buyer', header: tr(L, 'colBuyer'), type: 'string', widthRatio: 1.5 },
                    { key: 'category', header: tr(L, 'colCategory'), type: 'string', widthRatio: 0.9 },
                    { key: 'mode', header: tr(L, 'colMode'), type: 'string', widthRatio: 1.0 },
                    { key: 'liters', header: tr(L, 'colQuantityLiters'), type: 'quantity', decimals: 2, widthRatio: 1.0 },
                    { key: 'netAmount', header: tr(L, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 1.0 },
                ],
                rows: retailRows,
                totalsRow: {
                    code: tr(L, 'totalsRowLabel'),
                    date: '',
                    buyer: `${retailRows.length} sales`,
                    category: '',
                    mode: '',
                    liters: round2(retailRows.reduce((a, r) => a + r.liters, 0)),
                    netAmount: round2(retailRows.reduce((a, r) => a + r.netAmount, 0)),
                    status: '',
                },
            },
            {
                name: 'Bulk Dispatches',
                title: 'Bulk Plant Tanker Dispatches',
                columns: [
                    { key: 'challanNumber', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.1 },
                    { key: 'dispatchDate', header: tr(L, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'buyer', header: tr(L, 'colBuyer'), type: 'string', widthRatio: 1.5 },
                    { key: 'category', header: tr(L, 'colCategory'), type: 'string', widthRatio: 0.8 },
                    { key: 'dispatchedLiters', header: 'Dispatched (L)', type: 'quantity', decimals: 2, widthRatio: 1.0 },
                    { key: 'acceptedLiters', header: 'Accepted (L)', type: 'quantity', decimals: 2, widthRatio: 1.0 },
                    { key: 'netReceivable', header: 'Receivable (₹)', type: 'currency', widthRatio: 1.1 },
                    { key: 'settledAmount', header: tr(L, 'colPaidAmount'), type: 'currency', widthRatio: 1.0 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 1.0 },
                ],
                rows: bulkRows,
                totalsRow: {
                    challanNumber: tr(L, 'totalsRowLabel'),
                    dispatchDate: '',
                    buyer: `${bulkRows.length} dispatches`,
                    category: '',
                    dispatchedLiters: round2(bulkRows.reduce((a, r) => a + r.dispatchedLiters, 0)),
                    acceptedLiters: round2(bulkRows.reduce((a, r) => a + r.acceptedLiters, 0)),
                    netReceivable: round2(bulkRows.reduce((a, r) => a + r.netReceivable, 0)),
                    settledAmount: round2(bulkRows.reduce((a, r) => a + r.settledAmount, 0)),
                    status: '',
                },
            },
        ],
    };
}
export function adaptCashBankToDocument(ctx, summary, entries) {
    const L = ctx.locale;
    const rows = entries.map((e) => ({
        entryDate: e.entryDate,
        source: e.source,
        paymentChannel: e.paymentChannel,
        direction: trStatus(L, e.direction),
        amount: round2(Number(e.amount || 0)),
        counterparty: e.counterparty || '—',
        description: e.description || '',
        paymentReference: e.paymentReference || '—',
    }));
    return {
        documentType: 'CASH_BANK_BOOK',
        title: tr(L, 'rpt_CASH_BANK_BOOK'),
        referenceNumber: ref('CBK', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: trStatus(L, 'INFLOW'), value: formatReportCurrency(summary.totalInflow || 0, L), tone: 'good' },
            { label: trStatus(L, 'OUTFLOW'), value: formatReportCurrency(summary.totalOutflow || 0, L), tone: 'warn' },
            { label: tr(L, 'colBalance'), value: formatReportCurrency(summary.netBalance || 0, L) },
            { label: 'Cash / Bank', value: `${formatReportCurrency(summary.cashBalance || 0, L)} | ${formatReportCurrency(summary.bankAndOnlineBalance || 0, L)}` },
        ],
        sheets: [
            {
                name: 'Cash & Bank Register',
                title: tr(L, 'rpt_CASH_BANK_BOOK'),
                columns: [
                    { key: 'entryDate', header: tr(L, 'colDate'), type: 'date', widthRatio: 0.9 },
                    { key: 'source', header: 'Module', type: 'string', widthRatio: 1.1 },
                    { key: 'paymentChannel', header: tr(L, 'colChannel'), type: 'string', widthRatio: 0.9 },
                    { key: 'direction', header: tr(L, 'colType'), type: 'string', widthRatio: 0.8 },
                    { key: 'amount', header: tr(L, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                    { key: 'counterparty', header: tr(L, 'colBuyer'), type: 'string', widthRatio: 1.3 },
                    { key: 'description', header: tr(L, 'colDescription'), type: 'string', widthRatio: 1.8 },
                    { key: 'paymentReference', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.0 },
                ],
                rows,
            },
        ],
    };
}
export function adaptOutstandingToDocument(ctx, summary, items) {
    const L = ctx.locale;
    const rows = items.map((i) => ({
        farmerCode: i.farmerCode || '—',
        fullName: i.fullName,
        phoneMask: maskPhoneNumber(i.phoneNumber),
        centerName: i.centerName || 'Main',
        ledgerBalance: round2(i.ledgerBalance),
        activeAdvanceOutstanding: round2(i.activeAdvanceOutstanding),
        unpaidBillsAmount: round2(i.unpaidBillsAmount),
    }));
    return {
        documentType: 'FARMER_OUTSTANDING',
        title: tr(L, 'rpt_OUTSTANDING_BALANCE'),
        referenceNumber: ref('OUT', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: 'Dairy Payables', value: formatReportCurrency(summary.totalDairyPayablesToFarmers || 0, L), tone: 'good' },
            { label: 'Farmer Debtors', value: formatReportCurrency(summary.totalFarmerReceivablesFromDebtors || 0, L), tone: 'warn' },
            { label: tr(L, 'colOutstanding'), value: formatReportCurrency(summary.totalActiveAdvances || 0, L) },
            { label: tr(L, 'colRemainingDue'), value: formatReportCurrency(summary.totalUnpaidBills || 0, L) },
        ],
        sheets: [
            {
                name: 'Farmer Balances',
                title: tr(L, 'rpt_OUTSTANDING_BALANCE'),
                columns: [
                    { key: 'farmerCode', header: tr(L, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'fullName', header: tr(L, 'colFarmerName'), type: 'string', widthRatio: 1.5 },
                    { key: 'phoneMask', header: tr(L, 'colChannel'), type: 'string', widthRatio: 1.0 },
                    { key: 'centerName', header: tr(L, 'colCenter'), type: 'string', widthRatio: 1.1 },
                    { key: 'ledgerBalance', header: tr(L, 'colBalance'), type: 'currency', widthRatio: 1.1 },
                    { key: 'activeAdvanceOutstanding', header: tr(L, 'colOutstanding'), type: 'currency', widthRatio: 1.1 },
                    { key: 'unpaidBillsAmount', header: tr(L, 'colRemainingDue'), type: 'currency', widthRatio: 1.1 },
                ],
                rows,
            },
        ],
        notes: [tr(L, 'privacyNote')],
    };
}
export function adaptFeedToDocument(ctx, summary, inventory, sales) {
    const L = ctx.locale;
    const invRows = inventory.map((p) => ({
        code: p.code || '—',
        name: p.name,
        currentStock: round3(Number(p.currentStock || 0)),
        weightedAvgCost: round2(Number(p.weightedAvgCost || 0)),
        sellingPrice: round2(Number(p.sellingPrice || 0)),
        stockValueAtCost: round2(Number(p.currentStock || 0) * Number(p.weightedAvgCost || 0)),
    }));
    const saleRows = sales.map((s) => ({
        saleNumber: s.sale_number || '—',
        date: s.created_at ? new Date(s.created_at).toISOString() : '',
        farmer: `${s.full_name || ''} (${s.farmer_code || '—'})`,
        product: s.product_name || 'Feed Item',
        quantity: round3(Number(s.quantity || 0)),
        unit: s.unit || 'BAG',
        totalAmount: round2(Number(s.total_amount || 0)),
        paymentMode: s.payment_channel || s.payment_mode || 'CASH',
    }));
    return {
        documentType: 'FEED_INVENTORY_AND_SALES',
        title: tr(L, 'rpt_FEED_INVENTORY'),
        referenceNumber: ref('FEED', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: 'Net Sales', value: formatReportCurrency(summary?.netSalesRevenue || 0, L) },
            { label: 'COGS (WAC)', value: formatReportCurrency(summary?.totalCogs || 0, L) },
            { label: tr(L, 'colValue'), value: formatReportCurrency(invRows.reduce((s, r) => s + r.stockValueAtCost, 0), L) },
        ],
        sheets: [
            {
                name: 'Inventory Valuation',
                title: 'Feed Stock & Weighted Average Cost Valuation',
                columns: [
                    { key: 'code', header: tr(L, 'colFarmerCode'), type: 'string', widthRatio: 0.9 },
                    { key: 'name', header: tr(L, 'colProduct'), type: 'string', widthRatio: 1.7 },
                    { key: 'currentStock', header: tr(L, 'colStock'), type: 'quantity', decimals: 2, widthRatio: 1.0 },
                    { key: 'weightedAvgCost', header: 'WAC Cost (₹)', type: 'currency', widthRatio: 1.1 },
                    { key: 'sellingPrice', header: 'Sell Rate (₹)', type: 'currency', widthRatio: 1.1 },
                    { key: 'stockValueAtCost', header: tr(L, 'colValue'), type: 'currency', widthRatio: 1.2 },
                ],
                rows: invRows,
                totalsRow: {
                    code: tr(L, 'totalsRowLabel'),
                    name: `${invRows.length} items`,
                    currentStock: round3(invRows.reduce((s, r) => s + r.currentStock, 0)),
                    weightedAvgCost: '',
                    sellingPrice: '',
                    stockValueAtCost: round2(invRows.reduce((s, r) => s + r.stockValueAtCost, 0)),
                },
            },
            {
                name: 'Feed Sales',
                title: 'Feed Sales Transactions',
                columns: [
                    { key: 'saleNumber', header: tr(L, 'colReference'), type: 'string', widthRatio: 1.1 },
                    { key: 'date', header: tr(L, 'colDate'), type: 'date', widthRatio: 0.9 },
                    { key: 'farmer', header: tr(L, 'colFarmerName'), type: 'string', widthRatio: 1.5 },
                    { key: 'product', header: tr(L, 'colProduct'), type: 'string', widthRatio: 1.4 },
                    { key: 'quantity', header: tr(L, 'colQuantity'), type: 'quantity', decimals: 2, widthRatio: 0.8 },
                    { key: 'unit', header: tr(L, 'colUnit'), type: 'string', widthRatio: 0.7 },
                    { key: 'paymentMode', header: tr(L, 'colMode'), type: 'string', widthRatio: 0.9 },
                    { key: 'totalAmount', header: tr(L, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                ],
                rows: saleRows,
            },
        ],
    };
}
export function adaptStaffActivityToDocument(ctx, operatorCollections, recentAuditEvents) {
    const L = ctx.locale;
    return {
        documentType: 'STAFF_ACTIVITY',
        title: tr(L, 'rpt_STAFF_ACTIVITY'),
        referenceNumber: ref('STF', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: tr(L, 'colOperator'), value: String(operatorCollections.length) },
            { label: tr(L, 'colAction'), value: String(recentAuditEvents.length) },
        ],
        sheets: [
            {
                name: 'Operator Activity',
                title: 'Operator Collection Summary',
                columns: [
                    { key: 'staffName', header: tr(L, 'colOperator'), type: 'string', widthRatio: 1.8 },
                    { key: 'collectionCount', header: 'Tx Count', type: 'number', widthRatio: 0.9 },
                    { key: 'totalLiters', header: tr(L, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.1 },
                    { key: 'totalKg', header: tr(L, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.1 },
                ],
                rows: operatorCollections.map((o) => ({
                    staffName: o.staff_name,
                    collectionCount: Number(o.collection_count || 0),
                    totalLiters: round3(Number(o.total_liters_only ?? o.total_liters ?? 0)),
                    totalKg: round3(Number(o.total_kg_only ?? 0)),
                })),
            },
            {
                name: 'Audit Log Events',
                title: 'Recent Operational Audit Events',
                columns: [
                    { key: 'date', header: tr(L, 'colDate'), type: 'date', widthRatio: 0.9 },
                    { key: 'userName', header: tr(L, 'colOperator'), type: 'string', widthRatio: 1.4 },
                    { key: 'action', header: tr(L, 'colAction'), type: 'string', widthRatio: 1.4 },
                    { key: 'entityType', header: tr(L, 'colType'), type: 'string', widthRatio: 1.1 },
                ],
                rows: recentAuditEvents.map((e) => ({
                    date: e.created_at ? new Date(e.created_at).toISOString() : '',
                    userName: e.user_name || 'System',
                    action: e.action,
                    entityType: e.entity_type,
                })),
            },
        ],
        notes: [tr(L, 'mixedUnitNote')],
    };
}
export function adaptDeviceHealthToDocument(ctx, devices, syncConflicts) {
    const L = ctx.locale;
    return {
        documentType: 'DEVICE_HEALTH',
        title: tr(L, 'rpt_DEVICE_HEALTH'),
        referenceNumber: ref('DEV', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: L,
        orientation: 'landscape',
        kpis: [
            { label: tr(L, 'colDevice'), value: String(devices.length) },
            { label: trStatus(L, 'ACTIVE'), value: String(devices.filter((d) => d.status === 'ACTIVE').length), tone: 'good' },
            { label: 'Sync Conflicts', value: String(syncConflicts.filter((c) => !c.resolved_by).length), tone: 'warn' },
        ],
        sheets: [
            {
                name: 'Devices Health',
                title: tr(L, 'rpt_DEVICE_HEALTH'),
                columns: [
                    { key: 'deviceIdentifier', header: tr(L, 'colDevice'), type: 'string', widthRatio: 1.4 },
                    { key: 'deviceType', header: tr(L, 'colType'), type: 'string', widthRatio: 1.2 },
                    { key: 'centerName', header: tr(L, 'colCenter'), type: 'string', widthRatio: 1.2 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 0.9 },
                    { key: 'lastSync', header: tr(L, 'colLastSync'), type: 'date', widthRatio: 1.0 },
                    { key: 'clientAppVersion', header: tr(L, 'colVersion'), type: 'string', widthRatio: 0.8 },
                ],
                rows: devices.map((d) => ({
                    deviceIdentifier: d.device_identifier,
                    deviceType: d.device_type,
                    centerName: d.center_name || 'Main',
                    status: trStatus(L, d.status),
                    lastSync: d.last_upstream_sync_at || d.last_seen_at || '',
                    clientAppVersion: d.client_app_version || '—',
                })),
            },
            {
                name: 'Sync Conflicts',
                title: 'Synchronization Conflict Queue',
                columns: [
                    { key: 'recordedAt', header: tr(L, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'entityType', header: tr(L, 'colType'), type: 'string', widthRatio: 1.2 },
                    { key: 'conflictReason', header: tr(L, 'colDescription'), type: 'string', widthRatio: 2.0 },
                    { key: 'status', header: tr(L, 'colStatus'), type: 'string', widthRatio: 0.9 },
                ],
                rows: syncConflicts.map((c) => ({
                    recordedAt: c.recorded_at ? new Date(c.recorded_at).toISOString() : '',
                    entityType: c.entity_type,
                    conflictReason: c.conflict_reason,
                    status: c.resolved_by ? trStatus(L, 'COMPLETED') : trStatus(L, 'PENDING'),
                })),
            },
        ],
    };
}
//# sourceMappingURL=ReportDocumentAdapters.js.map