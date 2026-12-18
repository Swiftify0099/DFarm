import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayModal,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../design-system';
import { SecurityShieldSolidIcon } from '../assets/vectors/DashboardIcons';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { useStaffConnectivity } from '../features/realtime/useStaffConnectivity';

export function useBusinessOnlineStatus() {
  const { status } = useStaffConnectivity(false);
  const [navOffline, setNavOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    const syncNav = () => {
      setNavOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    };
    window.addEventListener('online', syncNav);
    window.addEventListener('offline', syncNav);
    return () => {
      window.removeEventListener('online', syncNav);
      window.removeEventListener('offline', syncNav);
    };
  }, []);

  const currentNavOffline =
    navOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
  return {
    isOffline: currentNavOffline || status === 'OFFLINE',
    connectivityStatus: currentNavOffline ? ('OFFLINE' as const) : status,
  };
}

export const OfflineSensitiveNoticeBanner: React.FC<{ visible?: boolean }> = ({
  visible,
}) => {
  const { t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const shouldShow = visible ?? isOffline;
  if (!shouldShow) return null;

  return (
    <View testID="offline-sensitive-banner">
      <ClayCard variant="inset" style={styles.offlineCard}>
        <View style={styles.bannerHeader}>
          <SecurityShieldSolidIcon size={18} color={DFARM_COLORS.brassInk} />
          <Text style={styles.offlineTitle}>{t('offlineSensitiveBannerTitle')}</Text>
        </View>
        <Text style={styles.offlineDesc}>{t('offlineSensitiveBannerDesc')}</Text>
      </ClayCard>
    </View>
  );
};

export const OperationFeedbackBanner: React.FC<{
  successMessage?: string | null;
  errorMessage?: string | null;
  onDismiss?: () => void;
}> = ({ successMessage, errorMessage, onDismiss }) => {
  const { t } = useCustomerTranslation();
  if (!successMessage && !errorMessage) return null;

  const isError = Boolean(errorMessage);
  return (
    <ClayCard
      variant="inset"
      style={[styles.feedbackCard, isError ? styles.feedbackError : styles.feedbackSuccess]}
    >
      <View style={styles.feedbackRow}>
        <ClayBadge
          label={isError ? t('modShellErrorTitle') : t('opsSuccessTitle')}
          variant={isError ? 'error' : 'success'}
        />
        {onDismiss ? (
          <ClayButton title={t('opsCloseBtn')} variant="outline" size="sm" onPress={onDismiss} />
        ) : null}
      </View>
      <Text style={[styles.feedbackText, isError && styles.feedbackErrorText]}>
        {errorMessage || successMessage}
      </Text>
    </ClayCard>
  );
};

export const OperationConfirmModal: React.FC<{
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  confirmVariant?: 'primary' | 'danger' | 'secondary';
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({
  visible,
  title,
  message,
  confirmLabel,
  confirmVariant = 'primary',
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const { t } = useCustomerTranslation();
  return (
    <ClayModal visible={visible} onClose={onCancel} title={title}>
      <View style={styles.modalBody}>
        <Text style={styles.modalMessage}>{message}</Text>
        <View style={styles.modalActions}>
          <ClayButton
            title={t('opsCancelBtn')}
            variant="outline"
            size="md"
            onPress={onCancel}
            disabled={loading}
            style={styles.modalBtn}
          />
          <ClayButton
            title={loading ? t('opsProcessingLabel') : confirmLabel || t('opsConfirmBtn')}
            variant={confirmVariant}
            size="md"
            onPress={onConfirm}
            loading={loading}
            style={styles.modalBtn}
          />
        </View>
      </View>
    </ClayModal>
  );
};

const styles = StyleSheet.create({
  offlineCard: {
    padding: 12,
    gap: 6,
    backgroundColor: DFARM_COLORS.brassPale,
    borderColor: DFARM_COLORS.brass,
    borderWidth: 1,
    borderRadius: DFARM_RADIUS.md,
  },
  bannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offlineTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.brassInk,
    flexShrink: 1,
  },
  offlineDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    lineHeight: 18,
  },
  feedbackCard: {
    padding: 12,
    gap: 8,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderColor: DFARM_COLORS.forest,
  },
  feedbackError: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderColor: DFARM_COLORS.errorBorder,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  feedbackText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    lineHeight: 18,
  },
  feedbackErrorText: {
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
  modalBody: {
    gap: 14,
  },
  modalMessage: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.ink,
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalBtn: {
    flex: 1,
  },
});
