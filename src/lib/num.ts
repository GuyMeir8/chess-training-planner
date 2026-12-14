/** Parses a number typed by the user. Accepts a comma as decimal separator. Blank or invalid → NaN. */
export function parseNum(text: string): number {
  const t = text.trim().replace(',', '.')
  if (t === '' || t === '-' || t === '.') return NaN
  return Number(t)
}
