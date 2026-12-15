import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_TYPOGRAPHY } from '../design-system';
import { useCustomerTranslation, type CustomerLocale } from '../features/i18n/useCustomerLanguage';
import { secureStorage } from '../services/secure-storage';

const LOCALE_OPTIONS: Array<{ code: CustomerLocale; label: string }> = [
  { code: 'mr', label: 'मराठी' },
  { code: 'en', label: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
];

export interface LanguageSelectorBarProps {
  compact?: boolean;
}

export const LanguageSelectorBar: React.FC<LanguageSelectorBarProps> = ({ compact = false }) => {
  const { locale, setLocale } = useCustomerTranslation();

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      {LOCALE_OPTIONS.map((opt) => {
        const isActive = locale === opt.code;
        return (
          <Pressable
            key={opt.code}
            accessibilityRole="button"
            accessibilityLabel={`Select ${opt.label} language`}
            onPress={() => {
              setLocale(opt.code);
              secureStorage.setPreferredLocale(opt.code).catch(() => {});
            }}
            style={[
              styles.pill,
              compact && styles.pillCompact,
              isActive && styles.pillActive,
            ]}
          >
            <Text style={[styles.text, isActive && styles.textActive]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: DFARM_COLORS.peach,
    borderRadius: DFARM_RADIUS.pill,
    padding: 4,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
    gap: 4,
  },
  containerCompact: {
    padding: 3,
  },
  pill: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: DFARM_RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillCompact: {
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  pillActive: {
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  text: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  textActive: {
    color: '#FFFFFF',
  },
});
