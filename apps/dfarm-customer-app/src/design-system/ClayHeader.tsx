import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS, DFARM_TYPOGRAPHY } from './theme';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';

export interface ClayHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  leftElement?: React.ReactNode;
  rightElement?: React.ReactNode;
  surface?: 'paper' | 'ivory';
  showBrandDot?: boolean;
}

export const ClayHeader: React.FC<ClayHeaderProps> = ({
  title,
  subtitle,
  onBack,
  leftElement,
  rightElement,
  surface = 'paper',
  showBrandDot = false,
}) => {
  const { t } = useCustomerTranslation();
  return (
    <View
      style={[
        styles.header,
        surface === 'ivory' ? styles.headerIvory : styles.headerPaper,
      ]}
    >
      <View style={styles.leftRow}>
        {onBack && (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={t('navGoBackA11y')}
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.backButtonPressed,
            ]}
          >
            <Text style={styles.backArrow}>←</Text>
          </Pressable>
        )}
        {leftElement && <View style={styles.leftAccessory}>{leftElement}</View>}
        <View style={styles.titleColumn}>
          <View style={styles.titleRow}>
            {showBrandDot && <View style={styles.brandDot} />}
            <Text style={styles.title} numberOfLines={2}>
              {title}
            </Text>
          </View>
          {subtitle && (
            <Text style={styles.subtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>
      </View>
      {rightElement && <View style={styles.rightContainer}>{rightElement}</View>}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  headerPaper: {
    backgroundColor: DFARM_COLORS.paper,
  },
  headerIvory: {
    backgroundColor: DFARM_COLORS.ivory,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  leftAccessory: {
    marginRight: 10,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    ...DFARM_SHADOWS.subtleTile,
  },
  backButtonPressed: {
    transform: [{ scale: 0.94 }],
  },
  backArrow: {
    fontSize: 20,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  titleColumn: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: DFARM_COLORS.brass,
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.forest,
    flexShrink: 1,
  },
  subtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    marginTop: 2,
  },
  rightContainer: {
    marginLeft: 8,
  },
});
