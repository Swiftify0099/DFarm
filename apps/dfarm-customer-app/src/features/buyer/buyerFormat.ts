import type { BuyerCatalogItem, BuyerSellerOrderRecord } from './buyerApi';

export function formatRupees(amount: number | null | undefined, showDecimalsIfNeeded = true): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return 'Rate N/A';
  }
  const num = Number(amount);
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  if (!showDecimalsIfNeeded || Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return `₹${Math.round(rounded)}`;
  }
  return `₹${rounded.toFixed(2)}`;
}

export function formatOrderDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const day = d.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[d.getMonth()] || '';
  const year = d.getFullYear();
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${day} ${month} ${year} • ${hours}:${mins} ${ampm}`;
}

export function formatPackUnit(packSize: string | null | undefined, unit: string | null | undefined): string {
  if (packSize && packSize.trim()) {
    const cleaned = packSize.trim();
    if (/^1\s*l$/i.test(cleaned)) return '1 Ltr';
    return cleaned;
  }
  if (!unit) return '';
  const u = unit.toUpperCase();
  if (u === 'LITRE' || u === 'LITER' || u === 'L') return '1 Ltr';
  if (u === 'KG') return '1 kg';
  if (u === 'ML') return 'ml';
  if (u === 'G' || u === 'GM') return 'g';
  return unit.charAt(0) + unit.slice(1).toLowerCase();
}

export type BuyerOrderFilterTab = 'ALL' | 'ONGOING' | 'DELIVERED' | 'CANCELLED';

export const ONGOING_ORDER_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'PACKED',
  'READY',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
]);

export const CANCELLED_ORDER_STATUSES = new Set(['CANCELLED', 'REJECTED', 'FAILED']);

export function matchesOrderFilter(orderStatus: string, filter: BuyerOrderFilterTab): boolean {
  const s = String(orderStatus || '').toUpperCase();
  if (filter === 'ALL') return true;
  if (filter === 'ONGOING') return ONGOING_ORDER_STATUSES.has(s);
  if (filter === 'DELIVERED') return s === 'DELIVERED';
  if (filter === 'CANCELLED') return CANCELLED_ORDER_STATUSES.has(s);
  return true;
}

export function formatOrderStatusLabel(status: string): string {
  const s = String(status || '').toUpperCase();
  switch (s) {
    case 'PENDING_PAYMENT':
      return 'Pending Payment';
    case 'PLACED':
      return 'Placed';
    case 'ACCEPTED':
      return 'Accepted';
    case 'PREPARING':
      return 'Preparing';
    case 'PACKED':
      return 'Packed';
    case 'READY':
      return 'Ready';
    case 'READY_FOR_DISPATCH':
      return 'Ready for Dispatch';
    case 'DISPATCHED':
      return 'Dispatched';
    case 'OUT_FOR_DELIVERY':
      return 'Out for Delivery';
    case 'DELIVERED':
      return 'Delivered';
    case 'CANCELLED':
      return 'Cancelled';
    case 'REJECTED':
      return 'Rejected';
    case 'FAILED':
      return 'Failed';
    default:
      return s
        .split('_')
        .filter(Boolean)
        .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
        .join(' ');
  }
}

export function formatPaymentStatusLabel(status: string): string {
  const s = String(status || '').toUpperCase();
  switch (s) {
    case 'COD_PENDING':
      return 'COD Pending';
    case 'COD_COLLECTED':
      return 'COD Collected';
    case 'PENDING':
      return 'Payment Pending';
    case 'AUTHORIZED':
      return 'Authorized';
    case 'PAID':
      return 'Paid';
    case 'FAILED':
      return 'Payment Failed';
    case 'REFUND_PENDING':
      return 'Refund Pending';
    case 'PARTIALLY_REFUNDED':
      return 'Partially Refunded';
    case 'REFUNDED':
      return 'Refunded';
    default:
      return s
        .split('_')
        .filter(Boolean)
        .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
        .join(' ');
  }
}

export function hasRealTrackingData(order: Pick<BuyerSellerOrderRecord, 'timeline' | 'deliveryAssigneeName' | 'orderStatus'>): boolean {
  const hasAssignee = Boolean(order.deliveryAssigneeName && order.deliveryAssigneeName.trim().length > 0);
  const hasMeaningfulTimeline = Array.isArray(order.timeline) && order.timeline.length > 0;
  const activeStatus = ONGOING_ORDER_STATUSES.has(String(order.orderStatus || '').toUpperCase());
  return activeStatus && (hasAssignee || hasMeaningfulTimeline);
}

export function countOrderItems(order: Pick<BuyerSellerOrderRecord, 'items'>): number {
  return (order.items || []).reduce((sum, item) => sum + Math.max(0, Number(item.quantity || 0)), 0);
}

export function isMilkProductVisible(item: BuyerCatalogItem): boolean {
  return item.ownershipType === 'DAIRY_MILK';
}

export function splitSearchItemsBySeller(items: readonly BuyerCatalogItem[]): {
  dairyMilk: BuyerCatalogItem[];
  dairyStore: BuyerCatalogItem[];
  centralStore: BuyerCatalogItem[];
} {
  const dairyMilk: BuyerCatalogItem[] = [];
  const dairyStore: BuyerCatalogItem[] = [];
  const centralStore: BuyerCatalogItem[] = [];
  for (const item of items) {
    if (item.ownershipType === 'DAIRY_MILK') dairyMilk.push(item);
    else if (item.ownershipType === 'DAIRY_STORE') dairyStore.push(item);
    else centralStore.push(item);
  }
  return { dairyMilk, dairyStore, centralStore };
}

export function getStockBadgeInfo(item: Pick<BuyerCatalogItem, 'isAvailable' | 'isLowStock' | 'availabilityStatus'>): {
  label: string;
  tone: 'inStock' | 'lowStock' | 'outOfStock';
} {
  if (!item.isAvailable) {
    return {
      label: item.availabilityStatus === 'OUT_OF_STOCK' ? 'Out of Stock' : 'Unavailable',
      tone: 'outOfStock',
    };
  }
  if (item.isLowStock) {
    return { label: 'Low Stock', tone: 'lowStock' };
  }
  return { label: 'In Stock', tone: 'inStock' };
}

export function getAddressDisplayTitle(label: string, customLabel: string | null | undefined, isDefault: boolean): string {
  if (label === 'OTHER' && customLabel?.trim()) return customLabel.trim();
  if (isDefault && label === 'HOME') return 'Current Address';
  if (label === 'HOME') return 'Home';
  if (label === 'WORK') return 'Office';
  return 'Other';
}

export function getAddressShortTag(label: string, customLabel: string | null | undefined): string {
  if (label === 'OTHER' && customLabel?.trim()) return customLabel.trim();
  if (label === 'HOME') return 'Home';
  if (label === 'WORK') return 'Office';
  return 'Other';
}
