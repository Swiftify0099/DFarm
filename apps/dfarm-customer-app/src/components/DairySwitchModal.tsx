import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  ClayButton,
  ClayBadge,
} from '../design-system';
import { useAuth } from '../features/auth/useAuth';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { CustomerMembership } from '../types/auth';
import {
  DairyCenterIcon,
  LocationPinIcon,
} from '../assets/vectors/LocationAssets';

interface DairySwitchModalProps {
  visible: boolean;
  onClose: () => void;
}

export const DairySwitchModal: React.FC<DairySwitchModalProps> = ({
  visible,
  onClose,
}) => {
  const router = useRouter();
  const { t } = useCustomerTranslation();
  const {
    session,
    memberships,
    isLoadingMemberships,
    isMembershipsError,
    refetchMemberships,
    switchDairy,
    isSwitchingDairy,
  } = useAuth();
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelect = async (membership: CustomerMembership) => {
    if (membership.membershipStatus !== 'APPROVED') {
      if (membership.membershipStatus === 'PENDING_APPROVAL') {
        onClose();
        router.push({
          pathname: '/(onboarding)/pending-approval',
          params: {
            dairyName: membership.dairyName,
            customerId: membership.tenantCustomerId || membership.id,
            farmerCode: membership.farmerCode || undefined,
          },
        });
        return;
      }
      return;
    }

    if (session?.dairyId === membership.organizationId) {
      onClose();
      return;
    }

    try {
      setErrorMsg(null);
      setSwitchingId(membership.organizationId);
      await switchDairy({ dairyId: membership.organizationId });
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        t('dairySwitchFailedMsg')
      );
    } finally {
      setSwitchingId(null);
    }
  };

  const handleAddNew = () => {
    onClose();
    router.push('/(onboarding)/dairy-discovery');
  };

  const handleViewAll = () => {
    onClose();
    router.push('/(auth)/select-dairy');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheetContainer}>
          <View style={styles.indicatorBar} />

          <View style={styles.sheetHeader}>
            <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
              <Text style={styles.sheetTitle}>{t('dairySwitchTitle')}</Text>
              <Text style={styles.sheetSubtitle}>{t('dairySwitchSubtitle')}</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('commonClose')}
              style={styles.closeBtn}
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </Pressable>
          </View>

          {errorMsg && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          <ScrollView style={styles.listScroll} showsVerticalScrollIndicator={false}>
            {(() => {
              const safeMemberships = Array.isArray(memberships) ? memberships : [];
              return (
                <>
                  {isLoadingMemberships && safeMemberships.length === 0 ? (
                    <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                      <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
                      <Text style={[styles.itemAddress, { marginTop: 8 }]}>
                        {t('loading')}
                      </Text>
                    </View>
                  ) : isMembershipsError && safeMemberships.length === 0 ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>
                        {t('dairySwitchFailedMsg')}
                      </Text>
                      <ClayButton
                        title={t('stateTryAgainBtn')}
                        variant="secondary"
                        onPress={() => {
                          refetchMemberships();
                        }}
                      />
                    </View>
                  ) : null}
                  {safeMemberships.map((m) => {
                    const isCurrent = session?.dairyId === m.organizationId;
                    const isApproved = m.membershipStatus === 'APPROVED';
                    const isPending = m.membershipStatus === 'PENDING_APPROVAL';

                    const badgeVariant = isApproved
                      ? ('success' as const)
                      : isPending
                      ? ('brass' as const)
                      : ('neutral' as const);

                    return (
                      <Pressable
                        key={m.id || m.organizationId}
                        onPress={() => handleSelect(m)}
                        style={({ pressed }) => [
                          styles.itemCard,
                          isCurrent && styles.activeItemCard,
                          pressed && styles.pressed,
                        ]}
                      >
                  <View style={styles.itemIcon}>
                    <DairyCenterIcon size={20} />
                  </View>

                  <View style={styles.itemInfo}>
                    <View style={styles.itemNameRow}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {m.dairyName}
                      </Text>
                      {isCurrent && (
                        <View style={styles.activePill}>
                          <Text style={styles.activePillText}>{t('commonActiveBadge')}</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.itemSubRow}>
                      <LocationPinIcon size={12} />
                      <Text style={styles.itemAddress} numberOfLines={2}>
                        {m.dairyAddress || m.centerName || t('ctxModalDairyFallback')}
                      </Text>
                      <Text style={styles.dotSeparator}>•</Text>
                      <Text style={styles.itemCode}>
                        {m.farmerCode || (isApproved ? 'C-100' : t('commonPendingBadge'))}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.itemBadgeCol}>
                    <ClayBadge
                      label={
                        isApproved
                          ? t('commonApprovedBadge')
                          : isPending
                          ? t('commonPendingBadge')
                          : m.membershipStatus
                      }
                      variant={badgeVariant}
                    />
                    {switchingId === m.organizationId && (
                      <ActivityIndicator
                        size="small"
                        color={DFARM_COLORS.forest}
                        style={{ marginTop: 4 }}
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
                </>
              );
            })()}

            <View style={styles.divider} />

            <ClayButton
              title={t('dairySwitchJoinAnotherBtn')}
              variant="secondary"
              onPress={handleAddNew}
            />

            <Pressable onPress={handleViewAll} style={styles.viewAllBtn}>
              <Text style={styles.viewAllText}>{t('chooseContextTitle')}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  backdrop: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: DFARM_COLORS.paper,
    borderTopLeftRadius: DFARM_RADIUS.lg,
    borderTopRightRadius: DFARM_RADIUS.lg,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: '80%',
    ...DFARM_SHADOWS.clayCard,
  },
  indicatorBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: DFARM_COLORS.line,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  sheetSubtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 16,
    color: DFARM_COLORS.muted,
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.errorBorder,
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    textAlign: 'center',
  },
  listScroll: {
    marginBottom: 8,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.md,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  activeItemCard: {
    borderColor: DFARM_COLORS.forest,
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1.5,
  },
  pressed: {
    opacity: 0.8,
  },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  itemInfo: {
    flex: 1,
    marginRight: 8,
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemName: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.ink,
    fontWeight: '700',
    flex: 1,
  },
  activePill: {
    backgroundColor: DFARM_COLORS.successBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 6,
  },
  activePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: DFARM_COLORS.success,
  },
  itemSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  itemAddress: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.muted,
    marginLeft: 3,
    maxWidth: 130,
  },
  dotSeparator: {
    marginHorizontal: 4,
    color: DFARM_COLORS.muted,
    fontSize: 10,
  },
  itemCode: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
  itemBadgeCol: {
    alignItems: 'flex-end',
  },
  divider: {
    height: 1,
    backgroundColor: DFARM_COLORS.rowDivider,
    marginVertical: 14,
  },
  viewAllBtn: {
    alignSelf: 'center',
    marginTop: 14,
    paddingVertical: 6,
  },
  viewAllText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.forest,
    fontWeight: '700',
  },
});
