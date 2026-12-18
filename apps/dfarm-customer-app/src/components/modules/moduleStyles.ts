import { StyleSheet } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_TYPOGRAPHY } from '../../design-system';

export const moduleSharedStyles = StyleSheet.create({
  sectionCard: {
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 15,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  subTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  mutedBody: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  hintBody: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.brassInk,
    backgroundColor: DFARM_COLORS.brassPale,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.sm,
    lineHeight: 16,
  },
  previewBox: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.forest,
    gap: 4,
  },
  previewText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiRowWide: {
    gap: 12,
  },
  kpiFlex: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  pillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  pillTextActive: {
    color: '#FFFFFF',
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
    gap: 10,
  },
  listRowSelected: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderRadius: DFARM_RADIUS.sm,
    paddingHorizontal: 8,
  },
  listRowMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  rowMeta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  rowRightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  rowAmount: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  fieldRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fieldHalf: {
    flex: 1,
    minWidth: 130,
  },
});
