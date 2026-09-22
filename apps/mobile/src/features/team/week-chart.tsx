import React, { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import type { TherapistDay } from './api';
import { formatWeekday } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  days: TherapistDay[];
};

const CHART_HEIGHT = 132;
const BAR_WIDTH = 12;
/** 2px of surface between adjacent bars and between stacked segments. */
const GAP = 2;
const CORNER = 4;

/**
 * Planned vs delivered minutes per weekday, with overtime stacked on top of
 * what was delivered (docs/02-MOBILE.md § 3.10).
 *
 * Three marks, three jobs: the planned bar is a recessive reference track, teal
 * is the delivered work, amber is the attention case. Every day carries its own
 * value label, so the bars are never the only way to read a number.
 */
export function WeekChart({ days }: Props) {
  const [width, setWidth] = useState(0);

  function measure(event: LayoutChangeEvent) {
    setWidth(event.nativeEvent.layout.width);
  }

  const maxMinutes = Math.max(
    ...days.map((day) => Math.max(day.plannedMinutes, day.workedMinutes + day.overtimeMinutes)),
    60,
  );
  const groupWidth = width > 0 ? width / days.length : 0;
  const scale = (minutes: number) => (minutes / maxMinutes) * (CHART_HEIGHT - 8);

  return (
    <View style={styles.container}>
      <View onLayout={measure}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            {/* Baseline, kept recessive */}
            <Line
              x1={0}
              y1={CHART_HEIGHT}
              x2={width}
              y2={CHART_HEIGHT}
              stroke={colors.border}
              strokeWidth={1}
            />

            {days.map((day, index) => {
              const centre = index * groupWidth + groupWidth / 2;
              const plannedX = centre - BAR_WIDTH - GAP / 2;
              const workedX = centre + GAP / 2;

              const plannedHeight = scale(day.plannedMinutes);
              const workedHeight = scale(day.workedMinutes);
              const overtimeHeight = scale(day.overtimeMinutes);
              const hasOvertime = day.overtimeMinutes > 0;

              return (
                <React.Fragment key={day.day}>
                  {day.plannedMinutes > 0 ? (
                    <Path
                      d={barPath(plannedX, CHART_HEIGHT, BAR_WIDTH, plannedHeight)}
                      fill={colors.chartTrack}
                    />
                  ) : null}

                  {day.workedMinutes > 0 ? (
                    <Path
                      d={barPath(
                        workedX,
                        CHART_HEIGHT,
                        BAR_WIDTH,
                        workedHeight,
                        // A square top when overtime sits above it.
                        !hasOvertime,
                      )}
                      fill={colors.primary}
                    />
                  ) : null}

                  {hasOvertime ? (
                    <Path
                      d={barPath(
                        workedX,
                        CHART_HEIGHT - workedHeight - GAP,
                        BAR_WIDTH,
                        overtimeHeight,
                      )}
                      fill={colors.warning}
                    />
                  ) : null}
                </React.Fragment>
              );
            })}
          </Svg>
        ) : (
          <View style={{ height: CHART_HEIGHT }} />
        )}
      </View>

      {/* Direct labels: the delivered / planned hours for each day */}
      <View style={styles.labels}>
        {days.map((day) => (
          <View key={day.day} style={styles.label}>
            <Text style={styles.weekday}>{formatWeekday(day.day)}</Text>
            <Text style={styles.value} numberOfLines={1}>
              {formatHours(day.workedMinutes + day.overtimeMinutes)} /{' '}
              {formatHours(day.plannedMinutes)}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.legend}>
        <LegendItem color={colors.chartTrack} label="Planlanan" />
        <LegendItem color={colors.primary} label="Gerçekleşen" />
        <LegendItem color={colors.warning} label="Ekstra mesai" />
      </View>
    </View>
  );
}

function LegendItem({ color, label }: Readonly<{ color: string; label: string }>) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, { backgroundColor: color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

/**
 * A bar anchored to `baseline` growing upwards, with only its top corners
 * rounded — a rounded bottom would float off the axis.
 */
function barPath(x: number, baseline: number, barWidth: number, height: number, round = true) {
  if (height <= 0) return '';
  const r = round ? Math.min(CORNER, height, barWidth / 2) : 0;
  const top = baseline - height;

  if (r === 0) {
    return `M ${x} ${baseline} L ${x} ${top} L ${x + barWidth} ${top} L ${x + barWidth} ${baseline} Z`;
  }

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

/** `8,5` — the chart labels read in hours, not minutes. */
function formatHours(minutes: number): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(minutes / 60);
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  labels: { flexDirection: 'row' },
  label: { flex: 1, alignItems: 'center', gap: 2 },
  weekday: { ...typography.label, color: colors.textMuted },
  value: { fontSize: 9, lineHeight: 12, color: colors.textMuted },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendSwatch: { width: 10, height: 10, borderRadius: radius.sm },
  legendLabel: { ...typography.caption, color: colors.textMuted },
});
