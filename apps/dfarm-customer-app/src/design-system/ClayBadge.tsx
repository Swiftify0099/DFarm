import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_TYPOGRAPHY } from './theme';

export type ClayBadgeVariant =
  | 'cow'
  | 'buffalo'
  | 'success'
  | 'pending'
  | 'warning'
  | 'error'
  | 'orange'
  | 'neutral'
  | 'forest'
  | 'brass'
  | 'sage'
  | 'info';

export interface ClayBadgeProps {
  label: string;
  variant?: ClayBadgeVariant;
  style?: StyleProp<ViewStyle>;
  icon?: React.ReactNode;
}

export const ClayBadge: React.FC<ClayBadgeProps> = ({
  label,
  variant = 'neutral',
  style,
  icon,
}) => {
  const getBadgeStyle = () => {
    switch (variant) {
      case 'cow':
        return {
          container: { backgroundColor: DFARM_COLORS.cowTagBg, borderColor: DFARM_COLORS.warningBorder },
          text: { color: DFARM_COLORS.cowTag },
        };
      case 'buffalo':
      case 'info':
        return {
          container: { backgroundColor: DFARM_COLORS.buffaloTagBg, borderColor: DFARM_COLORS.infoBorder },
          text: { color: DFARM_COLORS.buffaloTag },
        };
      case 'success':
        return {
          container: { backgroundColor: DFARM_COLORS.successBg, borderColor: DFARM_COLORS.successBorder },
          text: { color: DFARM_COLORS.success },
        };
      case 'pending':
      case 'warning':
        return {
          container: { backgroundColor: DFARM_COLORS.warningBg, borderColor: DFARM_COLORS.warningBorder },
          text: { color: DFARM_COLORS.warning },
        };
      case 'error':
        return {
          container: { backgroundColor: DFARM_COLORS.errorBg, borderColor: DFARM_COLORS.errorBorder },
          text: { color: DFARM_COLORS.error },
        };
      case 'brass':
        return {
          container: { backgroundColor: DFARM_COLORS.brassPale, borderColor: DFARM_COLORS.brassBorder },
          text: { color: DFARM_COLORS.brassInk },
        };
      case 'forest':
        return {
          container: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.evergreen },
          text: { color: '#FFFFFF' },
        };
      case 'orange':
      case 'sage':
        return {
          container: { backgroundColor: DFARM_COLORS.sageSoft, borderColor: DFARM_COLORS.sage },
          text: { color: DFARM_COLORS.forest },
        };
      case 'neutral':
      default:
        return {
          container: { backgroundColor: DFARM_COLORS.paperMuted, borderColor: DFARM_COLORS.line },
          text: { color: DFARM_COLORS.muted },
        };
    }
  };

  const badgeTheme = getBadgeStyle();

  return (
    <View style={[styles.badge, badgeTheme.container, style]}>
      <View style={styles.specular} />
      {icon && <View style={styles.iconMargin}>{icon}</View>}
      <Text style={[styles.text, badgeTheme.text]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexShrink: 1,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  text: {
    ...DFARM_TYPOGRAPHY.badge,
    fontWeight: '700',
    flexShrink: 1,
  },
  iconMargin: {
    marginRight: 4,
  },
  specular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
});
