import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { BUYER_COLORS } from './buyerTheme';
import { BuyerStorefrontIcon } from './BuyerIcons';

const DDFARM_LOGO = require('../../../assets/branding/ddfarm-logo-header.png');

export const DFarmCircularEmblem: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <View
    style={[
      styles.emblemWrap,
      {
        width: size,
        height: size,
        borderRadius: size / 2,
      },
    ]}
  >
    <Image
      source={DDFARM_LOGO}
      resizeMode="cover"
      style={{ width: size + 2, height: size + 2 }}
      accessibilityLabel="DFarm"
    />
  </View>
);

export const BuyerSellerEmblem: React.FC<{
  ownershipType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE' | 'DAIRY';
  size?: number;
}> = ({ ownershipType, size = 28 }) => {
  if (ownershipType === 'DFARM_STORE') {
    return <DFarmCircularEmblem size={size} />;
  }
  return <BuyerStorefrontIcon size={size} />;
};

const styles = StyleSheet.create({
  emblemWrap: {
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#5B9A3A',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
