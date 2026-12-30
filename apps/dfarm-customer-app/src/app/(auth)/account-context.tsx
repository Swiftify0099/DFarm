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
import type { UnifiedAccountContext } from '../../types/unifiedAuth';

export default function AccountContextScreen() {
  const router = useRouter();
  const contexts = useUnifiedLoginDraftStore((s) => s.contexts);
  const proofToken = useUnifiedLoginDraftStore((s) => s.proofToken);
  const { selectContext, isSelectingContext } = useUnifiedAuth();
  const { t } = useCustomerTranslation();

  const selectable = contexts.filter((c) => c.isSelectable);
  const [selectedId, setSelectedId] = useState<string>(selectable[0]?.contextId || '');
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async (contextOverride?: UnifiedAccountContext) => {
    const targetId = contextOverride?.contextId || selectedId;
    if (!targetId) {
      setError(t('authStaffSelectRequiredErr'));
      return;
    }
    setError(null);
    try {
      const issued = await selectContext({
        contextId: targetId,
        proofToken,
      });
      if (issued.actorType === 'STAFF') {
        router.replace('/(staff)' as any);
      } else if (issued.role === 'MILK_BUYER') {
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
        title={t('chooseContextTitle')}
        subtitle={t('appBrandName')}
        onBack={() => router.replace('/(auth)/unified-login' as any)}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.subtitle}>{t('chooseContextSubtitle')}</Text>

        {error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {selectable.length === 0 ? (
          <ClayCard variant="raised" style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              {t('authEmptyContextsMsg')}
            </Text>
            <ClayButton
              title={t('authBackToSignInBtn')}
              onPress={() => router.replace('/(auth)/unified-login' as any)}
              variant="primary"
            />
          </ClayCard>
        ) : (
          <>
            {selectable.map((ctx) => {
              const isSelected = ctx.contextId === selectedId;
              const isStaff = ctx.contextType === 'STAFF';
              const isBuyer = ctx.contextType === 'BUYER';
              return (
                <Pressable
                  key={ctx.contextId}
                  onPress={() => setSelectedId(ctx.contextId)}
                  style={({ pressed }) => [pressed && { opacity: 0.9 }]}
                >
                  <ClayCard
                    variant={isSelected ? 'orange' : 'raised'}
                    style={[styles.contextCard, isSelected && styles.contextCardSelected]}
                  >
                    <View style={styles.badgeRow}>
                      <ClayBadge
                        label={
                          isStaff
                            ? t('staffContextBadge')
                            : isBuyer
                              ? t('buyerContextBadge')
                              : t('farmerContextBadge')
                        }
                        variant={isStaff ? 'orange' : isBuyer ? 'cow' : 'success'}
                      />
                      <Text style={styles.roleText}>
                        {t(getRoleDisplayTranslationKey(ctx.role))}
                      </Text>
                    </View>

                    <Text style={styles.dairyName}>{ctx.dairyName || t('ctxModalDairyFallback')}</Text>
                    <Text style={styles.scopeText}>
                      {ctx.displayName}
                      {ctx.dairyCode ? ` · ${ctx.dairyCode}` : ''}
                      {ctx.centerName ? ` · ${ctx.centerName}` : ''}
                      {ctx.farmerCode ? ` · #${ctx.farmerCode}` : ''}
                    </Text>
                  </ClayCard>
                </Pressable>
              );
            })}

            <ClayButton
              title={t('continueWithContextBtn')}
              onPress={() => handleContinue()}
              loading={isSelectingContext}
              variant="primary"
              size="lg"
              style={{ marginTop: 8 }}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 20, gap: 14, paddingBottom: 40 },
  subtitle: { ...DFARM_TYPOGRAPHY.bodyLg, color: DFARM_COLORS.secondaryText, lineHeight: 20 },
  contextCard: {
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    gap: 6,
  },
  contextCardSelected: {
    borderColor: DFARM_COLORS.primaryOrange,
  },
  badgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roleText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  dairyName: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
    marginTop: 2,
  },
  scopeText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
  },
  errorBanner: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  errorText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
  emptyCard: { gap: 14, padding: 18 },
  emptyText: { ...DFARM_TYPOGRAPHY.bodyLg, color: DFARM_COLORS.secondaryText },
});
