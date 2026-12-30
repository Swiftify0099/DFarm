import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayHeader,
} from '../../design-system';
import {
  useUnifiedAuth,
  useUnifiedLoginDraftStore,
} from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { getRoleDisplayTranslationKey } from '../../features/auth/unified/permissions';
import { extractApiErrorMessage } from '../../utils/apiError';

export default function StaffDairySelectScreen() {
  const router = useRouter();
  const contexts = useUnifiedLoginDraftStore((s) => s.contexts);
  const proofToken = useUnifiedLoginDraftStore((s) => s.proofToken);
  const { selectContext, isSelectingContext } = useUnifiedAuth();
  const { t } = useCustomerTranslation();

  const staffContexts = contexts.filter((c) => c.contextType === 'STAFF' && c.isSelectable);
  const [selectedId, setSelectedId] = useState<string>(staffContexts[0]?.contextId || '');
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!selectedId) {
      setError(t('authStaffSelectRequiredErr'));
      return;
    }
    setError(null);
    try {
      const session = await selectContext({ contextId: selectedId, proofToken });
      if (session.actorType === 'STAFF') {
        router.replace('/(staff)' as any);
      } else if (session.role === 'MILK_BUYER') {
        router.replace('/(buyer)' as any);
      } else {
        router.replace('/(main)');
      }
    } catch (err: any) {
      setError(extractApiErrorMessage(err, t('authSwitchAccountErr')));
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('chooseStaffDairyTitle')}
        subtitle={t('authStaffHeaderSub')}
        onBack={() => router.replace('/(auth)/unified-login' as any)}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.subtitle}>{t('chooseStaffDairySubtitle')}</Text>

        {error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {staffContexts.map((ctx) => {
          const isSelected = ctx.contextId === selectedId;
          return (
            <Pressable key={ctx.contextId} onPress={() => setSelectedId(ctx.contextId)}>
              <ClayCard
                variant={isSelected ? 'orange' : 'raised'}
                style={[styles.card, isSelected && styles.cardSelected]}
              >
                <View style={styles.topRow}>
                  <ClayBadge label={t(getRoleDisplayTranslationKey(ctx.role))} variant="orange" />
                  {ctx.dairyCode && <ClayBadge label={ctx.dairyCode} variant="neutral" />}
                </View>
                <Text style={styles.dairyName}>{ctx.dairyName || t('authStaffDairyFallbackName')}</Text>
                <Text style={styles.centerText}>
                  {ctx.centerName
                    ? `${t('authStaffCenterScopeLabel')}: ${ctx.centerName}`
                    : t('authStaffAllCentersLabel')}
                </Text>
              </ClayCard>
            </Pressable>
          );
        })}

        <ClayButton
          title={t('continueWithContextBtn')}
          onPress={handleConfirm}
          loading={isSelectingContext}
          variant="primary"
          size="lg"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 20, gap: 14, paddingBottom: 40 },
  subtitle: { ...DFARM_TYPOGRAPHY.bodyLg, color: DFARM_COLORS.secondaryText, lineHeight: 20 },
  card: {
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    gap: 6,
  },
  cardSelected: { borderColor: DFARM_COLORS.primaryOrange },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dairyName: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.primaryText, marginTop: 4 },
  centerText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText },
  errorBanner: { backgroundColor: DFARM_COLORS.errorBg, borderRadius: DFARM_RADIUS.sm, padding: 12 },
  errorText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
});
