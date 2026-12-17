import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_TYPOGRAPHY } from './theme';
import { LocationPinIcon } from '../assets/vectors/LocationAssets';
import { formatLocalizedDistance } from '../features/i18n/formatters';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';

export interface DistanceBadgeProps {
  distanceKm?: number | null;
  style?: StyleProp<ViewStyle>;
}

export const DistanceBadge: React.FC<DistanceBadgeProps> = ({ distanceKm, style }) => {
  const { locale } = useCustomerTranslation();
  if (distanceKm === undefined || distanceKm === null) return null;

  const label = formatLocalizedDistance(distanceKm, locale);

  return (
    <View style={[styles.badge, style]}>
      <LocationPinIcon size={14} color={DFARM_COLORS.forest} />
      <Text style={styles.text}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.sageSoft,
    borderColor: DFARM_COLORS.sage,
    borderWidth: 1,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: DFARM_RADIUS.pill,
    gap: 3,
  },
  text: {
    ...DFARM_TYPOGRAPHY.badge,
    color: DFARM_COLORS.forest,
    fontWeight: '700',
  },
});
