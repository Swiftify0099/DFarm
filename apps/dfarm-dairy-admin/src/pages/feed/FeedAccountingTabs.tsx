import React from 'react'
import { ClayCard, ClayBadge, ClayButton, ClayTable, Column } from '@/components/ui'
import type {
  FeedPurchase,
  FeedSupplier,
  FeedCashLedgerEntry,
  CustomerFeedOutstandingRow,
  FeedReturnRecord,
} from '@/types'
import { PlusCircle, Wallet, ArrowDownCircle, ArrowUpCircle } from 'lucide-react'

interface FeedAccountingTabsProps {
  activeTab: string
  purchases: FeedPurchase[]
  suppliers: FeedSupplier[]
  cashLedger: {
    balances: { cashInHand: number; onlineBank: number; netBalance: number; totalInflow: number; totalOutflow: number }
    entries: FeedCashLedgerEntry[]
  }
  customerOutstanding: CustomerFeedOutstandingRow[]
  returns: FeedReturnRecord[]
  onOpenNewPurchase: () => void
  onOpenNewSupplier: () => void
  onOpenSupplierPayment: (supplier: FeedSupplier, purchaseId?: string, suggestedAmount?: number) => void
  onOpenCustomerRepayment: (cust?: CustomerFeedOutstandingRow) => void
  onOpenCashEntryModal: () => void
}

