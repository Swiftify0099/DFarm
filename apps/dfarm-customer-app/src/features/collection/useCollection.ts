import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import {
  MilkCollectionRecord,
  MonthlyMilkSummary,
} from '../../types/collection';
import { normalizeMilkCollectionRecord } from '../../utils/normalizers';
import { useAuth } from '../auth/useAuth';
import { formatLocalizedMonthYear } from '../i18n/formatters';
import { useCustomerLanguageStore } from '../i18n/useCustomerLanguage';

export { normalizeMilkCollectionRecord };

export interface CollectionFilterParams {
  startDate?: string;
  endDate?: string;
  shift?: 'ALL' | 'MORNING' | 'EVENING';
  animalType?: 'ALL' | 'COW' | 'BUFFALO';
  page?: number;
  pageSize?: number;
}

export function useCollection(filters?: CollectionFilterParams) {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const page = filters?.page ?? 1;
  const pageSize = filters?.pageSize ?? 200;

  const queryParams: Record<string, string | number> = {
    page,
    pageSize,
    limit: pageSize,
  };
  if (filters?.startDate) queryParams.startDate = filters.startDate;
  if (filters?.endDate) queryParams.endDate = filters.endDate;
  if (filters?.shift && filters.shift !== 'ALL') queryParams.shift = filters.shift;
  if (filters?.animalType && filters.animalType !== 'ALL') {
    queryParams.animalType = filters.animalType;
    queryParams.milkCategory = filters.animalType;
  }

  const collectionListQuery = useQuery({
    queryKey: ['collection', 'list', session?.dairyId, session?.customerId, queryParams],
    queryFn: async (): Promise<MilkCollectionRecord[]> => {
      const response = await apiClient.get<any>(
        '/collection/history',
        { params: queryParams }
      );
      const list = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data?.data?.items)
        ? response.data.data.items
        : [];
      let normalized: MilkCollectionRecord[] = list.map(normalizeMilkCollectionRecord);
      if (filters?.shift && filters.shift !== 'ALL') {
        normalized = normalized.filter((item) => item.shift === filters.shift);
      }
      if (filters?.animalType && filters.animalType !== 'ALL') {
        normalized = normalized.filter((item) => item.animalType === filters.animalType);
      }
      return normalized;
    },
    staleTime: 30000,
  });

  const monthlySummaryQuery = useQuery({
    queryKey: ['collection', 'monthly-summary', session?.dairyId, session?.customerId],
    queryFn: async (): Promise<MonthlyMilkSummary> => {
      const response = await apiClient.get<any>(
        '/collection/summary/monthly'
      );
      const raw = response.data?.data || response.data || {};
      const activeLocale = useCustomerLanguageStore.getState().locale;
      return {
        monthYear: String(
          raw.monthYear || formatLocalizedMonthYear(new Date(), activeLocale)
        ),
        totalLiters: Number(raw.totalLiters ?? 0),
        cowLiters: Number(raw.cowLiters ?? 0),
        buffaloLiters: Number(raw.buffaloLiters ?? 0),
        avgFat: Number(raw.avgFat ?? 0),
        avgSnf: Number(raw.avgSnf ?? 0),
        totalAmount: Number(raw.totalAmount ?? 0),
        transactionCount: Number(raw.transactionCount ?? 0),
      };
    },
    staleTime: 60000,
  });

  const refetchAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['collection', 'list', session?.dairyId, session?.customerId] }),
      queryClient.invalidateQueries({ queryKey: ['collection', 'monthly-summary', session?.dairyId, session?.customerId] }),
    ]);
  };

  return {
    collections: collectionListQuery.data || [],
    isLoadingCollections: collectionListQuery.isLoading,
    isRefetchingCollections: collectionListQuery.isRefetching,
    isErrorCollections: collectionListQuery.isError,
    collectionsError: collectionListQuery.error,
    refetchCollections: collectionListQuery.refetch,
    monthlySummary: monthlySummaryQuery.data,
    isLoadingSummary: monthlySummaryQuery.isLoading,
    isErrorSummary: monthlySummaryQuery.isError,
    refetchSummary: monthlySummaryQuery.refetch,
    refetchAll,
  };
}
