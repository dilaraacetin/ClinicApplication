/**
 * Lightweight icon set — simple stroke icons drawn with react-native-svg
 * instead of pulling in a heavy icon package. 24x24 box; takes a `color` prop
 * rather than relying on currentColor.
 *
 * Every icon keeps the same 1.8 stroke so they sit together at one weight.
 */
import Svg, { Circle, Path } from 'react-native-svg';
/**
 * A colour string, not React Native's ColorValue.
 *
 * ColorValue also admits null and an opaque platform integer, neither of which
 * react-native-svg's stroke accepts. Every icon in the app is given a hex
 * string from the theme, so the prop says that rather than each <Path> having
 * to narrow it.
 */
type IconColor = string;

export type IconName =
  | 'panel'
  | 'calendar'
  | 'calendarCheck'
  | 'patients'
  | 'settings'
  | 'team'
  | 'payment'
  | 'package'
  | 'note'
  | 'userPlus'
  | 'userMinus'
  | 'reports'
  | 'bell'
  | 'hourglass'
  | 'clock'
  | 'lock'
  | 'pencil'
  | 'search'
  | 'sort'
  | 'filter'
  | 'close'
  | 'check'
  | 'plus'
  | 'chevron'
  | 'arrowRight'
  | 'send'
  | 'mail'
  | 'eye'
  | 'eyeOff'
  | 'keypad'
  | 'leaf';

type IconProps = {
  name: IconName;
  size?: number;
  color: IconColor;
};

const paths: Record<IconName, string[]> = {
  panel: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  calendarCheck: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M9 14.5l2 2 4-4'],
  patients: ['M3.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5', 'M16 14.8c2.2.7 3.8 2.7 3.8 5.2'],
  settings: ['M4 8h10', 'M18 8h2', 'M4 16h4', 'M12 16h8'],
  team: [
    'M3 20c0-2.6 2.1-4.7 4.7-4.7s4.7 2.1 4.7 4.7',
    'M14 20c0-2.2 1.3-4 3.2-4.6',
    'M19.5 20c0-1.4-.6-2.6-1.6-3.4',
  ],
  payment: ['M3 6.5h18v11H3z', 'M3 10.5h18', 'M6.5 14.5h3'],
  package: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
  note: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h4'],
  userPlus: ['M3.5 20c0-3.3 2.7-6 6-6s6 2.7 6 6', 'M18 9v6', 'M15 12h6'],
  userMinus: ['M3.5 20c0-3.3 2.7-6 6-6s6 2.7 6 6', 'M15 12h6'],
  reports: ['M5 20V11', 'M10 20V5', 'M15 20v-6', 'M20 20v-9', 'M3 20h18'],
  bell: ['M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9z', 'M10 18.5a2 2 0 0 0 4 0'],
  hourglass: ['M7 3h10', 'M7 21h10', 'M7 3c0 4 5 5.2 5 9s-5 5-5 9', 'M17 3c0 4-5 5.2-5 9s5 5 5 9'],
  clock: ['M12 7.5V12l3 2'],
  lock: ['M6.5 11h11v9h-11z', 'M9 11V8a3 3 0 0 1 6 0v3'],
  pencil: ['M4 20l.9-3.6L15.3 6a2 2 0 0 1 2.8 2.8L7.6 19.1 4 20z'],
  search: ['M20 20l-3.2-3.2'],
  sort: ['M7 4v16', 'M4 17l3 3 3-3', 'M17 20V4', 'M14 7l3-3 3 3'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  plus: ['M12 5v14', 'M5 12h14'],
  chevron: ['M9 5l7 7-7 7'],
  arrowRight: ['M4 12h15', 'M13 6l6 6-6 6'],
  send: ['M21 3L10.5 13.5', 'M21 3l-6.8 18-3.7-7.5L3 9.8 21 3z'],
  mail: ['M3 6h18v12H3z', 'M3 7l9 6 9-6'],
  eye: ['M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z'],
  // A struck-through eye: the same shape with a slash, so the two toggle states
  // read as one control rather than two different icons.
  eyeOff: ['M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z', 'M4 20L20 4'],
  keypad: [],
  leaf: ['M19 5c0 8-5.5 13-13 13 0-8 5.5-13 13-13z', 'M6 18c4-4 7-6 10-7'],
};

/** Circular parts a path list cannot express. */
const circles: Partial<Record<IconName, { cx: number; cy: number; r: number; w?: number }[]>> = {
  patients: [
    { cx: 9, cy: 8.2, r: 3.3 },
    { cx: 17, cy: 9, r: 2.4, w: 1.6 },
  ],
  team: [
    { cx: 7.7, cy: 10.5, r: 2.9 },
    { cx: 15.5, cy: 10.5, r: 2.4, w: 1.6 },
  ],
  settings: [
    { cx: 16, cy: 8, r: 2.2 },
    { cx: 10, cy: 16, r: 2.2 },
  ],
  userPlus: [{ cx: 9.5, cy: 8, r: 3.3 }],
  userMinus: [{ cx: 9.5, cy: 8, r: 3.3 }],
  clock: [{ cx: 12, cy: 12, r: 8.5 }],
  search: [{ cx: 11, cy: 11, r: 6.5 }],
  eye: [{ cx: 12, cy: 12, r: 2.6 }],
  eyeOff: [{ cx: 12, cy: 12, r: 2.6 }],
  // A 3x3 dot grid — the PIN pad.
  keypad: [6, 12, 18].flatMap((cy) => [6, 12, 18].map((cx) => ({ cx, cy, r: 1.3 }))),
};

export function Icon({ name, size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {(circles[name] ?? []).map((circle) => (
        <Circle
          key={`${circle.cx}-${circle.cy}`}
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          stroke={color}
          strokeWidth={circle.w ?? 1.8}
        />
      ))}
      {paths[name].map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}