export const FeedAccountingTabs: React.FC<FeedAccountingTabsProps> = ({
  activeTab,
  purchases,
  suppliers,
  cashLedger,
  customerOutstanding,
  returns,
  onOpenNewPurchase,
  onOpenNewSupplier,
  onOpenSupplierPayment,
  onOpenCustomerRepayment,
  onOpenCashEntryModal,
}) => {
  if (activeTab === 'purchases') {
    const cols: Column<FeedPurchase>[] = [
      {
        key: 'invoice',
        header: 'Invoice / Date',
        render: (r) => (
          <div>
            <span className="font-mono font-bold text-xs text-[#211B18]">{r.supplierInvoiceNumber}</span>
            <p className="text-[10px] text-[#817A75]">{r.purchaseDate} • {r.centerName}</p>
          </div>
        ),
      },
      {
        key: 'supplier',
        header: 'Supplier',
        render: (r) => (
          <div>
            <span className="font-bold text-xs text-[#211B18]">{r.supplierName}</span>
            <p className="text-[10px] font-mono text-[#817A75]">{r.supplierCode}</p>
          </div>
        ),
      },
      {
        key: 'items',
        header: 'Items & Discount/Tax',
        render: (r) => (
          <div className="text-xs">
            <p className="font-medium text-[#211B18]">
              {r.items.map((it) => `${it.quantity}× ${it.productName} (@ ₹${it.unitCost})`).join(', ') || 'Feed Stock'}
            </p>
            <p className="text-[10px] text-[#817A75]">
              Tax: ₹{r.taxAmount.toFixed(2)} • Disc: ₹{r.discountAmount.toFixed(2)}
            </p>
          </div>
        ),
      },
      {
        key: 'totals',
        header: 'Total / Paid / Payable',
        render: (r) => (
          <div className="text-xs">
            <span className="font-bold text-[#211B18]">Total: ₹{r.totalAmount.toFixed(2)}</span>
            <p className="text-[10px] text-emerald-700 font-semibold">Paid: ₹{r.paidAmount.toFixed(2)}</p>
            {r.payableAmount > 0 && (
              <p className="text-[10px] text-red-700 font-bold">Due: ₹{r.payableAmount.toFixed(2)}</p>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Payment Status',
        render: (r) => (
          <div className="flex flex-col gap-1 items-start">
            <ClayBadge variant={r.paymentStatus === 'PAID' ? 'approved' : r.paymentStatus === 'PARTIALLY_PAID' ? 'warning' : 'rejected'}>
              {r.paymentStatus}
            </ClayBadge>
            {r.payableAmount > 0 && (
              <button
                onClick={() => {
                  const sup = suppliers.find((s) => s.id === r.supplierId)
                  if (sup) onOpenSupplierPayment(sup, r.id, r.payableAmount)
                }}
                className="text-[10px] font-bold text-[#FF6A00] hover:underline cursor-pointer"
              >
                Pay Balance →
              </button>
            )}
          </div>
        ),
      },
    ]
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <ClayButton variant="primary" size="sm" onClick={onOpenNewPurchase} leftIcon={<PlusCircle size={14} />}>
            Record Supplier Purchase
          </ClayButton>
        </div>
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable columns={cols} data={purchases} keyExtractor={(r) => r.id} emptyMessage="No procurement purchases recorded yet." />
        </ClayCard>
      </div>
    )
  }

  if (activeTab === 'suppliers') {
    const cols: Column<FeedSupplier>[] = [
      {
        key: 'name',
        header: 'Supplier Name / Code',
        render: (r) => (
          <div>
            <span className="font-bold text-xs text-[#211B18]">{r.name}</span>
            <p className="text-[10px] font-mono text-[#817A75]">{r.supplierCode} • {r.phoneNumber}</p>
          </div>
        ),
      },
      {
        key: 'stats',
        header: 'Invoices & Purchased',
        render: (r) => (
          <div className="text-xs">
            <span className="font-semibold text-[#211B18]">₹{r.totalPurchased.toFixed(2)}</span>
            <p className="text-[10px] text-[#817A75]">{r.purchaseCount} invoices • Paid: ₹{r.totalPaid.toFixed(2)}</p>
          </div>
        ),
      },
      {
        key: 'outstanding',
        header: 'Payable Balance',
        render: (r) => (
          <span className={`font-black text-xs ${r.outstandingBalance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            ₹{r.outstandingBalance.toFixed(2)}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        align: 'right',
        render: (r) =>
          r.outstandingBalance > 0 ? (
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={() => onOpenSupplierPayment(r, undefined, r.outstandingBalance)}
            >
              Pay Supplier
            </ClayButton>
          ) : (
            <ClayBadge variant="approved">SETTLED</ClayBadge>
          ),
      },
    ]
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <ClayButton variant="secondary" size="sm" onClick={onOpenNewSupplier} leftIcon={<PlusCircle size={14} />}>
            Add Feed Supplier
          </ClayButton>
        </div>
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable columns={cols} data={suppliers} keyExtractor={(r) => r.id} emptyMessage="No feed suppliers registered yet." />
        </ClayCard>
      </div>
    )
  }

  if (activeTab === 'repayments') {
    const cols: Column<CustomerFeedOutstandingRow>[] = [
      {
        key: 'farmer',
        header: 'Farmer',
        render: (r) => (
          <div>
            <span className="font-mono text-[10px] bg-[#FFE9DC] text-[#FF6A00] px-1.5 py-0.5 rounded font-bold mr-1.5">
              {r.farmerCode}
            </span>
            <span className="font-bold text-xs text-[#211B18]">{r.fullName}</span>
            <p className="text-[10px] text-[#817A75]">{r.village}</p>
          </div>
        ),
      },
      {
        key: 'purchased',
        header: 'Credit Feed Purchased',
        render: (r) => <span className="font-bold text-xs">₹{r.feedPurchasedOnCredit.toFixed(2)}</span>,
      },
      {
        key: 'credits',
        header: 'Direct Repaid / Returned',
        render: (r) => (
          <span className="text-xs text-emerald-700 font-semibold">
            ₹{r.feedRepaidDirect.toFixed(2)} / ₹{r.feedReturnedCredit.toFixed(2)}
          </span>
        ),
      },
      {
        key: 'net',
        header: 'Net Feed Exposure',
        render: (r) => (
          <span className={`font-black text-xs ${r.netFeedExposure > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            ₹{r.netFeedExposure.toFixed(2)}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Repay Directly',
        align: 'right',
        render: (r) => (
          <ClayButton variant="secondary" size="sm" onClick={() => onOpenCustomerRepayment(r)}>
            Record Repayment
          </ClayButton>
        ),
      },
    ]
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <ClayButton variant="primary" size="sm" onClick={() => onOpenCustomerRepayment()} leftIcon={<Wallet size={14} />}>
            Record Customer Feed Repayment
          </ClayButton>
        </div>
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable columns={cols} data={customerOutstanding} keyExtractor={(r) => r.customerId} emptyMessage="No customer feed credit balances found." />
        </ClayCard>
      </div>
    )
  }

  if (activeTab === 'cashLedger') {
    const cols: Column<FeedCashLedgerEntry>[] = [
      {
        key: 'occurredAt',
        header: 'Date',
        render: (r) => <span className="text-xs font-mono">{new Date(r.occurredAt).toLocaleString()}</span>,
      },
      {
        key: 'entryType',
        header: 'Entry Type',
        render: (r) => (
          <ClayBadge variant={r.direction === 'INFLOW' ? 'approved' : 'warning'}>{r.entryType}</ClayBadge>
        ),
      },
      {
        key: 'channel',
        header: 'Channel',
        render: (r) => <span className="font-bold text-xs">{r.paymentChannel}</span>,
      },
      {
        key: 'description',
        header: 'Description',
        render: (r) => <span className="text-xs text-[#211B18]">{r.description}</span>,
      },
      {
        key: 'amount',
        header: 'Amount',
        render: (r) => (
          <span className={`font-black text-xs inline-flex items-center gap-1 ${r.direction === 'INFLOW' ? 'text-emerald-700' : 'text-red-700'}`}>
            {r.direction === 'INFLOW' ? <ArrowDownCircle size={12} /> : <ArrowUpCircle size={12} />}
            {r.direction === 'INFLOW' ? '+' : '-'}₹{r.amount.toFixed(2)}
          </span>
        ),
      },
      {
        key: 'runningBalance',
        header: 'Running Balance',
        render: (r) => <span className="font-mono font-bold text-xs">₹{r.runningBalance.toFixed(2)}</span>,
      },
    ]
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <ClayCard className="!p-3">
            <span className="text-[#817A75] block">Separate Feed Cash-in-Hand</span>
            <span className="font-black text-lg text-emerald-700">₹{cashLedger.balances.cashInHand.toFixed(2)}</span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[#817A75] block">Feed Online / Bank Pool</span>
            <span className="font-black text-lg text-[#211B18]">₹{cashLedger.balances.onlineBank.toFixed(2)}</span>
          </ClayCard>
          <ClayCard className="!p-3 flex items-center justify-between">
            <div>
              <span className="text-[#817A75] block">Net Feed Treasury (Isolated from Milk)</span>
              <span className="font-black text-lg text-[#FF6A00]">₹{cashLedger.balances.netBalance.toFixed(2)}</span>
            </div>
            <ClayButton variant="secondary" size="sm" onClick={onOpenCashEntryModal}>
              Add Float / Expense
            </ClayButton>
          </ClayCard>
        </div>
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable columns={cols} data={cashLedger.entries} keyExtractor={(r) => r.id} emptyMessage="No feed cash or bank ledger entries recorded yet." />
        </ClayCard>
      </div>
    )
  }

  if (activeTab === 'returns') {
    const cols: Column<FeedReturnRecord>[] = [
      { key: 'invoice', header: 'Invoice', render: (r) => <span className="font-mono font-bold text-xs">{r.invoiceNumber}</span> },
      { key: 'customer', header: 'Farmer', render: (r) => <span className="font-bold text-xs">{r.customerName} ({r.customerCode})</span> },
      { key: 'product', header: 'Product', render: (r) => <span className="text-xs">{r.returnQuantity} {r.unit} × {r.productName}</span> },
      { key: 'condition', header: 'Stock Condition', render: (r) => <ClayBadge variant={r.stockCondition === 'SALEABLE' ? 'approved' : 'rejected'}>{r.stockCondition}</ClayBadge> },
      { key: 'refund', header: 'Refund Mode & Amt', render: (r) => <span className="font-bold text-xs text-red-700">₹{r.creditAmount.toFixed(2)} ({r.refundMode})</span> },
      { key: 'cogs', header: 'COGS Reversed', render: (r) => <span className="text-xs text-[#817A75]">₹{r.cogsReversed.toFixed(2)}</span> },
    ]
    return (
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable columns={cols} data={returns} keyExtractor={(r) => r.id} emptyMessage="No feed returns recorded yet." />
      </ClayCard>
    )
  }

  return null
}
