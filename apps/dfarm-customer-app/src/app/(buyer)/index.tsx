import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  BuyerArrowRightIcon,
  BuyerAvatarCircle,
  BuyerBellIcon,
  BuyerChevronDownIcon,
  BuyerChevronRightIcon,
  BuyerLocationPinIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerProductCard } from '../../components/buyer/BuyerProductCard';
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
import { formatRupees } from '../../features/buyer/buyerFormat';
import {
  BUYER_MEDIA,
  getBuyerCategoryImageSource,
  getBuyerProductImageSource,
} from '../../features/buyer/buyerMedia';

interface HeroSlide {
  key: string;
  headline: string;
  ctaLabel: string;
  routeParams: Record<string, string>;
}

export default function BuyerHomeScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const { session } = useAuth();
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);

  const items = useBuyerCartStore((s) => s.items);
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

  const notifQuery = useQuery({
    queryKey: ['buyerNotifications', session?.dairyId],
    queryFn: () => buyerApi.getNotifications(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const activeAddress =
    addressesQuery.data?.find((a) => a.isDefault) || addressesQuery.data?.[0] || null;
  const unreadCount = notifQuery.data?.unreadCount || 0;
  const catalog = homeQuery.data;

  useEffect(() => {
    if (!catalog) return;
    const patch: { DAIRY?: number | null; DFARM_STORE?: number | null } = {};
    if (catalog.dairy.cartExpiryMinutes !== undefined) {
      patch.DAIRY = catalog.dairy.cartExpiryMinutes;
    }
    if (catalog.centralStore.cartExpiryMinutes !== undefined) {
      patch.DFARM_STORE = catalog.centralStore.cartExpiryMinutes;
    }
    if (Object.keys(patch).length > 0) {
      useBuyerCartStore.getState().setSellerCartExpiry(patch);
    }
  }, [catalog]);

  const contentWidth = Math.min(windowWidth, 560) - BUYER_SPACING.screenX * 2;
  const milkCardWidth = Math.max(146, Math.floor((contentWidth - BUYER_SPACING.cardGap) / 2));

  const heroSlides = useMemo<HeroSlide[]>(() => {
    const slides: HeroSlide[] = [
      {
        key: 'freshness',
        headline: 'Freshness\nat your doorstep',
        ctaLabel: 'Shop Now',
        routeParams: {},
      },
      {
        key: 'milk',
        headline: `${catalog?.dairy.name ? 'Pure Milk from' : 'Fresh Dairy Milk'}\n${catalog?.dairy.name || 'your selected Dairy'}`,
        ctaLabel: 'Explore Milk',
        routeParams: { store: 'DAIRY_MILK' },
      },
      {
        key: 'central',
        headline: 'DFarm Central\nStore Essentials',
        ctaLabel: 'Browse Store',
        routeParams: { store: 'DFARM_STORE' },
      },
    ];
    return slides;
  }, [catalog?.dairy.name]);

  const activeHero = heroSlides[heroSlideIdx] || heroSlides[0]!;

  const locationDisplay = activeAddress
    ? activeAddress.state
      ? `${activeAddress.city}, ${activeAddress.state.slice(0, 2).toUpperCase()}`
      : activeAddress.city
    : session?.dairyName || 'Select Location';

  const getQtyInCart = (product: BuyerCatalogItem): number => {
    const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
    return items.find((i) => i.key === key)?.quantity || 0;
  };

  const handleAdd = (product: BuyerCatalogItem) => {
    const res = addItem(product, 1);
    setCartNotice(!res.ok && res.message ? res.message : null);
  };

  const handleStep = (product: BuyerCatalogItem, delta: number) => {
    const key = `${product.ownershipType}:${product.id.toLowerCase()}`;
    const res = setQuantity(key, getQtyInCart(product) + delta);
    setCartNotice(!res.ok && res.message ? res.message : null);
  };

  const openProduct = (product: BuyerCatalogItem) => {
    router.push(`/(buyer)/product/${product.ownershipType}/${product.id}` as any);
  };

  const shopCategories = catalog?.categories || [];
  const categoryBgPalette = [
    '#F3F1E8',
    BUYER_COLORS.catDairyBg,
    BUYER_COLORS.catGroceriesBg,
    BUYER_COLORS.catOthersBg,
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* Top Location + Notifications + Avatar Header */}
      <View style={styles.topHeader}>
        <Pressable
          onPress={() => router.push('/(buyer)/addresses' as any)}
          style={styles.locationBtn}
          accessibilityRole="button"
          accessibilityLabel="Select delivery location"
        >
          <BuyerLocationPinIcon size={18} color={BUYER_COLORS.forest} />
          <Text style={styles.locationText} numberOfLines={1}>
            {locationDisplay}
          </Text>
          <BuyerChevronDownIcon size={15} color={BUYER_COLORS.ink} />
        </Pressable>

        <View style={styles.topActions}>
          <Pressable
            onPress={() => router.push('/(buyer)/notifications' as any)}
            style={styles.bellBtn}
            accessibilityRole="button"
            accessibilityLabel="Notifications"
          >
            <BuyerBellIcon size={21} color={BUYER_COLORS.ink} />
            {unreadCount > 0 ? <View style={styles.unreadDot} /> : null}
          </Pressable>

          <Pressable
            onPress={() => router.push('/(buyer)/profile' as any)}
            style={styles.avatarBtn}
            accessibilityRole="button"
            accessibilityLabel="Profile"
          >
            <BuyerAvatarCircle size={34} darkBg />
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
              notifQuery.refetch();
            }}
            tintColor={BUYER_COLORS.forest}
          />
        }
      >
        {/* Centered DFarm Branding Row */}
        <View style={styles.brandRow}>
          <DFarmCircularEmblem size={44} />
          <View style={styles.brandTextCol}>
            <Text style={styles.brandTitle}>DFarm</Text>
            <Text style={styles.brandTagline}>Pure • Fresh • Healthy</Text>
          </View>
        </View>

        {/* Hero Freshness Banner */}
        <View style={styles.heroWrap}>
          <View style={[styles.heroCard, { width: contentWidth }]}>
            <Image
              source={BUYER_MEDIA.heroFreshness}
              style={styles.heroImage}
              resizeMode="cover"
            />
            <LinearGradient
              colors={['rgba(16, 44, 34, 0.78)', 'rgba(16, 44, 34, 0.42)', 'rgba(16, 44, 34, 0.0)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 0.85, y: 0.5 }}
              style={styles.heroScrim}
            />
            <View style={styles.heroContent}>
              <Text style={styles.heroHeadline}>{activeHero.headline}</Text>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(buyer)/explore',
                    params: activeHero.routeParams,
                  } as any)
                }
                style={styles.heroCta}
                accessibilityRole="button"
                accessibilityLabel={activeHero.ctaLabel}
              >
                <Text style={styles.heroCtaText}>{activeHero.ctaLabel}</Text>
                <BuyerArrowRightIcon size={14} color={BUYER_COLORS.forest} />
              </Pressable>
            </View>
          </View>

          <View style={styles.dotsRow}>
            {heroSlides.map((slide, idx) => (
              <Pressable
                key={slide.key}
                onPress={() => setHeroSlideIdx(idx)}
                hitSlop={8}
                accessibilityLabel={`Banner slide ${idx + 1}`}
                style={[styles.dot, idx === heroSlideIdx && styles.dotActive]}
              />
            ))}
          </View>
        </View>

        {cartNotice ? (
          <View style={styles.alertBox}>
            <Text style={styles.alertText}>{cartNotice}</Text>
            <Pressable onPress={() => setCartNotice(null)} hitSlop={8}>
              <Text style={styles.alertDismiss}>OK</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Shop by Category — driven exclusively by Super Admin categories */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Shop by Category</Text>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/(buyer)/explore',
                  params: { store: 'ALL', category: 'ALL' },
                } as any)
              }
              style={styles.seeAllBtn}
              hitSlop={8}
            >
              <Text style={styles.seeAllText}>See All</Text>
              <BuyerChevronRightIcon size={14} color={BUYER_COLORS.forest} />
            </Pressable>
          </View>

          {homeQuery.isLoading ? (
            <View style={styles.catGrid}>
              {[0, 1, 2, 3].map((idx) => (
                <View key={idx} style={styles.catItem}>
                  <View style={[styles.catBox, styles.catSkeleton]} />
                  <View style={styles.catLabelSkeleton} />
                </View>
              ))}
            </View>
          ) : shopCategories.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.mutedText}>
                Categories added by DFarm Super Admin will appear here.
              </Text>
            </View>
          ) : shopCategories.length <= 4 ? (
            <View style={styles.catGrid}>
              {shopCategories.map((cat, idx) => (
                <Pressable
                  key={cat.id || cat.slug}
                  onPress={() =>
                    router.push({
                      pathname: '/(buyer)/explore',
                      params: { store: 'ALL', category: cat.slug },
                    } as any)
                  }
                  style={styles.catItem}
                  accessibilityRole="button"
                  accessibilityLabel={`Browse ${cat.name}`}
                >
                  <View
                    style={[
                      styles.catBox,
                      { backgroundColor: categoryBgPalette[idx % categoryBgPalette.length] },
                    ]}
                  >
                    <Image
                      source={getBuyerCategoryImageSource(cat)}
                      style={styles.catImg}
                      resizeMode="cover"
                    />
                  </View>
                  <Text style={styles.catLabel} numberOfLines={2}>
                    {cat.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catScrollRow}
            >
              {shopCategories.map((cat, idx) => (
                <Pressable
                  key={cat.id || cat.slug}
                  onPress={() =>
                    router.push({
                      pathname: '/(buyer)/explore',
                      params: { store: 'ALL', category: cat.slug },
                    } as any)
                  }
                  style={styles.catScrollItem}
                  accessibilityRole="button"
                  accessibilityLabel={`Browse ${cat.name}`}
                >
                  <View
                    style={[
                      styles.catScrollBox,
                      { backgroundColor: categoryBgPalette[idx % categoryBgPalette.length] },
                    ]}
                  >
                    <Image
                      source={getBuyerCategoryImageSource(cat)}
                      style={styles.catImg}
                      resizeMode="cover"
                    />
                  </View>
                  <Text style={styles.catLabel} numberOfLines={2}>
                    {cat.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>

        {homeQuery.isLoading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
            <Text style={styles.mutedText}>Loading catalogue…</Text>
          </View>
        ) : homeQuery.isError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>Unable to load catalogue</Text>
            <Text style={styles.mutedText}>
              {(homeQuery.error as any)?.message || 'Check your connection and retry.'}
            </Text>
            <Pressable onPress={() => homeQuery.refetch()} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : catalog ? (
          <>
            {/* Milk Products — ALWAYS shown regardless of hasOwnShop */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.titleWithSub}>
                  <Text style={styles.sectionTitle}>Milk Products</Text>
                  <Text style={styles.sellerSub}>{catalog.dairy.name}</Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/(buyer)/explore',
                      params: { store: 'DAIRY_MILK', category: 'ALL' },
                    } as any)
                  }
                  style={styles.seeAllBtn}
                  hitSlop={8}
                >
                  <Text style={styles.seeAllText}>See All</Text>
                  <BuyerChevronRightIcon size={14} color={BUYER_COLORS.forest} />
                </Pressable>
              </View>

              {catalog.dairyMilk.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.mutedText}>
                    Fresh milk offerings will appear once configured by {catalog.dairy.name}.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.hRow}
                >
                  {catalog.dairyMilk.map((item) => (
                    <BuyerProductCard
                      key={`${item.ownershipType}:${item.id}`}
                      product={item}
                      variant="grid"
                      cardWidth={milkCardWidth}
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

            {/* Dairy Store — ONLY visible when hasOwnShop === true */}
            {catalog.dairyStore.enabled ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.titleWithSub}>
                    <Text style={styles.sectionTitle}>Dairy Store</Text>
                    <Text style={styles.sellerSub}>{catalog.dairy.name}</Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/(buyer)/explore',
                        params: { store: 'DAIRY_STORE', category: 'ALL' },
                      } as any)
                    }
                    style={styles.seeAllBtn}
                    hitSlop={8}
                  >
                    <Text style={styles.seeAllText}>See All</Text>
                    <BuyerChevronRightIcon size={14} color={BUYER_COLORS.forest} />
                  </Pressable>
                </View>

                {catalog.dairyStore.products.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Text style={styles.mutedText}>
                      No additional dairy products available right now.
                    </Text>
                  </View>
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.hRow}
                  >
                    {catalog.dairyStore.products.map((item) => (
                      <Pressable
                        key={`${item.ownershipType}:${item.id}`}
                        onPress={() => openProduct(item)}
                        style={styles.miniStoreCard}
                        accessibilityRole="button"
                        accessibilityLabel={item.name}
                      >
                        <View style={styles.miniImgWrap}>
                          <Image
                            source={getBuyerProductImageSource(item)}
                            style={styles.miniImg}
                            resizeMode="cover"
                          />
                        </View>
                        <Text style={styles.miniName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.miniPrice}>{formatRupees(item.sellingPrice)}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}
              </View>
            ) : null}

            {/* DFarm Central Store — Independent of hasOwnShop */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.centralHeaderLeft}>
                  <DFarmCircularEmblem size={26} />
                  <View>
                    <Text style={styles.sectionTitle}>DFarm Central Store</Text>
                    <Text style={styles.sellerSub}>Fulfilled by DFarm</Text>
                  </View>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/(buyer)/explore',
                      params: { store: 'DFARM_STORE', category: 'ALL' },
                    } as any)
                  }
                  style={styles.seeAllBtn}
                  hitSlop={8}
                >
                  <Text style={styles.seeAllText}>See All</Text>
                  <BuyerChevronRightIcon size={14} color={BUYER_COLORS.forest} />
                </Pressable>
              </View>

              {catalog.centralStore.products.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.mutedText}>
                    Central Store products will appear here once published.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.hRow}
                >
                  {catalog.centralStore.products.map((item) => (
                    <BuyerProductCard
                      key={`${item.ownershipType}:${item.id}`}
                      product={item}
                      variant="grid"
                      cardWidth={milkCardWidth}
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

            {/* Neutral Delivery Notice */}
            <View style={styles.deliveryNote}>
              <Text style={styles.deliveryNoteText}>
                {catalog.deliveryNotice || 'Delivery availability will be confirmed at checkout.'}
              </Text>
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 10,
  },
  locationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    minHeight: 38,
  },
  locationText: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadDot: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: BUYER_COLORS.badgeRed,
    borderWidth: 1.2,
    borderColor: BUYER_COLORS.ivory,
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingBottom: 24,
    gap: 13,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: -2,
    marginBottom: -2,
  },
  brandTextCol: {
    alignItems: 'flex-start',
  },
  brandTitle: {
    fontSize: 25,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
    letterSpacing: -0.6,
    lineHeight: 27,
  },
  brandTagline: {
    fontSize: 10.5,
    fontWeight: '600',
    color: BUYER_COLORS.inkMuted,
    letterSpacing: 0.3,
  },
  heroWrap: {
    alignItems: 'center',
    gap: 8,
  },
  heroCard: {
    height: 146,
    borderRadius: BUYER_RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: BUYER_COLORS.forest,
    position: 'relative',
    ...BUYER_SHADOWS.cardRaised,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroContent: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: '66%',
    justifyContent: 'center',
    paddingLeft: 18,
    gap: 14,
  },
  heroHeadline: {
    color: '#FFFFFF',
    fontSize: 20.5,
    fontWeight: '800',
    lineHeight: 25,
    letterSpacing: -0.3,
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  heroCtaText: {
    color: BUYER_COLORS.forest,
    fontSize: 12,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#CFCFC5',
  },
  dotActive: {
    width: 14,
    height: 6,
    borderRadius: 3,
    backgroundColor: BUYER_COLORS.forest,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.errorText,
  },
  alertDismiss: {
    fontSize: 12,
    fontWeight: '800',
    color: BUYER_COLORS.errorText,
    marginLeft: 8,
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleWithSub: {
    gap: 1,
  },
  centralHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.2,
  },
  sellerSub: {
    fontSize: 11,
    fontWeight: '500',
    color: BUYER_COLORS.muted,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  seeAllText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  catGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  catScrollRow: {
    gap: 12,
    paddingRight: 6,
  },
  catItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  catScrollItem: {
    width: 78,
    alignItems: 'center',
    gap: 6,
  },
  catBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: BUYER_RADIUS.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(23, 63, 51, 0.05)',
  },
  catScrollBox: {
    width: 78,
    height: 78,
    borderRadius: BUYER_RADIUS.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(23, 63, 51, 0.05)',
  },
  catSkeleton: {
    backgroundColor: '#EAE8DE',
  },
  catLabelSkeleton: {
    width: '72%',
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EAE8DE',
  },
  catImg: {
    width: '100%',
    height: '100%',
  },
  catLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
    textAlign: 'center',
    lineHeight: 14,
  },
  hRow: {
    gap: BUYER_SPACING.cardGap,
    paddingRight: 4,
  },
  miniStoreCard: {
    width: 88,
    gap: 4,
  },
  miniImgWrap: {
    width: 88,
    height: 82,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.paper,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    overflow: 'hidden',
    ...BUYER_SHADOWS.card,
  },
  miniImg: {
    width: '100%',
    height: '100%',
  },
  miniName: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  miniPrice: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  loadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  errorCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
    padding: 16,
    gap: 8,
    alignItems: 'flex-start',
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  retryBtn: {
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: BUYER_RADIUS.pill,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
  },
  mutedText: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
  },
  deliveryNote: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  deliveryNoteText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.amberText,
    textAlign: 'center',
  },
});
