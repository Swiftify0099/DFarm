import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { BuyerProductCard } from '../../components/buyer/BuyerProductCard';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi, type BuyerCatalogItem } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

type StoreFilter = 'ALL' | 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';

export default function BuyerExploreScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ store?: string; category?: string }>();
  const { session } = useAuth();

  const [query, setQuery] = useState('');
  const [storeFilter, setStoreFilter] = useState<StoreFilter>(
    (['ALL', 'DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE'].includes(String(params.store || '').toUpperCase())
      ? String(params.store).toUpperCase()
      : 'ALL') as StoreFilter
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(params.category || 'ALL');
  const [milkFilter, setMilkFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [notice, setNotice] = useState<string | null>(null);

  const items = useBuyerCartStore((s) => s.items);
  const addItem = useBuyerCartStore((s) => s.addItem);
  const setQuantity = useBuyerCartStore((s) => s.setQuantity);

  const homeQuery = useQuery({
    queryKey: ['buyerCatalogHome', session?.dairyId],
    queryFn: () => buyerApi.getHomeCatalog(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const searchQuery = useQuery({
    queryKey: ['buyerCatalogSearch', session?.dairyId, query, storeFilter, categoryFilter, milkFilter],
    queryFn: () =>
      buyerApi.searchCatalog({
        q: query,
        store: storeFilter,
        category: categoryFilter,
        milkCategory: storeFilter === 'DAIRY_MILK' ? milkFilter : 'ALL',
      }),
    enabled: Boolean(session?.token),
  });

  const hasOwnShop = homeQuery.data?.dairy.hasOwnShop === true;
  const categories = homeQuery.data?.categories || [];

  const getQtyInCart = (product: BuyerCatalogItem) =>
    items.find((i) => i.key === `${product.ownershipType}:${product.id.toLowerCase()}`)?.quantity || 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Explore Store</Text>
        <TextInput
          style={styles.input}
          placeholder="Search milk, curd, paneer, ghee..."
          placeholderTextColor={DFARM_COLORS.muted}
          value={query}
          onChangeText={setQuery}
        />

        {/* Seller / Store Filter Chips — hides Dairy Store when hasOwnShop === false */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {[
            { key: 'ALL' as const, label: 'All Sellers' },
            { key: 'DAIRY_MILK' as const, label: 'Dairy Milk' },
            ...(hasOwnShop ? [{ key: 'DAIRY_STORE' as const, label: 'Dairy Store' }] : []),
            { key: 'DFARM_STORE' as const, label: 'DFarm Central Store' },
          ].map((chip) => (
            <Pressable
              key={chip.key}
              onPress={() => setStoreFilter(chip.key)}
              style={[styles.chip, storeFilter === chip.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, storeFilter === chip.key && styles.chipTextActive]}>
                {chip.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {storeFilter === 'DAIRY_MILK' ? (
          <View style={styles.chipRow}>
            {(['ALL', 'COW', 'BUFFALO'] as const).map((mc) => (
              <Pressable
                key={mc}
                onPress={() => setMilkFilter(mc)}
                style={[styles.subChip, milkFilter === mc && styles.subChipActive]}
              >
                <Text style={[styles.chipText, milkFilter === mc && styles.chipTextActive]}>
                  {mc === 'ALL' ? 'All Milk' : `${mc} Milk`}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : categories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Pressable
              onPress={() => setCategoryFilter('ALL')}
              style={[styles.subChip, categoryFilter === 'ALL' && styles.subChipActive]}
            >
              <Text style={[styles.chipText, categoryFilter === 'ALL' && styles.chipTextActive]}>All</Text>
            </Pressable>
            {categories.map((cat) => (
              <Pressable
                key={cat.slug}
                onPress={() => setCategoryFilter(cat.slug)}
                style={[styles.subChip, categoryFilter === cat.slug && styles.subChipActive]}
              >
                <Text style={[styles.chipText, categoryFilter === cat.slug && styles.chipTextActive]}>
                  {cat.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {notice ? (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{notice}</Text>
            <Pressable onPress={() => setNotice(null)}>
              <Text style={styles.noticeDismiss}>OK</Text>
            </Pressable>
          </View>
        ) : null}

        {searchQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
          </View>
        ) : searchQuery.isError ? (
          <ClayCard variant="inset" style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Search failed</Text>
            <Text style={styles.muted}>{(searchQuery.error as any)?.message || 'Network error.'}</Text>
            <ClayButton title="Retry" variant="primary" size="sm" onPress={() => searchQuery.refetch()} />
          </ClayCard>
        ) : (searchQuery.data?.items || []).length === 0 ? (
          <ClayCard variant="inset" style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No matching products found</Text>
            <Text style={styles.muted}>Try another keyword or switch seller filters.</Text>
          </ClayCard>
        ) : (
          <View style={styles.grid}>
            {(searchQuery.data?.items || []).map((product) => {
              const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
              const qty = getQtyInCart(product);
              return (
                <View key={key} style={styles.gridCell}>
                  <BuyerProductCard
                    product={product}
                    quantityInCart={qty}
                    onPress={() => router.push(`/(buyer)/product/${product.ownershipType}/${product.id}` as any)}
                    onAdd={() => {
                      const res = addItem(product, 1);
                      setNotice(res.ok ? null : res.message || null);
                    }}
                    onIncrement={() => {
                      const res = setQuantity(key, qty + 1);
                      setNotice(res.ok ? null : res.message || null);
                    }}
                    onDecrement={() => setQuantity(key, qty - 1)}
                  />
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  topBar: {
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  title: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.forest },
  input: {
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: DFARM_COLORS.ink,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  chipActive: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
    backgroundColor: DFARM_COLORS.paper,
  },
  subChipActive: { backgroundColor: DFARM_COLORS.evergreen, borderColor: DFARM_COLORS.evergreen },
  chipText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.ink },
  chipTextActive: { color: '#FFFFFF' },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  center: { paddingVertical: 40, alignItems: 'center' },
  noticeBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: '#FDECEA',
  },
  noticeText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.error, flex: 1 },
  noticeDismiss: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.error },
  emptyCard: { padding: 18, gap: 8, alignItems: 'center' },
  emptyTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridCell: { width: '48%' },
});
