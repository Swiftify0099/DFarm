import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BUYER_COLORS, BUYER_SHADOWS } from './buyerTheme';

export interface BuyerTabBarRoute {
  key: string;
  name: string;
}

export interface BuyerTabBarProps {
  state: {
    index: number;
    routes: readonly BuyerTabBarRoute[];
  };
  emitter: {
    emit: (options: {
      type: 'tabPress';
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
  };
  navigateToTab: (routeKey: string) => void;
}
import {
  BuyerTabCartIcon,
  BuyerTabCategoriesIcon,
  BuyerTabHomeIcon,
  BuyerTabOrdersIcon,
  BuyerTabProfileIcon,
} from './BuyerIcons';
import { computeCartItemCount, useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

const VISIBLE_TAB_ROUTES = new Set(['index', 'explore', 'cart', 'orders', 'profile']);
const HIDE_TAB_BAR_ON_ROUTES = new Set([
  'cart',
  'product/[source]/[id]',
  'addresses',
  'checkout',
  'order-success',
  'notifications',
  'subscriptions',
]);

export const BuyerTabBar: React.FC<BuyerTabBarProps> = ({ state, emitter, navigateToTab }) => {
  const insets = useSafeAreaInsets();
  const { t } = useCustomerTranslation();
  const items = useBuyerCartStore((s) => s.items);
  const cartCount = computeCartItemCount(items);

  const activeRoute = state.routes[state.index];
  if (!activeRoute || HIDE_TAB_BAR_ON_ROUTES.has(activeRoute.name)) {
    return null;
  }

  const labelFor = (name: string): string => {
    switch (name) {
      case 'index':
        return t('buyerTabHome');
      case 'explore':
        return t('buyerTabExplore');
      case 'cart':
        return t('buyerTabCart');
      case 'orders':
        return t('buyerTabOrders');
      case 'profile':
        return t('buyerTabProfile');
      default:
        return name;
    }
  };

  const renderIcon = (name: string, focused: boolean) => {
    const color = focused ? BUYER_COLORS.forest : '#36413C';
    switch (name) {
      case 'index':
        return <BuyerTabHomeIcon size={21} color={color} focused={focused} />;
      case 'explore':
        return <BuyerTabCategoriesIcon size={20} color={color} focused={focused} />;
      case 'cart':
        return <BuyerTabCartIcon size={21} color={color} focused={focused} />;
      case 'orders':
        return <BuyerTabOrdersIcon size={20} color={color} focused={focused} />;
      case 'profile':
        return <BuyerTabProfileIcon size={22} color={color} focused={focused} />;
      default:
        return null;
    }
  };

  const visibleRoutes = state.routes.filter((r) => VISIBLE_TAB_ROUTES.has(r.name));
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'ios' ? 18 : 8);

  return (
    <View style={[styles.bar, { paddingBottom: bottomPad }]}>
      {visibleRoutes.map((route) => {
        const isFocused = activeRoute.name === route.name;
        const onPress = () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!isFocused && !event.defaultPrevented) {
            navigateToTab(route.key);
          }
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={labelFor(route.name)}
            style={styles.tabItem}
          >
            <View style={[styles.iconPill, isFocused && styles.iconPillActive]}>
              {renderIcon(route.name, isFocused)}
              {route.name === 'cart' && cartCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{cartCount > 99 ? '99+' : cartCount}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.label, isFocused && styles.labelActive]} numberOfLines={1}>
              {labelFor(route.name)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: '#FFFEFA',
    borderTopWidth: 1,
    borderTopColor: BUYER_COLORS.lineSoft,
    paddingTop: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'space-around',
    ...BUYER_SHADOWS.bottomBar,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 48,
  },
  iconPill: {
    width: 44,
    height: 29,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconPillActive: {
    backgroundColor: BUYER_COLORS.sageSoftBg,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#46524C',
    letterSpacing: -0.1,
  },
  labelActive: {
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  badge: {
    position: 'absolute',
    top: -1,
    right: 3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: BUYER_COLORS.badgeRed,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFEFA',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    lineHeight: 11,
  },
});
