import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { formatInrCurrency } from '../../features/dashboard/useStaffDashboard';

export interface CollectionTrendPoint {
  date: string;
  cowLiters: number;
  buffaloLiters: number;
  totalLiters: number;
  cowKg: number;
  buffaloKg: number;
  totalKg: number;
  unknownUnitCount?: number;
  totalAmount: number;
  collectionCount: number;
}

export interface QualityReadingPoint {
  id: string;
  timestamp: string;
  customerCode?: string | null;
  customerName?: string | null;
  shift?: string | null;
  milkCategory: 'COW' | 'BUFFALO' | string;
  fatPercentage: number;
  snfPercentage: number | null;
  clrDensity: number | null;
  weightLiters?: number | null;
}

function formatShortDateLabel(isoDate: string): string {
  const s = String(isoDate || '');
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  }
  return s.slice(0, 5) || '—';
}

function formatShortClockLabel(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function toSafeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export const CollectionTrendsBarChart: React.FC<{
  data: CollectionTrendPoint[];
  preferredUnit?: 'LITERS' | 'KG';
  width?: number;
  height?: number;
}> = ({ data, preferredUnit, width = 320, height = 180 }) => {
  const hasLiters = useMemo(() => data.some((p) => toSafeNum(p.totalLiters) > 0), [data]);
  const hasKg = useMemo(() => data.some((p) => toSafeNum(p.totalKg) > 0), [data]);
  const [selectedUnit, setSelectedUnit] = useState<'LITERS' | 'KG'>(
    preferredUnit || (hasLiters ? 'LITERS' : hasKg ? 'KG' : 'LITERS')
  );
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const effectiveUnit: 'LITERS' | 'KG' =
    hasLiters && hasKg ? selectedUnit : hasKg && !hasLiters ? 'KG' : 'LITERS';

  const unitSuffix = effectiveUnit === 'KG' ? 'kg' : 'L';
  const chartPoints = useMemo(
    () =>
      data.slice(-14).map((p) => {
        const cow = effectiveUnit === 'KG' ? toSafeNum(p.cowKg) : toSafeNum(p.cowLiters);
        const buffalo = effectiveUnit === 'KG' ? toSafeNum(p.buffaloKg) : toSafeNum(p.buffaloLiters);
        const total = cow + buffalo;
        return {
          ...p,
          cow,
          buffalo,
          total,
        };
      }),
    [data, effectiveUnit]
  );

  const maxVal = useMemo(() => {
    const m = Math.max(...chartPoints.map((p) => p.total), 0);
    if (m <= 0) return 10;
    const mag = Math.pow(10, Math.floor(Math.log10(m)));
    return Math.ceil((m * 1.15) / (mag / 2)) * (mag / 2);
  }, [chartPoints]);

  if (chartPoints.length === 0 || chartPoints.every((p) => p.total <= 0)) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyText}>
          No collection trend data recorded for the selected date range.
        </Text>
      </View>
    );
  }

  const plotWidth = Math.max(220, width);
  const plotHeight = height;
  const barSlot = plotWidth / chartPoints.length;
  const barWidth = Math.max(8, Math.min(28, barSlot * 0.62));
  const yTicks = [maxVal, maxVal * 0.5, 0];

  const activePoint =
    selectedIdx !== null && chartPoints[selectedIdx]
      ? chartPoints[selectedIdx]
      : chartPoints[chartPoints.length - 1];

  const labelStep = chartPoints.length > 7 ? Math.ceil(chartPoints.length / 6) : 1;

  return (
    <View style={styles.chartWrap}>
      {hasLiters && hasKg ? (
        <View style={styles.unitToggleRow}>
          {(['LITERS', 'KG'] as const).map((u) => {
            const active = effectiveUnit === u;
            return (
              <Pressable
                key={u}
                onPress={() => setSelectedUnit(u)}
                style={[styles.unitPill, active && styles.unitPillActive]}
              >
                <Text style={[styles.unitPillText, active && styles.unitPillTextActive]}>
                  {u === 'LITERS' ? 'Liters (L)' : 'Kilograms (kg)'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#FF6A00' }]} />
          <Text style={styles.legendText}>Cow Milk ({unitSuffix})</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#4A3B32' }]} />
          <Text style={styles.legendText}>Buffalo Milk ({unitSuffix})</Text>
        </View>
      </View>

      <View style={styles.chartBody}>
        <View style={[styles.yAxisCol, { height: plotHeight }]}>
          {yTicks.map((tick, idx) => (
            <Text key={idx} style={styles.axisTick}>
              {tick >= 100 ? Math.round(tick) : tick.toFixed(0)}
            </Text>
          ))}
        </View>

        <View style={{ flex: 1 }}>
          <Svg width="100%" height={plotHeight} viewBox={`0 0 ${plotWidth} ${plotHeight}`}>
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const y = frac * (plotHeight - 4) + 2;
              return (
                <Line
                  key={idx}
                  x1={0}
                  y1={y}
                  x2={plotWidth}
                  y2={y}
                  stroke={DFARM_COLORS.line}
                  strokeWidth={1}
                  strokeDasharray={frac === 1 ? undefined : '4,4'}
                />
              );
            })}

            {chartPoints.map((pt, idx) => {
              const x = idx * barSlot + (barSlot - barWidth) / 2;
              const cowH = maxVal > 0 ? (pt.cow / maxVal) * (plotHeight - 6) : 0;
              const buffH = maxVal > 0 ? (pt.buffalo / maxVal) * (plotHeight - 6) : 0;
              const cowY = plotHeight - 2 - cowH;
              const buffY = cowY - buffH;
              const isSelected = activePoint.date === pt.date;

              return (
                <React.Fragment key={pt.date + idx}>
                  {isSelected ? (
                    <Rect
                      x={idx * barSlot + 1}
                      y={0}
                      width={Math.max(4, barSlot - 2)}
                      height={plotHeight}
                      fill="rgba(27, 67, 50, 0.06)"
                      rx={4}
                    />
                  ) : null}
                  {pt.cow > 0 ? (
                    <Rect
                      x={x}
                      y={cowY}
                      width={barWidth}
                      height={Math.max(2, cowH)}
                      fill="#FF6A00"
                      rx={pt.buffalo > 0 ? 0 : 3}
                    />
                  ) : null}
                  {pt.buffalo > 0 ? (
                    <Rect
                      x={x}
                      y={buffY}
                      width={barWidth}
                      height={Math.max(2, buffH)}
                      fill="#4A3B32"
                      rx={3}
                    />
                  ) : null}
                </React.Fragment>
              );
            })}
          </Svg>

          {/* Touch overlay for selecting individual date bars */}
          <View style={[styles.barHitRow, { height: plotHeight }]}>
            {chartPoints.map((pt, idx) => (
              <Pressable
                key={pt.date + '-hit-' + idx}
                style={{ flex: 1, height: '100%' }}
                onPress={() => setSelectedIdx(idx)}
                accessibilityRole="button"
                accessibilityLabel={`${pt.date}: ${pt.total.toFixed(1)} ${unitSuffix}`}
              />
            ))}
          </View>

          <View style={styles.xAxisRow}>
            {chartPoints.map((pt, idx) => (
              <View key={pt.date + '-lbl-' + idx} style={styles.xTickSlot}>
                {idx % labelStep === 0 || idx === chartPoints.length - 1 ? (
                  <Text style={styles.axisTick} numberOfLines={1}>
                    {formatShortDateLabel(pt.date)}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      </View>

      {activePoint ? (
        <View style={styles.tooltipBox}>
          <Text style={styles.tooltipTitle}>
            {activePoint.date} · {activePoint.collectionCount} entries ·{' '}
            {formatInrCurrency(activePoint.totalAmount)}
          </Text>
          <Text style={styles.tooltipSub}>
            Cow: {activePoint.cow.toFixed(1)} {unitSuffix} · Buffalo:{' '}
            {activePoint.buffalo.toFixed(1)} {unitSuffix} · Total:{' '}
            {activePoint.total.toFixed(1)} {unitSuffix}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

export const QualityReadingsLineChart: React.FC<{
  readings: QualityReadingPoint[];
  width?: number;
  height?: number;
}> = ({ readings, width = 320, height = 180 }) => {
  const [filterCat, setFilterCat] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const base = readings.filter(
      (r) => filterCat === 'ALL' || String(r.milkCategory).toUpperCase() === filterCat
    );
    return base.slice(0, 20).reverse();
  }, [readings, filterCat]);

  const averages = useMemo(() => {
    if (filtered.length === 0) return { fat: 0, snf: 0, clr: 0, hasSnf: false, hasClr: false };
    let fatSum = 0;
    let snfSum = 0;
    let snfCount = 0;
    let clrSum = 0;
    let clrCount = 0;
    for (const r of filtered) {
      fatSum += toSafeNum(r.fatPercentage);
      if (r.snfPercentage !== null && Number.isFinite(Number(r.snfPercentage))) {
        snfSum += Number(r.snfPercentage);
        snfCount++;
      }
      if (r.clrDensity !== null && Number.isFinite(Number(r.clrDensity))) {
        clrSum += Number(r.clrDensity);
        clrCount++;
      }
    }
    return {
      fat: fatSum / filtered.length,
      snf: snfCount > 0 ? snfSum / snfCount : 0,
      clr: clrCount > 0 ? clrSum / clrCount : 0,
      hasSnf: snfCount > 0,
      hasClr: clrCount > 0,
    };
  }, [filtered]);

  const { minY, maxY } = useMemo(() => {
    const vals: number[] = [];
    for (const r of filtered) {
      if (Number.isFinite(Number(r.fatPercentage))) vals.push(Number(r.fatPercentage));
      if (r.snfPercentage !== null && Number.isFinite(Number(r.snfPercentage))) {
        vals.push(Number(r.snfPercentage));
      }
    }
    if (vals.length === 0) return { minY: 2, maxY: 10 };
    const lo = Math.max(0, Math.floor(Math.min(...vals) - 0.5));
    const hi = Math.ceil(Math.max(...vals) + 0.5);
    return { minY: lo, maxY: Math.max(lo + 2, hi) };
  }, [filtered]);

  const plotWidth = Math.max(220, width);
  const plotHeight = height;
  const padX = 12;
  const padY = 10;
  const innerW = plotWidth - padX * 2;
  const innerH = plotHeight - padY * 2;
  const rangeY = Math.max(1, maxY - minY);

  const getX = (idx: number, count: number) =>
    count <= 1 ? plotWidth / 2 : padX + (idx / (count - 1)) * innerW;
  const getY = (val: number) => padY + (1 - (val - minY) / rangeY) * innerH;

  const fatPolyline = filtered
    .map((r, i) => `${getX(i, filtered.length).toFixed(1)},${getY(toSafeNum(r.fatPercentage)).toFixed(1)}`)
    .join(' ');

  const snfPoints = filtered
    .map((r, i) => ({
      i,
      val: r.snfPercentage !== null && Number.isFinite(Number(r.snfPercentage)) ? Number(r.snfPercentage) : null,
    }))
    .filter((p): p is { i: number; val: number } => p.val !== null);

  const snfPolyline = snfPoints
    .map((p) => `${getX(p.i, filtered.length).toFixed(1)},${getY(p.val).toFixed(1)}`)
    .join(' ');

  const activeReading =
    selectedIdx !== null && filtered[selectedIdx]
      ? filtered[selectedIdx]
      : filtered[filtered.length - 1] || null;

  return (
    <View style={styles.chartWrap}>
      <View style={styles.unitToggleRow}>
        {(['ALL', 'COW', 'BUFFALO'] as const).map((cat) => {
          const active = filterCat === cat;
          return (
            <Pressable
              key={cat}
              onPress={() => {
                setFilterCat(cat);
                setSelectedIdx(null);
              }}
              style={[styles.unitPill, active && styles.unitPillActive]}
            >
              <Text style={[styles.unitPillText, active && styles.unitPillTextActive]}>
                {cat === 'ALL' ? 'All Milk' : cat === 'COW' ? 'Cow' : 'Buffalo'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No quality readings recorded for this category.</Text>
        </View>
      ) : (
        <>
          <View style={styles.summaryRow}>
            <View style={styles.summaryChip}>
              <Text style={styles.summaryLabel}>Avg FAT %</Text>
              <Text style={[styles.summaryVal, { color: '#FF6A00' }]}>
                {averages.fat.toFixed(2)}%
              </Text>
            </View>
            <View style={styles.summaryChip}>
              <Text style={styles.summaryLabel}>Avg SNF %</Text>
              <Text style={[styles.summaryVal, { color: '#10B981' }]}>
                {averages.hasSnf ? `${averages.snf.toFixed(2)}%` : '—'}
              </Text>
            </View>
            <View style={styles.summaryChip}>
              <Text style={styles.summaryLabel}>Avg CLR</Text>
              <Text style={styles.summaryVal}>
                {averages.hasClr ? averages.clr.toFixed(1) : '—'}
              </Text>
            </View>
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#FF6A00' }]} />
              <Text style={styles.legendText}>FAT %</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
              <Text style={styles.legendText}>SNF %</Text>
            </View>
          </View>

          <View style={styles.chartBody}>
            <View style={[styles.yAxisCol, { height: plotHeight }]}>
              <Text style={styles.axisTick}>{maxY.toFixed(0)}%</Text>
              <Text style={styles.axisTick}>{((maxY + minY) / 2).toFixed(1)}%</Text>
              <Text style={styles.axisTick}>{minY.toFixed(0)}%</Text>
            </View>

            <View style={{ flex: 1 }}>
              <Svg width="100%" height={plotHeight} viewBox={`0 0 ${plotWidth} ${plotHeight}`}>
                {[0, 0.5, 1].map((frac, idx) => {
                  const y = padY + frac * innerH;
                  return (
                    <Line
                      key={idx}
                      x1={padX}
                      y1={y}
                      x2={plotWidth - padX}
                      y2={y}
                      stroke={DFARM_COLORS.line}
                      strokeWidth={1}
                      strokeDasharray={frac === 1 ? undefined : '4,4'}
                    />
                  );
                })}

                {filtered.length >= 2 ? (
                  <Polyline
                    points={fatPolyline}
                    fill="none"
                    stroke="#FF6A00"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null}

                {snfPoints.length >= 2 ? (
                  <Polyline
                    points={snfPolyline}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null}

                {filtered.map((r, i) => {
                  const cx = getX(i, filtered.length);
                  const cyFat = getY(toSafeNum(r.fatPercentage));
                  const active = activeReading?.id === r.id;
                  return (
                    <Circle
                      key={`fat-${r.id}-${i}`}
                      cx={cx}
                      cy={cyFat}
                      r={active ? 5 : 3}
                      fill="#FF6A00"
                      stroke="#FFFFFF"
                      strokeWidth={active ? 1.5 : 0}
                    />
                  );
                })}

                {snfPoints.map((p) => {
                  const cx = getX(p.i, filtered.length);
                  const cySnf = getY(p.val);
                  const active = activeReading?.id === filtered[p.i]?.id;
                  return (
                    <Circle
                      key={`snf-${p.i}`}
                      cx={cx}
                      cy={cySnf}
                      r={active ? 5 : 3}
                      fill="#10B981"
                      stroke="#FFFFFF"
                      strokeWidth={active ? 1.5 : 0}
                    />
                  );
                })}
              </Svg>

              <View style={[styles.barHitRow, { height: plotHeight }]}>
                {filtered.map((r, idx) => (
                  <Pressable
                    key={`q-hit-${r.id}-${idx}`}
                    style={{ flex: 1, height: '100%' }}
                    onPress={() => setSelectedIdx(idx)}
                  />
                ))}
              </View>

              <View style={styles.xAxisRow}>
                <Text style={styles.axisTick}>
                  {formatShortClockLabel(filtered[0]?.timestamp)}
                </Text>
                {filtered.length > 2 ? (
                  <Text style={styles.axisTick}>
                    {formatShortClockLabel(filtered[Math.floor(filtered.length / 2)]?.timestamp)}
                  </Text>
                ) : null}
                <Text style={styles.axisTick}>
                  {formatShortClockLabel(filtered[filtered.length - 1]?.timestamp)}
                </Text>
              </View>
            </View>
          </View>

          {activeReading ? (
            <View style={styles.tooltipBox}>
              <Text style={styles.tooltipTitle}>
                {activeReading.customerName || 'Farmer'}
                {activeReading.customerCode ? ` (${activeReading.customerCode})` : ''} ·{' '}
                {activeReading.milkCategory}
              </Text>
              <Text style={styles.tooltipSub}>
                {formatShortClockLabel(activeReading.timestamp)} ({activeReading.shift || '—'}) · FAT{' '}
                {toSafeNum(activeReading.fatPercentage).toFixed(2)}%
                {activeReading.snfPercentage !== null
                  ? ` · SNF ${Number(activeReading.snfPercentage).toFixed(2)}%`
                  : ''}
                {activeReading.clrDensity !== null
                  ? ` · CLR ${Number(activeReading.clrDensity).toFixed(1)}`
                  : ''}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
};

export const ProfitLossBarChart: React.FC<{
  income: number;
  expenses: number;
  surplus: number;
}> = ({ income, expenses, surplus }) => {
  const safeIncome = Math.max(0, toSafeNum(income));
  const safeExpenses = Math.max(0, toSafeNum(expenses));
  const safeSurplusAbs = Math.abs(toSafeNum(surplus));
  const maxBar = Math.max(safeIncome, safeExpenses, safeSurplusAbs, 1);

  const rows = [
    { label: 'Operating Revenue', value: safeIncome, color: DFARM_COLORS.forest },
    { label: 'Costs & Expenses', value: safeExpenses, color: '#D97706' },
    {
      label: surplus >= 0 ? 'Net Surplus' : 'Net Deficit',
      value: surplus,
      color: surplus >= 0 ? '#10B981' : DFARM_COLORS.error,
    },
  ];

  return (
    <View style={styles.pnlWrap}>
      {rows.map((r) => {
        const pct = Math.max(3, Math.min(100, (Math.abs(r.value) / maxBar) * 100));
        return (
          <View key={r.label} style={styles.pnlRow}>
            <View style={styles.pnlHeader}>
              <Text style={styles.pnlLabel}>{r.label}</Text>
              <Text style={[styles.pnlValue, { color: r.color }]}>
                {formatInrCurrency(r.value)}
              </Text>
            </View>
            <View style={styles.pnlTrack}>
              <View style={[styles.pnlFill, { width: `${pct}%`, backgroundColor: r.color }]} />
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  chartWrap: {
    gap: 10,
  },
  unitToggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  unitPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  unitPillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  unitPillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  unitPillTextActive: {
    color: '#FFFFFF',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  chartBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  yAxisCol: {
    width: 34,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingVertical: 2,
  },
  axisTick: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10,
    color: DFARM_COLORS.muted,
    fontWeight: '600',
  },
  barHitRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
  },
  xAxisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  xTickSlot: {
    flex: 1,
    alignItems: 'center',
  },
  tooltipBox: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  tooltipTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  tooltipSub: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.muted,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryChip: {
    flex: 1,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.sm,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 1,
  },
  summaryLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  summaryVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  emptyBox: {
    paddingVertical: 20,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
  },
  emptyText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    textAlign: 'center',
  },
  pnlWrap: {
    gap: 10,
  },
  pnlRow: {
    gap: 4,
  },
  pnlHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pnlLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  pnlValue: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '800',
  },
  pnlTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    overflow: 'hidden',
  },
  pnlFill: {
    height: '100%',
    borderRadius: 5,
  },
});
