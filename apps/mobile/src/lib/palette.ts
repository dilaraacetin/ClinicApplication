/**
 * Deterministic pastel pairs. The same person always gets the same colour, in
 * the avatar and in the calendar legend alike, without storing a colour anywhere.
 */
export type Pastel = { bg: string; fg: string };

const pastels: Pastel[] = [
  { bg: '#E6F2F0', fg: '#1F756B' },
  { bg: '#FCF3E3', fg: '#9A6A20' },
  { bg: '#EDEBF7', fg: '#5B4B9B' },
  { bg: '#E9F1E4', fg: '#4A7A3A' },
  { bg: '#FBEBE6', fg: '#B0532F' },
  { bg: '#E4EEF6', fg: '#2F5F85' },
];

export function pastelFor(seed: string): Pastel {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return pastels[hash % pastels.length]!;
}
