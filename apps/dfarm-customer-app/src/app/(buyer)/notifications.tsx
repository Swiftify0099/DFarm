import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BuyerBellIcon } from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { BUYER_COLORS, BUYER_RADIUS, BUYER_SHADOWS } from '../../components/buyer/buyerTheme';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi } from '../../features/buyer/buyerApi';
import { formatOrderDate } from '../../features/buyer/buyerFormat';

export default function BuyerNotificationsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();

  const notifQuery = useQuery({
    queryKey: ['buyerNotifications', session?.dairyId],
    queryFn: () => buyerApi.getNotifications(),
    enabled: Boolean(session?.token),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => buyerApi.markNotificationRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['buyerNotifications'] }),
  });

  const list = notifQuery.data?.notifications || [];
  const unreadCount = notifQuery.data?.unreadCount || 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title={`Notifications${unreadCount > 0 ? ` (${unreadCount})` : ''}`}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        borderBottom
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {notifQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
          </View>
        ) : list.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <BuyerBellIcon size={28} color={BUYER_COLORS.forest} />
            </View>
            <Text style={styles.heading}>No notifications yet</Text>
            <Text style={styles.muted}>
              Order confirmations, fulfilment updates, and subscription alerts will appear here.
            </Text>
          </View>
        ) : (
          list.map((n) => (
            <Pressable
              key={n.id}
              onPress={() => {
                if (!n.read) markReadMutation.mutate(n.id);
              }}
              style={[styles.itemCard, !n.read && styles.unreadCard]}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{n.title}</Text>
                {!n.read ? (
                  <View style={styles.newPill}>
                    <Text style={styles.newPillText}>New</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.itemMsg}>{n.message}</Text>
              {n.createdAt ? (
                <Text style={styles.tiny}>{formatOrderDate(n.createdAt)}</Text>
              ) : null}
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BUYER_COLORS.ivory },
  content: { padding: 16, gap: 10, paddingBottom: 32 },
  center: { paddingVertical: 60, alignItems: 'center' },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 28,
    alignItems: 'center',
    gap: 10,
    ...BUYER_SHADOWS.card,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 5,
    ...BUYER_SHADOWS.card,
  },
  unreadCard: {
    borderColor: BUYER_COLORS.forest,
    backgroundColor: '#F5FAF5',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  newPill: {
    backgroundColor: BUYER_COLORS.sagePillBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BUYER_RADIUS.pill,
  },
  newPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: BUYER_COLORS.sagePillText,
  },
  heading: { fontSize: 16, fontWeight: '700', color: BUYER_COLORS.ink },
  itemTitle: { fontSize: 14, fontWeight: '700', color: BUYER_COLORS.ink, flex: 1 },
  itemMsg: { fontSize: 12.5, color: BUYER_COLORS.inkMuted, lineHeight: 18 },
  tiny: { fontSize: 11, color: BUYER_COLORS.muted },
  muted: { fontSize: 12.5, color: BUYER_COLORS.muted, textAlign: 'center', lineHeight: 18 },
});
