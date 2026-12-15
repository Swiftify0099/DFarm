import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';
import { DFARM_COLORS, ClayHeader } from '../../design-system';
import { DeviceSecurityView } from '../../components/DeviceSecurityView';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function StaffSecurityScreen() {
  const { t } = useCustomerTranslation();

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('accountSecurityTitle')}
        subtitle={t('accountSecuritySubtitle')}
      />
      <DeviceSecurityView />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
});
