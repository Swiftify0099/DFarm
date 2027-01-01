import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import {
  CustomerLedgerEntry,
  CustomerKhataSummary,
} from '../../types/ledger';
import { normalizeLedgerEntry } from '../../utils/normalizers';
import { useAuth } from '../auth/useAuth';

export { normalizeLedgerEntry };

export function useLedger(params?: { page?: number; pageSize?: number }) {
  const { session } = useAuth();
  const boundedParams = {
    page: 1,
    pageSize: 30,
    ...params,
  };

  const ledgerEntriesQuery = useQuery({
    queryKey: ['ledger', 'entries', session?.dairyId, session?.customerId, boundedParams],
    queryFn: async (): Promise<CustomerLedgerEntry[]> => {
      const response = await apiClient.get<any>('/ledger/entries', {
        params: boundedParams,
      });
      const list = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data?.data?.items)
        ? response.data.data.items
        : [];
      const normalized: CustomerLedgerEntry[] = list.map(normalizeLedgerEntry);
      return normalized;
    },
    staleTime: 30000,
  });

  const khataSummaryQuery = useQuery({
    queryKey: ['ledger', 'summary', session?.dairyId, session?.customerId],
    queryFn: async (): Promise<CustomerKhataSummary> => {
      const response = await apiClient.get<any>('/ledger/summary');
      const raw = response.data?.data || response.data || {};
      const totalDeductions = Number(raw.totalDeductions ?? 0);
      const totalFeedDebits =
        raw.totalFeedDebits !== undefined
          ? Number(raw.totalFeedDebits)
          : 0;
      const totalOtherDeductions =
        raw.totalOtherDeductions !== undefined
          ? Number(raw.totalOtherDeductions)
          : Math.max(0, Number((totalDeductions - totalFeedDebits).toFixed(2)));
      return {
        customerId: String(raw.customerId || ''),
        currentBalance: Number(raw.currentBalance ?? raw.balance ?? 0),
        totalMilkEarnings: Number(raw.totalMilkEarnings ?? raw.totalEarnings ?? 0),
        totalDeductions,
        totalFeedDebits,
        totalOtherDeductions,
        totalAdvances: Number(raw.totalAdvances ?? 0),
        totalPayouts: Number(raw.totalPayouts ?? 0),
        totalDairyMilkDebits: Number(raw.totalDairyMilkDebits ?? 0),
        lastUpdated: String(raw.lastUpdated || new Date().toISOString()),
      };
    },
    staleTime: 30000,
  });

  return {
    entries: ledgerEntriesQuery.data || [],
    isLoadingEntries: ledgerEntriesQuery.isLoading,
    isRefetching: ledgerEntriesQuery.isRefetching || khataSummaryQuery.isRefetching,
    isErrorEntries: ledgerEntriesQuery.isError,
    isErrorSummary: khataSummaryQuery.isError,
    summaryError: khataSummaryQuery.error,
    summary: khataSummaryQuery.data,
    isLoadingSummary: khataSummaryQuery.isLoading,
    refetch: async () => {
      await Promise.all([ledgerEntriesQuery.refetch(), khataSummaryQuery.refetch()]);
    },
  };
}
