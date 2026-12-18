import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiClient } from '../../services/api-client';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayButton,
  ClayInput,
  ClayBadge,
  ClayHeader,
  AnimalSelector,
  AnimalType,
} from '../../design-system';
import { DairyCenterIcon } from '../../assets/vectors/LocationAssets';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function RegisterScreen() {
  const router = useRouter();
  const { t } = useCustomerTranslation();
  const params = useLocalSearchParams<{
    dairyId?: string;
    dairyName?: string;
    village?: string;
    mobileNumber?: string;
  }>();

  const dairyId = params.dairyId || '';
  const dairyName = params.dairyName || t('onbPendingDefaultDairy');
  const mobileNumber = params.mobileNumber || '';

  const [fullName, setFullName] = useState('');
  const [village, setVillage] = useState(params.village || '');
  const [milkType, setMilkType] = useState<AnimalType>('COW');
  const [consentChecked, setConsentChecked] = useState(false);

  // Bank Beneficiary details for direct payout settlement
  const [accountHolderName, setAccountHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [bankName, setBankName] = useState('');

  // Pre-warm the backend so cold-start services on Render wake up while farmer fills Step 1
  useEffect(() => {
    apiClient.get('/health/live').catch(() => {});
  }, []);

  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const validate = (): boolean => {
    const newErrors: { [key: string]: string } = {};
    if (fullName.trim().length < 3) {
      newErrors.fullName = t('onbRegNameErr');
    }
    if (village.trim().length < 2) {
      newErrors.village = t('onbRegVillageErr');
    }
    if (!consentChecked) {
      newErrors.consent = t('onbRegConsentErr');
    }

    // Bank account validation
    const cleanAccount = accountNumber.trim();
    const cleanConfirm = confirmAccountNumber.trim();
    const cleanIfsc = ifscCode.trim().toUpperCase();

    if (!cleanAccount || cleanAccount.length < 9 || cleanAccount.length > 18) {
      newErrors.accountNumber = t('onbRegAccDigitsErr');
    } else if (cleanAccount !== cleanConfirm) {
      newErrors.confirmAccountNumber = t('onbRegAccMismatchErr');
    }

    const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    if (!cleanIfsc || !ifscRegex.test(cleanIfsc)) {
      newErrors.ifscCode = t('onbRegIfscErr');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (!validate()) return;
    const cleanAccount = accountNumber.trim();
    const cleanConfirm = confirmAccountNumber.trim();
    const cleanIfsc = ifscCode.trim().toUpperCase();

    router.push({
      pathname: '/(onboarding)/face-enroll',
      params: {
        dairyId,
        dairyName,
        fullName: fullName.trim(),
        village: village.trim(),
        milkSupplyType: milkType,
        mobileNumber,
        bankName: bankName.trim() || 'Cooperative Bank',
        accountNumber: cleanAccount,
        confirmAccountNumber: cleanConfirm,
        ifscCode: cleanIfsc,
        accountHolderName: accountHolderName.trim() || fullName.trim(),
      },
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('onbRegHeaderTitle')}
        subtitle={t('onbRegNavSub')}
        onBack={() => router.back()}
      />

      {/* Step Progress Tracker */}
      <View style={styles.progressContainer}>
        <View style={styles.stepTrack}>
          <View style={styles.stepActiveBar} />
        </View>
        <View style={styles.stepLabelsRow}>
          <Text style={styles.stepActiveLabel}>{t('onbRegStep1Personal')}</Text>
          <Text style={styles.stepInactiveLabel}>{t('onbRegStep2Biometric')}</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          showsVerticalScrollIndicator={false}
        >
          {/* Selected Dairy Affiliation Certificate */}
          <ClayCard variant="highlight" style={styles.dairyAffiliationCard}>
            <View style={styles.dairyHeaderRow}>
              <View style={styles.dairyBadgeWrapper}>
                <DairyCenterIcon size={28} />
                <ClayBadge label={t('onbRegAffiliatedBadge')} variant="orange" />
              </View>
              <Pressable
                onPress={() => router.back()}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Text style={styles.changeDairyText}>{t('onbRegChangeBtn')}</Text>
              </Pressable>
            </View>
            <Text style={styles.affiliatedDairyName}>{dairyName}</Text>
            {params.village && (
              <Text style={styles.affiliatedVillage}>
                📍 {t('onbRegCenterLocPrefix')} {params.village}
              </Text>
            )}
          </ClayCard>

          {/* Registration Details Form Card */}
          <ClayCard variant="raised" style={styles.formCard}>
            <ClayInput
              label={t('onbRegFullNameLabelEx')}
              placeholder={t('onbRegFullNamePlaceholderEx')}
              value={fullName}
              onChangeText={(text) => {
                setFullName(text);
                if (errors.fullName) {
                  setErrors((prev) => ({ ...prev, fullName: '' }));
                }
              }}
              error={errors.fullName}
            />

            <ClayInput
              label={t('onbRegVillageLabelEx')}
              placeholder={t('onbRegVillagePlaceholderEx')}
              value={village}
              onChangeText={(text) => {
                setVillage(text);
                if (errors.village) {
                  setErrors((prev) => ({ ...prev, village: '' }));
                }
              }}
              error={errors.village}
            />

            {/* Milk Supply Animals Segmented Selector */}
            <View style={styles.fieldSection}>
              <Text style={styles.fieldLabel}>{t('onbRegAnimalsLabel')}</Text>
              <AnimalSelector value={milkType} onChange={setMilkType} />
            </View>

            {/* Bank Beneficiary Details Section */}
            <View style={styles.bankHeaderRow}>
              <Text style={styles.sectionHeaderTitle}>{t('onbRegBankHeader')}</Text>
              <ClayBadge label={t('onbRegDirectPayoutBadge')} variant="success" />
            </View>

            <ClayInput
              label={t('onbRegHolderLabel')}
              placeholder={t('onbRegHolderPlaceholder')}
              value={accountHolderName}
              onChangeText={(val) => {
                setAccountHolderName(val);
                if (errors.accountHolderName) setErrors((prev) => ({ ...prev, accountHolderName: '' }));
              }}
              error={errors.accountHolderName}
            />

            <ClayInput
              label={t('onbRegBankAccLabel')}
              placeholder={t('onbRegAccountPlaceholder')}
              value={accountNumber}
              keyboardType="number-pad"
              secureTextEntry
              onChangeText={(val) => {
                setAccountNumber(val.replace(/[^0-9]/g, ''));
                if (errors.accountNumber) setErrors((prev) => ({ ...prev, accountNumber: '' }));
              }}
              error={errors.accountNumber}
            />

            <ClayInput
              label={t('onbRegConfirmAccountLabel')}
              placeholder={t('onbRegConfirmAccountPlaceholder')}
              value={confirmAccountNumber}
              keyboardType="number-pad"
              onChangeText={(val) => {
                setConfirmAccountNumber(val.replace(/[^0-9]/g, ''));
                if (errors.confirmAccountNumber) setErrors((prev) => ({ ...prev, confirmAccountNumber: '' }));
              }}
              error={errors.confirmAccountNumber}
            />

            <View style={styles.twoColumnRow}>
              <View style={styles.columnHalf}>
                <ClayInput
                  label={t('onbRegIfscLabel')}
                  placeholder={t('onbRegIfscPlaceholder')}
                  value={ifscCode}
                  autoCapitalize="characters"
                  maxLength={11}
                  onChangeText={(val) => {
                    setIfscCode(val.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                    if (errors.ifscCode) setErrors((prev) => ({ ...prev, ifscCode: '' }));
                  }}
                  error={errors.ifscCode}
                />
              </View>
              <View style={styles.columnHalf}>
                <ClayInput
                  label={t('onbRegBankNameLabel')}
                  placeholder={t('onbRegBankNamePlaceholder')}
                  value={bankName}
                  onChangeText={setBankName}
                />
              </View>
            </View>

            {/* Biometric Consent Box */}
            <Pressable
              onPress={() => {
                setConsentChecked(!consentChecked);
                if (errors.consent) {
                  setErrors((prev) => ({ ...prev, consent: '' }));
                }
              }}
              style={({ pressed }) => [
                styles.consentCard,
                consentChecked && styles.consentCardActive,
                !!errors.consent && styles.consentCardError,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  consentChecked && styles.checkboxActive,
                ]}
              >
                {consentChecked && <Text style={styles.checkmark}>✓</Text>}
              </View>
              <View style={styles.consentTextCol}>
                <Text style={styles.consentTitle}>
                  {t('onbRegConsentTitle')}
                </Text>
                <Text style={styles.consentText}>
                  {t('onbRegConsentText')}
                </Text>
              </View>
            </Pressable>
            {errors.consent && (
              <Text style={styles.consentErrorText}>⚠️ {errors.consent}</Text>
            )}

            <ClayButton
              title={t('onbRegNextBiometricBtn')}
              onPress={handleNext}
              variant="primary"
              style={styles.nextBtn}
            />
          </ClayCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.primaryCream,
  },
  flex: {
    flex: 1,
  },
  progressContainer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 4,
  },
  stepTrack: {
    height: 4,
    backgroundColor: DFARM_COLORS.border,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 6,
  },
  stepActiveBar: {
    width: '50%',
    height: '100%',
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  stepLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stepActiveLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryOrange,
  },
  stepInactiveLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 28,
  },
  dairyAffiliationCard: {
    marginBottom: 16,
    padding: 16,
  },
  dairyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dairyBadgeWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  changeDairyText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.primaryOrange,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  affiliatedDairyName: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
  },
  affiliatedVillage: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    marginTop: 2,
  },
  formCard: {
    paddingVertical: 20,
    paddingHorizontal: 16,
  },
  fieldSection: {
    marginBottom: 16,
  },
  fieldLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
    marginBottom: 6,
  },
  consentCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    padding: 14,
    marginTop: 8,
    marginBottom: 6,
    gap: 12,
  },
  consentCardActive: {
    borderColor: DFARM_COLORS.primaryOrange,
    backgroundColor: '#FFF9F5',
  },
  consentCardError: {
    borderColor: DFARM_COLORS.error,
    backgroundColor: '#FFF8F8',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: DFARM_COLORS.secondaryText,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxActive: {
    borderColor: DFARM_COLORS.primaryOrange,
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  checkmark: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  consentTextCol: {
    flex: 1,
  },
  consentTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
    marginBottom: 4,
  },
  consentText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 18,
  },
  consentErrorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '500',
    marginBottom: 12,
    marginLeft: 4,
  },
  nextBtn: {
    marginTop: 16,
  },
  pressed: {
    opacity: 0.85,
  },
  bankHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 8,
  },
  sectionHeaderTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  twoColumnRow: {
    flexDirection: 'row',
    gap: 12,
  },
  columnHalf: {
    flex: 1,
  },
});
