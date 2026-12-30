import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayCard, DFARM_COLORS, DFARM_RADIUS, DFARM_TYPOGRAPHY } from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi } from '../../features/buyer/buyerApi';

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
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>
          Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
        </Text>
        <View style={{ width: 52 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {notifQuery.isLoading ? (
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        ) : list.length === 0 ? (
          <ClayCard variant="raised" style={styles.emptyCard}>
            <Text style={styles.emoji}>🔔</Text>
            <Text style={styles.heading}>No notifications yet</Text>
            <Text style={styles.muted}>
              Order confirmations, fulfilment updates, and subscription alerts will appear here.
            </Text>
          </ClayCard>
        ) : (
          list.map((n) => (
            <Pressable
              key={n.id}
              onPress={() => {
                if (!n.read) markReadMutation.mutate(n.id);
              }}
            >
              <ClayCard
                variant={n.read ? 'raised' : 'inset'}
                style={[styles.itemCard, !n.read && styles.unreadCard]}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.itemTitle}>{n.title}</Text>
                  {!n.read && <ClayBadge label="New" variant="forest" />}
                </View>
                <Text style={styles.itemMsg}>{n.message}</Text>
                {n.createdAt && (
                  <Text style={styles.tiny}>{new Date(n.createdAt).toLocaleString()}</Text>
                )}
              </ClayCard>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  backText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.forest },
  title: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.forest },
  content: { padding: 16, gap: 10 },
  emptyCard: { padding: 24, alignItems: 'center', gap: 10 },
  itemCard: { padding: 14, gap: 4 },
  unreadCard: { borderColor: DFARM_COLORS.forest },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  emoji: { fontSize: 38 },
  heading: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  itemTitle: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink, flex: 1 },
  itemMsg: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, lineHeight: 18 },
  tiny: { fontSize: 11, color: DFARM_COLORS.muted },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center' },
});
