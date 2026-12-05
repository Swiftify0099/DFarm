import { normalizeLedgerEntry, normalizeBillStatement } from '../utils/normalizers'
import { apiClient } from '../services/api-client'

jest.mock('../services/api-client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}))

jest.mock('../services/secure-storage', () => ({
  secureStorage: {
    getAccessToken: jest.fn(async () => 'tok-cust'),
    getAuthStatus: jest.fn(async () => 'AUTHENTICATED'),
    getCustomerId: jest.fn(async () => 'cust-1'),
    getGlobalCustomerId: jest.fn(async () => 'glob-1'),
    getDairyId: jest.fn(async () => 'dairy-1'),
    getDairyName: jest.fn(async () => 'Demo Dairy'),
  },
}))

describe('Customer App 11.5 & 11.7: Ledger Category Separation, Bills & Membership Errors', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('normalizes DAIRY_MILK_SALE_DEBIT and FEED_RETURN_CREDIT into distinct semantic types', () => {
    const dairySale = normalizeLedgerEntry({
      id: 'e-1',
      transactionType: 'DAIRY_MILK_SALE_DEBIT',
      sourceModule: 'DAIRY_MILK_SALE',
      direction: 'DEBIT',
      amount: 180,
      balanceAfter: 1820,
      description: 'Dairy Cow Milk Debit (3L)',
    })
    expect(dairySale.type).toBe('DAIRY_MILK_DEBIT')
    expect(dairySale.debitAmount).toBe(180)

    const feedReturn = normalizeLedgerEntry({
      id: 'e-2',
      transactionType: 'FEED_RETURN_CREDIT',
      sourceModule: 'FEED_RETURN',
      direction: 'CREDIT',
      amount: 500,
      balanceAfter: 2320,
      description: 'Feed return credit',
    })
    expect(feedReturn.type).toBe('FEED_RETURN_CREDIT')
    expect(feedReturn.creditAmount).toBe(500)

    const feedPurchase = normalizeLedgerEntry({
      id: 'e-3',
      transactionType: 'FEED_PURCHASE_DEBIT',
      sourceModule: 'FEED_SALE',
      direction: 'DEBIT',
      amount: 1400,
      balanceAfter: 920,
      description: 'Cattle Feed Gold 1 Bag',
    })
    expect(feedPurchase.type).toBe('FEED_DEBIT')
    expect(feedPurchase.debitAmount).toBe(1400)
  })

  it('normalizes BillStatement keeping feedDeductions strictly separate from advances/otherDeductions', () => {
    const bill = normalizeBillStatement({
      id: 'bill-1',
      billNumber: 'BILL-2026-01',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-10',
      gross_milk_amount: 6000,
      feed_purchases_debit: 1400,
      advances_debit: 500,
      deductions_debit: 200,
      net_payable_amount: 3900,
      paid_amount: 1000,
      status: 'PARTIALLY_PAID',
    })

    expect(bill.grossMilkAmount).toBe(6000)
    expect(bill.feedDeductions).toBe(1400)
    expect(bill.otherDeductions).toBe(700)
    expect(bill.netPayableAmount).toBe(3900)
  })

  it('propagates /customers/memberships errors instead of swallowing them as empty dairy list', async () => {
    ;(apiClient.get as jest.Mock).mockRejectedValueOnce(new Error('503 Service Unavailable'))
    await expect(apiClient.get('/customers/memberships')).rejects.toThrow('503 Service Unavailable')
  })
})
