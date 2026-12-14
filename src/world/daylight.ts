/** Nascer às 06:00, pôr às 18:00, com crepúsculo suave de uma hora. */
export function lightAt(dayFraction: number): number {
  const sunrise = 6 / 24
  const sunset = 18 / 24
  const twilight = 1 / 24
  const smooth = (x: number) => {
    const t = Math.min(1, Math.max(0, x))
    return t * t * (3 - 2 * t)
  }
  const rising = smooth((dayFraction - (sunrise - twilight / 2)) / twilight)
  const setting = 1 - smooth((dayFraction - (sunset - twilight / 2)) / twilight)
  const presence = Math.min(rising, setting)
  // Altura do sol ao longo do dia (máximo ao meio-dia).
  const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, (dayFraction - sunrise) / (sunset - sunrise))))
  return presence * (0.35 + 0.65 * arc)
}
