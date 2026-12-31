import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
  BuyerChevronRightIcon,
  BuyerFilterIcon,
  BuyerSearchIcon,
  BuyerStorefrontIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerProductCard } from '../../components/buyer/BuyerProductCard';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { DFarmCircularEmblem } from '../../components/buyer/BuyerSellerEmblem';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi, type BuyerCatalogItem } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { splitSearchItemsBySeller } from '../../features/buyer/buyerFormat';

type StoreFilter = 'ALL' | 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';

export default function BuyerExploreScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ store?: string; category?: string }>();
  const { session } = useAuth();

  const initialStoreRaw = String(params.store || '').toUpperCase();
  const initialStore: StoreFilter = ['ALL', 'DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE'].includes(
    initialStoreRaw
  )
    ? (initialStoreRaw as StoreFilter)
    : 'ALL';

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [storeFilter, setStoreFilter] = useState<StoreFilter>(initialStore);
  const [categoryFilter, setCategoryFilter] = useState<string>(params.category || 'ALL');
  const [milkFilter, setMilkFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const rawStore = String(params.store || '').toUpperCase();
    if (['ALL', 'DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE'].includes(rawStore)) {
      setStoreFilter(rawStore as StoreFilter);
    }
    if (params.category !== undefined) {
      setCategoryFilter(params.category || 'ALL');
    }
  }, [params.store, params.category]);

  const items = useBuyerCartStore((s) => s.items);
  const addItem = useBuyerCartStore((s) => s.addItem);
  const setQuantity = useBuyerCartStore((s) => s.setQuantity);

  const homeQuery = useQuery({
    queryKey: ['buyerCatalogHome', session?.dairyId],
    queryFn: () => buyerApi.getHomeCatalog(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const hasOwnShop = homeQuery.data?.dairy.hasOwnShop === true;
  const effectiveStoreFilter: StoreFilter =
    storeFilter === 'DAIRY_STORE' && homeQuery.data && !hasOwnShop ? 'ALL' : storeFilter;

  const searchQuery = useQuery({
    queryKey: [
      'buyerCatalogSearch',
      session?.dairyId,
      query,
      effectiveStoreFilter,
      categoryFilter,
      milkFilter,
    ],
    queryFn: () =>
      buyerApi.searchCatalog({
        q: query,
        store: effectiveStoreFilter,
        category: categoryFilter,
        milkCategory: effectiveStoreFilter === 'DAIRY_MILK' ? milkFilter : 'ALL',
      }),
    enabled: Boolean(session?.token),
  });

  const categories = homeQuery.data?.categories || [];
  const dairyName = homeQuery.data?.dairy.name || session?.dairyName || 'Your Dairy';

  const filteredItems = useMemo(() => {
    const raw = searchQuery.data?.items || [];
    if (!inStockOnly) return raw;
    return raw.filter((item) => item.isAvailable);
  }, [searchQuery.data?.items, inStockOnly]);

  const sections = useMemo(() => splitSearchItemsBySeller(filteredItems), [filteredItems]);

  const getQtyInCart = (product: BuyerCatalogItem) =>
    items.find((i) => i.key === `${product.ownershipType}:${product.id.toLowerCase()}`)?.quantity ||
    0;

  const handleAdd = (product: BuyerCatalogItem) => {
    const res = addItem(product, 1);
    setNotice(res.ok ? null : res.message || null);
  };

  const handleStep = (product: BuyerCatalogItem, delta: number) => {
    const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
    const res = setQuantity(key, getQtyInCart(product) + delta);
    setNotice(res.ok ? null : res.message || null);
  };

  const openProduct = (product: BuyerCatalogItem) => {
    router.push(`/(buyer)/product/${product.ownershipType}/${product.id}` as any);
  };

  const tabs: { key: StoreFilter; label: string }[] = [
    { key: 'ALL', label: 'All' },
    { key: 'DAIRY_MILK', label: 'Milk' },
    ...(hasOwnShop ? [{ key: 'DAIRY_STORE' as const, label: 'Dairy Store' }] : []),
    { key: 'DFARM_STORE', label: 'DFarm Store' },
  ];

  const activeFilterCount =
    (categoryFilter !== 'ALL' ? 1 : 0) +
    (milkFilter !== 'ALL' ? 1 : 0) +
    (inStockOnly ? 1 : 0);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <BuyerScreenHeader
        title="Products"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          <>
            <Pressable
              onPress={() => setSearchOpen((v) => !v)}
              hitSlop={8}
              style={[styles.headerIconBtn, searchOpen && styles.headerIconBtnActive]}
              accessibilityRole="button"
              accessibilityLabel="Search products"
            >
              <BuyerSearchIcon
                size={21}
                color={searchOpen ? BUYER_COLORS.forest : BUYER_COLORS.ink}
              />
            </Pressable>
            <Pressable
              onPress={() => setFilterOpen(true)}
              hitSlop={8}
              style={[styles.headerIconBtn, activeFilterCount > 0 && styles.headerIconBtnActive]}
              accessibilityRole="button"
              accessibilityLabel="Filter products"
            >
              <BuyerFilterIcon
                size={21}
                color={activeFilterCount > 0 ? BUYER_COLORS.forest : BUYER_COLORS.ink}
              />
              {activeFilterCount > 0 ? <View style={styles.filterDot} /> : null}
            </Pressable>
          </>
        }
      />

      {/* Expandable Search Input */}
      {searchOpen || query.length > 0 ? (
        <View style={styles.searchWrap}>
          <BuyerSearchIcon size={17} color={BUYER_COLORS.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search milk, curd, paneer, ghee, cheese…"
            placeholderTextColor={BUYER_COLORS.muted}
            value={query}
            onChangeText={setQuery}
            autoFocus={searchOpen && query.length === 0}
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Text style={styles.clearSearchText}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Store / Category Tabs */}
      <View style={styles.tabsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {tabs.map((tab) => {
            const active = effectiveStoreFilter === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  setStoreFilter(tab.key);
                  if (tab.key !== 'DAIRY_MILK') setMilkFilter('ALL');
                }}
                style={[styles.tabPill, active && styles.tabPillActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {categoryFilter !== 'ALL' ? (
          <View style={styles.activeCategoryRow}>
            <Pressable
              onPress={() => setCategoryFilter('ALL')}
              style={styles.activeCategoryChip}
              accessibilityRole="button"
              accessibilityLabel="Clear category filter"
            >
              <Text style={styles.activeCategoryText}>
                Category:{' '}
                {categories.find((c) => c.slug === categoryFilter)?.name || categoryFilter}
              </Text>
              <Text style={styles.activeCategoryClose}>×</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {notice ? (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{notice}</Text>
            <Pressable onPress={() => setNotice(null)} hitSlop={8}>
              <Text style={styles.noticeDismiss}>OK</Text>
            </Pressable>
          </View>
        ) : null}

        {searchQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
            <Text style={styles.muted}>Loading products…</Text>
          </View>
        ) : searchQuery.isError ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Unable to load products</Text>
            <Text style={styles.muted}>
              {(searchQuery.error as any)?.message || 'Network error. Please retry.'}
            </Text>
            <Pressable onPress={() => searchQuery.refetch()} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : filteredItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No matching products found</Text>
            <Text style={styles.muted}>
              Try another keyword or clear your seller and availability filters.
            </Text>
            {(query.length > 0 || activeFilterCount > 0) ? (
              <Pressable
                onPress={() => {
                  setQuery('');
                  setCategoryFilter('ALL');
                  setMilkFilter('ALL');
                  setInStockOnly(false);
                }}
                style={styles.retryBtn}
              >
                <Text style={styles.retryBtnText}>Clear Filters</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.sectionsWrap}>
            {/* 1. Dairy Store Identity Banner + Products (ONLY when hasOwnShop === true) */}
            {hasOwnShop &&
            (effectiveStoreFilter === 'ALL' || effectiveStoreFilter === 'DAIRY_STORE') &&
            sections.dairyStore.length > 0 ? (
              <View style={styles.sellerGroup}>
                <View style={styles.dairyStoreBanner}>
                  <View style={styles.dairyBannerTop}>
                    <BuyerStorefrontIcon size={34} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.dairyBannerTitle}>Dairy Store Products</Text>
                      <Text style={styles.dairyBannerSub}>From your selected Dairy</Text>
                    </View>
                  </View>
                  <View style={styles.selectedDairyRow}>
                    <View style={styles.selectedDairyLeft}>
                      <BuyerStorefrontIcon size={18} />
                      <Text style={styles.selectedDairyName} numberOfLines={1}>
                        {dairyName}
                      </Text>
                    </View>
                    <BuyerChevronRightIcon size={16} color={BUYER_COLORS.inkMuted} />
                  </View>
                </View>

                <View style={styles.listStack}>
                  {sections.dairyStore.map((product) => (
                    <BuyerProductCard
                      key={`${product.ownershipType}:${product.id}`}
                      product={product}
                      variant="list"
                      showStockBadge
                      quantityInCart={getQtyInCart(product)}
                      onPress={() => openProduct(product)}
                      onAdd={() => handleAdd(product)}
                      onIncrement={() => handleStep(product, 1)}
                      onDecrement={() => handleStep(product, -1)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {/* 2. Fresh Dairy Milk — ALWAYS available regardless of hasOwnShop */}
            {(effectiveStoreFilter === 'ALL' || effectiveStoreFilter === 'DAIRY_MILK') &&
            sections.dairyMilk.length > 0 ? (
              <View style={styles.sellerGroup}>
                <View style={styles.sellerSectionHeader}>
                  <BuyerStorefrontIcon size={28} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sellerHeaderTitle}>Fresh Dairy Milk</Text>
                    <Text style={styles.sellerHeaderSub}>Sold by {dairyName}</Text>
                  </View>
                </View>

                <View style={styles.listStack}>
                  {sections.dairyMilk.map((product) => (
                    <BuyerProductCard
                      key={`${product.ownershipType}:${product.id}`}
                      product={product}
                      variant="list"
                      showStockBadge
                      quantityInCart={getQtyInCart(product)}
                      onPress={() => openProduct(product)}
                      onAdd={() => handleAdd(product)}
                      onIncrement={() => handleStep(product, 1)}
                      onDecrement={() => handleStep(product, -1)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {/* 3. DFarm Central Store — Always separate seller identity */}
            {(effectiveStoreFilter === 'ALL' || effectiveStoreFilter === 'DFARM_STORE') &&
            sections.centralStore.length > 0 ? (
              <View style={styles.sellerGroup}>
                <View style={styles.sellerSectionHeader}>
                  <DFarmCircularEmblem size={32} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sellerHeaderTitle}>DFarm Central Store</Text>
                    <Text style={styles.sellerHeaderSub}>Premium products from DFarm</Text>
                  </View>
                </View>

                <View style={styles.listStack}>
                  {sections.centralStore.map((product) => (
                    <BuyerProductCard
                      key={`${product.ownershipType}:${product.id}`}
                      product={product}
                      variant="list"
                      showStockBadge
                      quantityInCart={getQtyInCart(product)}
                      onPress={() => openProduct(product)}
                      onAdd={() => handleAdd(product)}
                      onIncrement={() => handleStep(product, 1)}
                      onDecrement={() => handleStep(product, -1)}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* Filter Modal */}
      <Modal
        visible={filterOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Filter Products</Text>

            <Text style={styles.filterLabel}>Availability</Text>
            <View style={styles.filterChips}>
              {[
                { val: false, label: 'All Items' },
                { val: true, label: 'In Stock Only' },
              ].map((opt) => (
                <Pressable
                  key={String(opt.val)}
                  onPress={() => setInStockOnly(opt.val)}
                  style={[styles.filterChip, inStockOnly === opt.val && styles.filterChipActive]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      inStockOnly === opt.val && styles.filterChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {effectiveStoreFilter === 'DAIRY_MILK' ? (
              <>
                <Text style={styles.filterLabel}>Milk Type</Text>
                <View style={styles.filterChips}>
                  {(['ALL', 'COW', 'BUFFALO'] as const).map((mc) => (
                    <Pressable
                      key={mc}
                      onPress={() => setMilkFilter(mc)}
                      style={[styles.filterChip, milkFilter === mc && styles.filterChipActive]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          milkFilter === mc && styles.filterChipTextActive,
                        ]}
                      >
                        {mc === 'ALL' ? 'All Milk' : `${mc.charAt(0) + mc.slice(1).toLowerCase()} Milk`}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : categories.length > 0 ? (
              <>
                <Text style={styles.filterLabel}>Category</Text>
                <View style={styles.filterChips}>
                  <Pressable
                    onPress={() => setCategoryFilter('ALL')}
                    style={[
                      styles.filterChip,
                      categoryFilter === 'ALL' && styles.filterChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        categoryFilter === 'ALL' && styles.filterChipTextActive,
                      ]}
                    >
                      All
                    </Text>
                  </Pressable>
                  {categories.map((cat) => (
                    <Pressable
                      key={cat.slug}
                      onPress={() => setCategoryFilter(cat.slug)}
                      style={[
                        styles.filterChip,
                        categoryFilter === cat.slug && styles.filterChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          categoryFilter === cat.slug && styles.filterChipTextActive,
                        ]}
                      >
                        {cat.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setCategoryFilter('ALL');
                  setMilkFilter('ALL');
                  setInStockOnly(false);
                }}
                style={styles.resetBtn}
              >
                <Text style={styles.resetBtnText}>Reset</Text>
              </Pressable>
              <Pressable onPress={() => setFilterOpen(false)} style={styles.applyBtn}>
                <Text style={styles.applyBtnText}>Apply Filters</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  headerIconBtnActive: {
    backgroundColor: BUYER_COLORS.sageSoftBg,
  },
  filterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: BUYER_COLORS.forest,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: BUYER_SPACING.screenX,
    marginBottom: 10,
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
    ...BUYER_SHADOWS.card,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: BUYER_COLORS.ink,
    paddingVertical: 0,
  },
  clearSearchText: {
    fontSize: 12,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  tabsWrap: {
    paddingBottom: 10,
  },
  activeCategoryRow: {
    flexDirection: 'row',
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 8,
  },
  activeCategoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.forest,
  },
  activeCategoryText: {
    fontSize: 12,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  activeCategoryClose: {
    fontSize: 15,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
    lineHeight: 16,
  },
  tabsRow: {
    paddingHorizontal: BUYER_SPACING.screenX,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 15,
    height: 34,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.paper,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillActive: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingBottom: 24,
    gap: 12,
  },
  sectionsWrap: {
    gap: 18,
  },
  sellerGroup: {
    gap: 10,
  },
  dairyStoreBanner: {
    backgroundColor: BUYER_COLORS.blueBannerBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.blueBannerBorder,
    borderRadius: BUYER_RADIUS.lg,
    padding: 12,
    gap: 10,
  },
  dairyBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dairyBannerTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  dairyBannerSub: {
    fontSize: 11.5,
    color: BUYER_COLORS.inkMuted,
  },
  selectedDairyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: '#E4EAF0',
  },
  selectedDairyLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  selectedDairyName: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  sellerSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 2,
    paddingTop: 2,
  },
  sellerHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  sellerHeaderSub: {
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
  },
  listStack: {
    gap: 10,
  },
  center: {
    paddingVertical: 56,
    alignItems: 'center',
    gap: 10,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.errorText,
  },
  noticeDismiss: {
    fontSize: 12,
    fontWeight: '800',
    color: BUYER_COLORS.errorText,
    marginLeft: 8,
  },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    ...BUYER_SHADOWS.card,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  muted: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 4,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: BUYER_RADIUS.pill,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 28,
    gap: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  filterLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  filterChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  filterChipActive: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  resetBtn: {
    flex: 1,
    height: 46,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BUYER_COLORS.ivory,
  },
  resetBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  applyBtn: {
    flex: 2,
    height: 46,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
