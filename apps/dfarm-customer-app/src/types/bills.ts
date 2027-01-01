import { z } from 'zod';

export const BillItemSchema = z.object({
  id: z.string(),
  itemType: z.string(),
  itemDate: z.string(),
  shiftType: z.string().nullable().optional(),
  milkCategory: z.string().nullable().optional(),
  quantity: z.number(),
  measurementUnit: z.string().default('KG'),
  fatPercentage: z.number().nullable().optional(),
  snfPercentage: z.number().nullable().optional(),
  clrDensity: z.number().nullable().optional(),
  ratePerUnit: z.number().nullable().optional(),
  amount: z.number(),
  direction: z.enum(['CREDIT', 'DEBIT']),
  description: z.string().nullable().optional(),
});
export type BillItem = z.infer<typeof BillItemSchema>;

export const BillStatementSchema = z.object({
  billId: z.string().uuid(),
  billNumber: z.string(),
  cycleStartDate: z.string(), // YYYY-MM-DD
  cycleEndDate: z.string(), // YYYY-MM-DD
  cycleLabel: z.string(), // e.g. "Cycle 31 (01 Nov - 10 Nov 2026)"
  openingBalance: z.number().optional(),
  totalLiters: z.number(),
  grossMilkAmount: z.number(),
  feedPurchasesDebit: z.number().optional(),
  feedRepaymentCredits: z.number().optional(),
  feedReturnCredits: z.number().optional(),
  feedNetDebit: z.number().optional(),
  feedDeductions: z.number(),
  advanceInstallmentDebit: z.number().optional(),
  otherDeductions: z.number(),
  settledPayoutsAmount: z.number().optional(),
  pendingPayoutReservations: z.number().optional(),
  closingBalance: z.number().optional(),
  netPayableAmount: z.number(),
  amountDueToDairy: z.number().optional(),
  isNegativeBalance: z.boolean().optional(),
  amountPaid: z.number().default(0),
  remainingPayable: z.number().default(0),
  billStatus: z.string().default('GENERATED'),
  paymentStatus: z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']).default('UNPAID'),
  status: z.enum(['PENDING', 'APPROVED', 'DISBURSED', 'CANCELLED', 'PARTIALLY_PAID', 'GENERATED']),
  disbursedDate: z.string().optional(),
  paymentMode: z.string().optional(), // "NEFT" | "Direct Bank Transfer" | "Cash"
  utrNumber: z.string().optional(),
  lastPaymentReference: z.string().optional(),
  pdfUrl: z.string().optional(),
  items: z.array(BillItemSchema).optional(),
});
export type BillStatement = z.infer<typeof BillStatementSchema>;
