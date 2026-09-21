/**
 * Lightweight icon set — simple stroke icons drawn with react-native-svg
 * instead of pulling in a heavy icon package. 24x24 box; takes a `color` prop
 * rather than relying on currentColor.
 */
import Svg, { Circle, Path } from 'react-native-svg';

export type IconName = 'panel' | 'calendar' | 'patients' | 'settings' | 'chevron' | 'lock';

type IconProps = {
  name: IconName;
  size?: number;
  color: string;
};

const paths: Record<IconName, string[]> = {
  panel: ['M4 4h7v7H4z', 'M13 4h7v4h-7z', 'M13 10h7v10h-7z', 'M4 13h7v7H4z'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  patients: ['M4 20c0-3.3 2.7-6 6-6s6 2.7 6 6', 'M16.5 14.5c2 .8 3.5 2.8 3.5 5.5'],
  settings: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  chevron: ['M9 5l7 7-7 7'],
  lock: ['M6 11h12v9H6z', 'M9 11V8a3 3 0 0 1 6 0v3'],
};

export function Icon({ name, size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {name === 'patients' ? (
        <Circle cx="10" cy="8" r="3.2" stroke={color} strokeWidth={1.8} />
      ) : null}
      {name === 'patients' ? (
        <Circle cx="17" cy="8.5" r="2.2" stroke={color} strokeWidth={1.6} />
      ) : null}
      {name === 'settings' ? <Circle cx="9" cy="7" r="2" stroke={color} strokeWidth={1.8} /> : null}
      {name === 'settings' ? (
        <Circle cx="15" cy="17" r="2" stroke={color} strokeWidth={1.8} />
      ) : null}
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
