import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

export default function BuyerProfileScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({ enableContextsQuery: Boolean(session?.token) });
  const { t, locale, setLocale } = useCustomerTranslation();
  const [switchOpen, setSwitchOpen] = useState(false);

  const selectableCount = (availableContexts?.selectableContexts || []).length;

  const handleLogout = async () => {
    useBuyerCartStore.getState().clearCart();
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>Buyer Profile</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="raised" style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {String(session?.fullName || 'B').charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <ClayBadge label={t('buyerContextBadge')} variant="forest" />
            <Text style={styles.name}>{session?.fullName || t('roleMilkBuyerLabel')}</Text>
            <Text style={styles.meta}>{session?.phoneNumber || '—'}</Text>
            <Text style={styles.meta}>Dairy: {session?.dairyName || '—'}</Text>
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.menuCard}>
          <Pressable
            onPress={() => router.push('/(buyer)/addresses' as any)}
            style={styles.menuRow}
          >
            <Text style={styles.menuLabel}>Saved Delivery Addresses</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(buyer)/orders' as any)}
            style={styles.menuRow}
          >
            <Text style={styles.menuLabel}>My Orders</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(buyer)/subscriptions' as any)}
            style={styles.menuRow}
          >
            <Text style={styles.menuLabel}>Milk Subscriptions</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(buyer)/notifications' as any)}
            style={styles.menuRow}
          >
            <Text style={styles.menuLabel}>Notifications</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </ClayCard>

        <ClayCard variant="raised" style={styles.menuCard}>
          <Text style={styles.langHeading}>Language</Text>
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
        </ClayCard>

        {selectableCount > 1 ? (
          <ClayButton
            title={t('switchContextAction')}
            variant="secondary"
            size="md"
            onPress={() => setSwitchOpen(true)}
          />
        ) : null}

        <ClayButton
          title={t('buyerPlaceholderSignOutBtn')}
          variant="primary"
          size="md"
          onPress={handleLogout}
        />
      </ScrollView>

      <ContextSwitchModal visible={switchOpen} onClose={() => setSwitchOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  title: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.forest },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  profileCard: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 14 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: DFARM_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  name: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  meta: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted },
  menuCard: { padding: 12, gap: 4 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  menuLabel: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  chevron: { fontSize: 20, color: DFARM_COLORS.muted },
  langHeading: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest, padding: 6 },
  langRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 6, paddingBottom: 6 },
  langChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  langChipActive: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  langText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.ink },
  langTextActive: { color: '#FFFFFF' },
});
