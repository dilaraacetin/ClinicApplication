import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Badge } from '@/components';
import { formatDateShort } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

const CHART_HEIGHT = 92;
const PADDING = 8;

type Point = { measuredAt: string; value: number };

/**
 * Weight over time. It appears only once there are three readings — two points
 * are a line, not a trend, and the card should not imply one.
 *
 * A single series, so no legend: the card's own title names it, and only the
 * two endpoints are labelled rather than every point.
 */
export function WeightChart({ points }: Readonly<{ points: Point[] }>) {
  const [width, setWidth] = useState(0);

  function measure(event: LayoutChangeEvent) {
    setWidth(event.nativeEvent.layout.width);
  }

  if (points.length < 3) return null;

  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // A flat series would divide by zero; give it a band so the line sits mid-height.
  const span = max - min || 1;

  const x = (index: number) =>
    PADDING + (index / (points.length - 1)) * Math.max(width - PADDING * 2, 1);
  const y = (value: number) => PADDING + (1 - (value - min) / span) * (CHART_HEIGHT - PADDING * 2);

  const line = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(point.value)}`)
    .join(' ');
  // A soft fill under the line gives the trend some weight without another colour.
  const area = `${line} L ${x(points.length - 1)} ${CHART_HEIGHT} L ${x(0)} ${CHART_HEIGHT} Z`;

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const change = last.value - first.value;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>
          Kilo eğilimi <Text style={styles.subtitle}>· son {points.length} ölçüm</Text>
        </Text>
        <Badge
          label={
            change === 0
              ? 'değişmedi'
              : `${change > 0 ? '+' : '−'}${Math.abs(change).toFixed(1)} kg`
          }
          // Losing weight is the usual goal here, so a fall reads as progress.
          variant={change < 0 ? 'success' : 'neutral'}
        />
      </View>

      <View onLayout={measure}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            <Path d={area} fill={colors.primarySoft} />
            <Path d={line} stroke={colors.primary} strokeWidth={2} fill="none" />
            <Circle
              cx={x(points.length - 1)}
              cy={y(last.value)}
              r={5}
              fill={colors.surface}
              stroke={colors.primary}
              strokeWidth={2}
            />
          </Svg>
        ) : (
          <View style={{ height: CHART_HEIGHT }} />
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.endpoint}>{formatDateShort(first.measuredAt)}</Text>
        <Text style={[styles.endpoint, styles.endpointLatest]}>
          {formatDateShort(last.measuredAt)} · {last.value.toFixed(1)} kg
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: { ...typography.bodyStrong, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted, fontWeight: '400' },
  footer: { flexDirection: 'row', justifyContent: 'space-between' },
  endpoint: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  endpointLatest: { color: colors.text },
  swatch: { borderRadius: radius.sm },
});
