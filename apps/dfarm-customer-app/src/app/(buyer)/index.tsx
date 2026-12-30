import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { BellIcon } from '../../assets/vectors/DashboardIcons';
import { NavProfileIcon } from '../../assets/vectors/NavAssets';
import { BuyerProductCard } from '../../components/buyer/BuyerProductCard';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi, type BuyerCatalogItem } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function BuyerHomeScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  const items = useBuyerCartStore((s) => s.items);
  const recentlyViewed = useBuyerCartStore((s) => s.recentlyViewed);
  const addItem = useBuyerCartStore((s) => s.addItem);
  const setQuantity = useBuyerCartStore((s) => s.setQuantity);

  const homeQuery = useQuery({
    queryKey: ['buyerCatalogHome', session?.dairyId],
    queryFn: () => buyerApi.getHomeCatalog(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const activeAddress =
    addressesQuery.data?.find((a) => a.isDefault) || addressesQuery.data?.[0] || null;

  const getQtyInCart = (product: BuyerCatalogItem): number => {
    const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
    return items.find((i) => i.key === key)?.quantity || 0;
  };

  const handleAdd = (product: BuyerCatalogItem) => {
    const res = addItem(product, 1);
    if (!res.ok && res.message) {
      setCartNotice(res.message);
    } else {
      setCartNotice(null);
    }
  };

  const handleStep = (product: BuyerCatalogItem, delta: number) => {
    const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
    const cur = getQtyInCart(product);
    const res = setQuantity(key, cur + delta);
    if (!res.ok && res.message) {
      setCartNotice(res.message);
    } else {
      setCartNotice(null);
    }
  };

  const openProduct = (product: BuyerCatalogItem) => {
    router.push(`/(buyer)/product/${product.ownershipType}/${product.id}` as any);
  };

  const catalog = homeQuery.data;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* Compact Header: Selected Address, Notifications, Profile */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.push('/(buyer)/addresses' as any)}
          style={styles.addressTap}
          accessibilityRole="button"
          accessibilityLabel="Select delivery address"
        >
          <Text style={styles.addressLabel}>
            {activeAddress ? `📍 ${activeAddress.label}` : '📍 Delivery Address'}
          </Text>
          <Text style={styles.addressLine} numberOfLines={1}>
            {activeAddress
              ? `${activeAddress.houseBuilding}, ${activeAddress.streetArea}, ${activeAddress.city}`
              : 'Tap to add or select address'}
          </Text>
        </Pressable>

        <View style={styles.headerIcons}>
          <Pressable
            onPress={() => router.push('/(buyer)/notifications' as any)}
            style={styles.iconBtn}
            accessibilityLabel="Notifications"
          >
            <BellIcon size={19} color={DFARM_COLORS.forest} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(buyer)/profile' as any)}
            style={styles.iconBtn}
            accessibilityLabel="Profile"
          >
            <NavProfileIcon size={19} color={DFARM_COLORS.forest} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={homeQuery.isFetching}
            onRefresh={() => {
              homeQuery.refetch();
              addressesQuery.refetch();
            }}
            tintColor={DFARM_COLORS.forest}
          />
        }
      >
        {/* Search Entry */}
        <Pressable
          onPress={() => router.push('/(buyer)/explore' as any)}
          style={styles.searchBar}
          accessibilityRole="button"
          accessibilityLabel="Search milk and dairy products"
        >
          <Text style={styles.searchPlaceholder}>
            Search milk, curd, paneer, ghee & more...
          </Text>
        </Pressable>

        {/* Neutral Delivery Availability Notice (NEVER falsely promises delivery) */}
        <View style={styles.deliveryNotice}>
          <Text style={styles.deliveryNoticeText}>
            {catalog?.deliveryNotice || 'Delivery availability will be confirmed at checkout.'}
          </Text>
        </View>

        {cartNotice ? (
          <View style={styles.alertBox}>
            <Text style={styles.alertText}>{cartNotice}</Text>
            <Pressable onPress={() => setCartNotice(null)}>
              <Text style={styles.alertDismiss}>OK</Text>
            </Pressable>
          </View>
        ) : null}

        {homeQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
            <Text style={styles.mutedText}>Loading catalogue...</Text>
          </View>
        ) : homeQuery.isError ? (
          <ClayCard variant="inset" style={styles.errorCard}>
            <Text style={styles.sectionTitle}>Unable to load catalogue</Text>
            <Text style={styles.mutedText}>
              {(homeQuery.error as any)?.message || 'Check your internet connection and retry.'}
            </Text>
            <ClayButton title="Retry" variant="primary" size="sm" onPress={() => homeQuery.refetch()} />
          </ClayCard>
        ) : catalog ? (
          <>
            {/* Banners: Rendered ONLY if real backend banners exist */}
            {Array.isArray(catalog.banners) && catalog.banners.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                {catalog.banners.map((_b, idx) => (
                  <View key={idx} style={styles.bannerCard} />
                ))}
              </ScrollView>
            ) : null}

            {/* Dairy Identity Banner */}
            <ClayCard variant="raised" style={styles.dairyStrip}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dairyEyebrow}>{t('buyerContextBadge')}</Text>
                <Text style={styles.dairyName}>{catalog.dairy.name}</Text>
                <Text style={styles.mutedSmall}>
                  Fresh milk directly from your dairy + DFarm Central Store essentials
                </Text>
              </View>
              <ClayBadge
                label={catalog.dairy.hasOwnShop ? 'Shop Enabled' : 'Milk + DFarm'}
                variant="forest"
              />
            </ClayCard>

            {/* Category Shortcuts */}
            {catalog.categories.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Categories</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                  <Pressable
                    onPress={() => router.push({ pathname: '/(buyer)/explore', params: { store: 'DAIRY_MILK' } } as any)}
                    style={styles.catChip}
                  >
                    <Text style={styles.catChipText}>Fresh Milk</Text>
                  </Pressable>
                  {catalog.categories.map((cat) => (
                    <Pressable
                      key={cat.slug}
                      onPress={() =>
                        router.push({ pathname: '/(buyer)/explore', params: { category: cat.slug } } as any)
                      }
                      style={styles.catChip}
                    >
                      <Text style={styles.catChipText}>{cat.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* A. Dairy Milk Section — ALWAYS shown regardless of hasOwnShop */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionTitle}>Fresh Dairy Milk</Text>
                  <Text style={styles.mutedSmall}>Sold by {catalog.dairy.name}</Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/(buyer)/explore', params: { store: 'DAIRY_MILK' } } as any)
                  }
                >
                  <Text style={styles.seeAll}>See all</Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                {catalog.dairyMilk.map((item) => (
                  <BuyerProductCard
                    key={`${item.ownershipType}:${item.id}`}
                    product={item}
                    compact
                    quantityInCart={getQtyInCart(item)}
                    onPress={() => openProduct(item)}
                    onAdd={() => handleAdd(item)}
                    onIncrement={() => handleStep(item, 1)}
                    onDecrement={() => handleStep(item, -1)}
                  />
                ))}
              </ScrollView>
            </View>

            {/* B. Dairy Store Section — HIDDEN COMPLETELY when hasOwnShop === false */}
            {catalog.dairyStore.enabled ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View>
                    <Text style={styles.sectionTitle}>{catalog.dairy.name} Store</Text>
                    <Text style={styles.mutedSmall}>Dairy-owned products</Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      router.push({ pathname: '/(buyer)/explore', params: { store: 'DAIRY_STORE' } } as any)
                    }
                  >
                    <Text style={styles.seeAll}>See all</Text>
                  </Pressable>
                </View>
                {catalog.dairyStore.products.length === 0 ? (
                  <ClayCard variant="inset" style={styles.emptyCard}>
                    <Text style={styles.mutedText}>No additional dairy products available right now.</Text>
                  </ClayCard>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                    {catalog.dairyStore.products.map((item) => (
                      <BuyerProductCard
                        key={`${item.ownershipType}:${item.id}`}
                        product={item}
                        compact
                        quantityInCart={getQtyInCart(item)}
                        onPress={() => openProduct(item)}
                        onAdd={() => handleAdd(item)}
                        onIncrement={() => handleStep(item, 1)}
                        onDecrement={() => handleStep(item, -1)}
                      />
                    ))}
                  </ScrollView>
                )}
              </View>
            ) : null}

            {/* C. DFarm Central Store Section — ALWAYS independent of hasOwnShop */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionTitle}>DFarm Central Store</Text>
                  <Text style={styles.mutedSmall}>Fulfilled by DFarm</Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/(buyer)/explore', params: { store: 'DFARM_STORE' } } as any)
                  }
                >
                  <Text style={styles.seeAll}>See all</Text>
                </Pressable>
              </View>
              {catalog.centralStore.products.length === 0 ? (
                <ClayCard variant="inset" style={styles.emptyCard}>
                  <Text style={styles.mutedText}>Central Store products will appear here once published.</Text>
                </ClayCard>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                  {catalog.centralStore.products.map((item) => (
                    <BuyerProductCard
                      key={`${item.ownershipType}:${item.id}`}
                      product={item}
                      compact
                      quantityInCart={getQtyInCart(item)}
                      onPress={() => openProduct(item)}
                      onAdd={() => handleAdd(item)}
                      onIncrement={() => handleStep(item, 1)}
                      onDecrement={() => handleStep(item, -1)}
                    />
                  ))}
                </ScrollView>
              )}
            </View>

            {/* Recently Viewed (real local browsing history only) */}
            {recentlyViewed.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Recently Viewed</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
                  {recentlyViewed.map((item) => (
                    <BuyerProductCard
                      key={`recent:${item.ownershipType}:${item.id}`}
                      product={item}
                      compact
                      quantityInCart={getQtyInCart(item)}
                      onPress={() => openProduct(item)}
                      onAdd={() => handleAdd(item)}
                      onIncrement={() => handleStep(item, 1)}
                      onDecrement={() => handleStep(item, -1)}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Quick Subscriptions Shell Link */}
            <Pressable
              onPress={() => router.push('/(buyer)/subscriptions' as any)}
              style={styles.subCard}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.subTitle}>Daily Milk Subscriptions</Text>
                <Text style={styles.mutedSmall}>
                  Recurring delivery setup will be enabled in the next rollout phase.
                </Text>
              </View>
              <ClayBadge label="Coming Soon" variant="brass" />
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
    gap: 10,
  },
  addressTap: { flex: 1 },
  addressLabel: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  addressLine: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 12, color: DFARM_COLORS.muted },
  headerIcons: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { padding: 14, paddingBottom: 110, gap: 14 },
  searchBar: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...DFARM_SHADOWS.clayCard,
  },
  searchPlaceholder: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.muted },
  deliveryNotice: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  deliveryNoticeText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.brassInk },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: '#FDECEA',
    borderWidth: 1,
    borderColor: '#F2C0BB',
  },
  alertText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.error, flex: 1 },
  alertDismiss: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.error, marginLeft: 10 },
  centerBox: { paddingVertical: 40, alignItems: 'center', gap: 10 },
  errorCard: { padding: 16, gap: 10 },
  dairyStrip: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  dairyEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7, color: DFARM_COLORS.brassInk, textTransform: 'uppercase' },
  dairyName: { ...DFARM_TYPOGRAPHY.h2, fontSize: 18, color: DFARM_COLORS.forest },
  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  seeAll: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.evergreen },
  mutedText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted },
  mutedSmall: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted },
  hRow: { gap: 10, paddingRight: 10 },
  bannerCard: { width: 260, height: 110, borderRadius: DFARM_RADIUS.lg, backgroundColor: DFARM_COLORS.sageSoft },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  catChipText: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  emptyCard: { padding: 14 },
  subCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  subTitle: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.ink },
});
