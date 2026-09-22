import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { format } from 'date-fns';
import { tr } from 'date-fns/locale';
import type { MonthlyRevenue } from './api';
import { colors, radius, spacing, typography } from '@/lib/theme';

const CHART_HEIGHT = 120;
const CORNER = 4;
/** 2px of surface between adjacent bars. */
const GAP = 8;

/**
 * Collected revenue per month. One series, so no legend — the card's title
 * names it — and the latest month is the one the eye should land on, so it
 * carries its value as a direct label.
 */
export function RevenueChart({ months }: Readonly<{ months: MonthlyRevenue[] }>) {
  const [width, setWidth] = useState(0);

  function measure(event: LayoutChangeEvent) {
    setWidth(event.nativeEvent.layout.width);
  }

  const max = Math.max(...months.map((month) => month.collected), 1);
  const slotWidth = width > 0 ? width / months.length : 0;
  const barWidth = Math.max(slotWidth - GAP, 6);

  return (
    <View style={styles.container}>
      <View onLayout={measure}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            <Line
              x1={0}
              y1={CHART_HEIGHT}
              x2={width}
              y2={CHART_HEIGHT}
              stroke={colors.border}
              strokeWidth={1}
            />
            {months.map((month, index) => {
              const height = (month.collected / max) * (CHART_HEIGHT - 8);
              const x = index * slotWidth + GAP / 2;
              // The most recent month is the one being judged; earlier months
              // are context, so they recede.
              const isLatest = index === months.length - 1;
              return (
                <Path
                  key={month.month}
                  d={barPath(x, CHART_HEIGHT, barWidth, height)}
                  fill={isLatest ? colors.primary : colors.chartTrack}
                />
              );
            })}
          </Svg>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>

      <View style={styles.labels}>
        {months.map((month, index) => (
          <View key={month.month} style={styles.label}>
            <Text style={styles.monthLabel}>
              {format(new Date(month.month), 'LLL', { locale: tr })}
            </Text>
            <Text
              style={[styles.value, index === months.length - 1 && styles.valueLatest]}
              numberOfLines={1}
            >
              {compactCurrency(month.collected)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A bar anchored to the baseline with only its top corners rounded. */
function barPath(x: number, baseline: number, barWidth: number, height: number): string {
  if (height <= 0) return '';
  const r = Math.min(CORNER, height, barWidth / 2);
  const top = baseline - height;

  return [
    `M ${x} ${baseline}`,
    `L ${x} ${top + r}`,
    `Q ${x} ${top} ${x + r} ${top}`,
    `L ${x + barWidth - r} ${top}`,
    `Q ${x + barWidth} ${top} ${x + barWidth} ${top + r}`,
    `L ${x + barWidth} ${baseline}`,
    'Z',
  ].join(' ');
}

/** `₺65,4B` — a full figure would not fit under a bar. */
function compactCurrency(amount: number): string {
  if (amount === 0) return '—';
  if (amount < 1000) return `₺${Math.round(amount)}`;
  const thousands = amount / 1000;
  return `₺${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(thousands)}B`;
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  placeholder: { height: CHART_HEIGHT },
  labels: { flexDirection: 'row' },
  label: { flex: 1, alignItems: 'center', gap: 2 },
  monthLabel: { ...typography.label, color: colors.textMuted },
  value: { fontSize: 10, lineHeight: 13, color: colors.textMuted },
  valueLatest: { color: colors.primary, fontWeight: '600' },
  swatch: { borderRadius: radius.sm },
});
