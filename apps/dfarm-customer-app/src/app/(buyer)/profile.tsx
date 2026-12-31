import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  BuyerAvatarCircle,
  BuyerBellIcon,
  BuyerCalendarIcon,
  BuyerChevronRightIcon,
  BuyerHelpIcon,
  BuyerInfoIcon,
  BuyerLocationPinIcon,
  BuyerOrdersDocIcon,
  BuyerSettingsIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { DFarmCircularEmblem } from '../../components/buyer/BuyerSellerEmblem';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { buyerApi } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function BuyerProfileScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({
    enableContextsQuery: Boolean(session?.token),
  });
  const { t, locale, setLocale } = useCustomerTranslation();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);

  const notifQuery = useQuery({
    queryKey: ['buyerNotifications', session?.dairyId],
    queryFn: () => buyerApi.getNotifications(),
    enabled: Boolean(session?.token),
    staleTime: 30000,
  });

  const unreadCount = notifQuery.data?.unreadCount || 0;
  const selectableCount = (availableContexts?.selectableContexts || []).length;
  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const handleLogout = async () => {
    useBuyerCartStore.getState().clearCart();
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  const menuItems = [
    {
      key: 'addresses',
      label: 'My Addresses',
      icon: <BuyerLocationPinIcon size={19} color={BUYER_COLORS.ink} focused />,
      onPress: () => router.push('/(buyer)/addresses' as any),
    },
    {
      key: 'orders',
      label: 'My Orders',
      icon: <BuyerOrdersDocIcon size={19} color={BUYER_COLORS.ink} focused />,
      onPress: () => router.push('/(buyer)/orders' as any),
    },
    {
      key: 'subscriptions',
      label: 'My Subscriptions',
      icon: <BuyerCalendarIcon size={19} color={BUYER_COLORS.ink} />,
      onPress: () => router.push('/(buyer)/subscriptions' as any),
    },
    {
      key: 'notifications',
      label: 'Notifications',
      icon: <BuyerBellIcon size={19} color={BUYER_COLORS.ink} focused />,
      badge: unreadCount > 0 ? unreadCount : undefined,
      onPress: () => router.push('/(buyer)/notifications' as any),
    },
    {
      key: 'help',
      label: 'Help & Support',
      icon: <BuyerHelpIcon size={19} color={BUYER_COLORS.ink} />,
      onPress: () => setHelpOpen(true),
    },
    {
      key: 'about',
      label: 'About DFarm',
      icon: <BuyerInfoIcon size={19} color={BUYER_COLORS.ink} />,
      onPress: () => setAboutOpen(true),
    },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <BuyerScreenHeader
        title="My Profile"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          <Pressable
            onPress={() => setSettingsOpen(true)}
            hitSlop={8}
            style={styles.settingsBtn}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <BuyerSettingsIcon size={21} color={BUYER_COLORS.ink} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Identity Summary */}
        <View style={styles.identityRow}>
          <BuyerAvatarCircle size={70} darkBg={false} />
          <View style={styles.identityText}>
            <Text style={styles.name} numberOfLines={1}>
              {session?.fullName || t('roleMilkBuyerLabel')}
            </Text>
            <Text style={styles.phone}>{session?.phoneNumber || '—'}</Text>
            <View style={styles.badgesRow}>
              <View style={styles.buyerBadge}>
                <Text style={styles.buyerBadgeText}>Buyer</Text>
              </View>
              {session?.dairyName ? (
                <Text style={styles.dairyTag} numberOfLines={1}>
                  {session.dairyName}
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.sectionDivider} />

        {/* Menu Card */}
        <View style={styles.menuCard}>
          {menuItems.map((item, idx) => (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              style={[styles.menuRow, idx < menuItems.length - 1 && styles.menuRowBorder]}
              accessibilityRole="button"
              accessibilityLabel={item.label}
            >
              <View style={styles.menuLeft}>
                <View style={styles.menuIconWrap}>{item.icon}</View>
                <Text style={styles.menuLabel}>{item.label}</Text>
              </View>
              <View style={styles.menuRight}>
                {item.badge ? (
                  <View style={styles.unreadPill}>
                    <Text style={styles.unreadPillText}>{item.badge}</Text>
                  </View>
                ) : null}
                <BuyerChevronRightIcon size={17} color={BUYER_COLORS.muted} />
              </View>
            </Pressable>
          ))}
        </View>

        {selectableCount > 1 ? (
          <Pressable
            onPress={() => setSwitchOpen(true)}
            style={styles.switchBtn}
            accessibilityRole="button"
          >
            <Text style={styles.switchBtnText}>{t('switchContextAction')}</Text>
          </Pressable>
        ) : null}

        {/* Outlined Logout Button */}
        <Pressable
          onPress={handleLogout}
          style={styles.logoutBtn}
          accessibilityRole="button"
          accessibilityLabel="Logout"
        >
          <Text style={styles.logoutText}>Logout</Text>
        </Pressable>
      </ScrollView>

      {/* Settings / Language Modal */}
      <Modal
        visible={settingsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Preferences</Text>
            <Text style={styles.modalSub}>App Language</Text>
            <View style={styles.langRow}>
              {(['en', 'mr', 'kn'] as const).map((code) => (
                <Pressable
                  key={code}
                  onPress={() => setLocale(code)}
                  style={[styles.langChip, locale === code && styles.langChipActive]}
                >
                  <Text style={[styles.langText, locale === code && styles.langTextActive]}>
                    {code === 'en' ? 'English' : code === 'mr' ? 'मराठी' : 'ಕನ್ನಡ'}
                  </Text>
                </Pressable>
              ))}
            </View>
            {selectableCount > 1 ? (
              <Pressable
                onPress={() => {
                  setSettingsOpen(false);
                  setSwitchOpen(true);
                }}
                style={styles.modalSecondaryBtn}
              >
                <Text style={styles.modalSecondaryText}>{t('switchContextAction')}</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setSettingsOpen(false)} style={styles.modalPrimaryBtn}>
              <Text style={styles.modalPrimaryText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Help & Support Modal */}
      <Modal
        visible={helpOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHelpOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Help & Support</Text>
            <Text style={styles.modalBody}>
              For questions about fresh milk orders, delivery slots, or cancellations, contact your connected dairy directly or review your order status inside My Orders.
            </Text>
            <View style={styles.infoBox}>
              <Text style={styles.infoBoxLabel}>Connected Dairy</Text>
              <Text style={styles.infoBoxVal}>{session?.dairyName || 'Not connected'}</Text>
            </View>
            <Pressable
              onPress={() => {
                setHelpOpen(false);
                router.push('/(buyer)/orders' as any);
              }}
              style={styles.modalSecondaryBtn}
            >
              <Text style={styles.modalSecondaryText}>Go to My Orders</Text>
            </Pressable>
            <Pressable onPress={() => setHelpOpen(false)} style={styles.modalPrimaryBtn}>
              <Text style={styles.modalPrimaryText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* About DFarm Modal */}
      <Modal
        visible={aboutOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAboutOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.aboutBrandRow}>
              <DFarmCircularEmblem size={44} />
              <View>
                <Text style={styles.modalTitle}>DFarm</Text>
                <Text style={styles.modalSub}>Pure • Fresh • Healthy • v{appVersion}</Text>
              </View>
            </View>
            <Text style={styles.modalBody}>
              DFarm connects households directly to trusted local dairies and DFarm Central Store essentials with transparent order fulfillment and seller accountability.
            </Text>
            <Pressable
              onPress={() => {
                setAboutOpen(false);
                router.push('/privacy' as any);
              }}
              style={styles.modalLinkRow}
            >
              <Text style={styles.modalLinkText}>Privacy Policy</Text>
              <BuyerChevronRightIcon size={16} color={BUYER_COLORS.forest} />
            </Pressable>
            <Pressable
              onPress={() => {
                setAboutOpen(false);
                router.push('/delete-account' as any);
              }}
              style={styles.modalLinkRow}
            >
              <Text style={styles.modalLinkText}>Account Deletion</Text>
              <BuyerChevronRightIcon size={16} color={BUYER_COLORS.forest} />
            </Pressable>
            <Pressable onPress={() => setAboutOpen(false)} style={styles.modalPrimaryBtn}>
              <Text style={styles.modalPrimaryText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <ContextSwitchModal visible={switchOpen} onClose={() => setSwitchOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  settingsBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 6,
    paddingBottom: 26,
    gap: 14,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  identityText: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontSize: 19,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.3,
  },
  phone: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
    fontWeight: '500',
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  buyerBadge: {
    backgroundColor: BUYER_COLORS.sagePillBg,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: BUYER_RADIUS.pill,
  },
  buyerBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: BUYER_COLORS.sagePillText,
  },
  dairyTag: {
    flex: 1,
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
    fontWeight: '500',
  },
  sectionDivider: {
    height: 1,
    backgroundColor: BUYER_COLORS.divider,
    marginHorizontal: 2,
  },
  menuCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    overflow: 'hidden',
    ...BUYER_SHADOWS.card,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    minHeight: 54,
  },
  menuRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: BUYER_COLORS.lineSoft,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  menuIconWrap: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: {
    fontSize: 14.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  menuRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadPill: {
    backgroundColor: BUYER_COLORS.badgeRed,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  switchBtn: {
    height: 46,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    borderWidth: 1,
    borderColor: '#CEE0D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  logoutBtn: {
    height: 48,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1.5,
    borderColor: BUYER_COLORS.forest,
    backgroundColor: BUYER_COLORS.paper,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.48)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 17.5,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
  },
  modalSub: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    fontWeight: '600',
  },
  modalBody: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
    lineHeight: 19,
  },
  aboutBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoBox: {
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.lineSoft,
    padding: 12,
    gap: 2,
  },
  infoBoxLabel: { fontSize: 11, color: BUYER_COLORS.muted, fontWeight: '600' },
  infoBoxVal: { fontSize: 14, color: BUYER_COLORS.ink, fontWeight: '700' },
  langRow: {
    flexDirection: 'row',
    gap: 8,
  },
  langChip: {
    flex: 1,
    height: 40,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langChipActive: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  langText: { fontSize: 13, fontWeight: '600', color: BUYER_COLORS.ink },
  langTextActive: { color: '#FFFFFF', fontWeight: '700' },
  modalLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BUYER_COLORS.lineSoft,
  },
  modalLinkText: { fontSize: 14, fontWeight: '700', color: BUYER_COLORS.forest },
  modalSecondaryBtn: {
    height: 44,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryText: { fontSize: 14, fontWeight: '700', color: BUYER_COLORS.forest },
  modalPrimaryBtn: {
    height: 44,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
