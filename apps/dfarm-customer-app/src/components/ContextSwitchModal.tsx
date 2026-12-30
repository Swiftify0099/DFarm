import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayModal,
  ClayBadge,
} from '../design-system';
import { useUnifiedAuth } from '../features/auth/unified/useUnifiedAuth';
import { getRoleDisplayTranslationKey } from '../features/auth/unified/permissions';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { useAuth } from '../features/auth/useAuth';

export interface ContextSwitchModalProps {
  visible: boolean;
  onClose: () => void;
}

export const ContextSwitchModal: React.FC<ContextSwitchModalProps> = ({ visible, onClose }) => {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const { availableContexts, isLoadingContexts, selectContext, isSelectingContext } = useUnifiedAuth({
    enableContextsQuery: visible && Boolean(session?.token),
  });
  const [error, setError] = useState<string | null>(null);

  const contexts = availableContexts?.selectableContexts || [];

  const handleSelect = async (contextId: string) => {
    setError(null);
    try {
      const issued = await selectContext({ contextId });
      onClose();
      if (issued.actorType === 'STAFF') {
        router.replace('/(staff)' as any);
      } else if (String(issued.role || '').toUpperCase() === 'MILK_BUYER') {
        router.replace('/(buyer)' as any);
      } else {
        router.replace('/(main)');
      }
    } catch (err: any) {
      setError(err?.message || t('ctxModalSwitchFailed'));
    }
  };

  return (
    <ClayModal
      visible={visible}
      onClose={onClose}
      title={t('chooseContextTitle')}
      subtitle={t('chooseContextSubtitle')}
    >
      <View style={styles.list}>
        {isLoadingContexts && (
          <ActivityIndicator size="small" color={DFARM_COLORS.primaryOrange} style={{ marginVertical: 14 }} />
        )}

        {error && <Text style={styles.errorText}>{error}</Text>}

        {contexts.map((ctx) => {
          const isCurrent =
            ctx.actorType === session?.actorType &&
            ctx.organizationId === session?.dairyId &&
            ctx.role === session?.role &&
            (ctx.centerId ?? null) === (session?.centerId ?? null);
          return (
            <Pressable
              key={ctx.contextId}
              disabled={isSelectingContext || isCurrent}
              onPress={() => handleSelect(ctx.contextId)}
              style={[styles.card, isCurrent && styles.cardCurrent]}
            >
              <View style={styles.topRow}>
                <ClayBadge
                  label={
                    ctx.contextType === 'STAFF'
                      ? t('staffContextBadge')
                      : ctx.contextType === 'BUYER'
                        ? t('buyerContextBadge')
                        : t('farmerContextBadge')
                  }
                  variant={
                    ctx.contextType === 'STAFF'
                      ? 'orange'
                      : ctx.contextType === 'BUYER'
                        ? 'cow'
                        : 'success'
                  }
                />
                {isCurrent && <ClayBadge label={t('commonActiveBadge')} variant="neutral" />}
              </View>
              <Text style={styles.dairyName}>{ctx.dairyName || t('ctxModalDairyFallback')}</Text>
              <Text style={styles.roleMeta}>
                {t(getRoleDisplayTranslationKey(ctx.role))}
                {ctx.centerName ? ` · ${ctx.centerName}` : ''}
                {ctx.farmerCode ? ` · ${t('ctxModalCodePrefix')} ${ctx.farmerCode}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ClayModal>
  );
};

const styles = StyleSheet.create({
  list: { gap: 10 },
  card: {
    padding: 12,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
    backgroundColor: DFARM_COLORS.surfaceWhite,
    gap: 4,
  },
  cardCurrent: {
    backgroundColor: DFARM_COLORS.peach,
    borderColor: DFARM_COLORS.primaryOrange,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dairyName: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
    marginTop: 4,
  },
  roleMeta: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.error,
  },
});
