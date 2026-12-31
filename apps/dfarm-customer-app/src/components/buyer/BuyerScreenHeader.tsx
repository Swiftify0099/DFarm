import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BuyerBackIcon } from './BuyerIcons';
import { BUYER_COLORS } from './buyerTheme';

export interface BuyerScreenHeaderProps {
  title: string;
  onBack?: () => void;
  rightElement?: React.ReactNode;
  backAccessibilityLabel?: string;
  borderBottom?: boolean;
}

export const BuyerScreenHeader: React.FC<BuyerScreenHeaderProps> = ({
  title,
  onBack,
  rightElement,
  backAccessibilityLabel = 'Go back',
  borderBottom = false,
}) => {
  return (
    <View style={[styles.header, borderBottom && styles.headerBorder]}>
      <View style={styles.leftRow}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={10}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={backAccessibilityLabel}
          >
            <BuyerBackIcon size={22} color={BUYER_COLORS.ink} />
          </Pressable>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {rightElement ? <View style={styles.rightRow}>{rightElement}</View> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 10,
    minHeight: 50,
    backgroundColor: BUYER_COLORS.ivory,
  },
  headerBorder: {
    borderBottomWidth: 1,
    borderBottomColor: BUYER_COLORS.lineSoft,
  },
  leftRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
