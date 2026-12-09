/**
 * Create a picker that chooses a sample variant (0..variantCount-1) per drum,
 * never repeating the previous variant of the same drum. Pure random repeats the
 * same sample 1 time in 3 with three variants, which sounds like a machine gun.
 *
 * @param variantCount - Number of variants available per drum
 * @param random - Random source in [0, 1); injectable for tests
 */
export function createVariantPicker(
  variantCount: number,
  random: () => number = Math.random,
): (drumId: string) => number {
  const lastByDrum = new Map<string, number>()

  return (drumId: string): number => {
    if (variantCount <= 1) return 0

    const previous = lastByDrum.get(drumId)
    let variant: number
    if (previous === undefined) {
      variant = Math.floor(random() * variantCount)
    } else {
      // Pick among the other (variantCount - 1) variants, skipping `previous`
      variant = Math.floor(random() * (variantCount - 1))
      if (variant >= previous) variant++
    }
    lastByDrum.set(drumId, variant)
    return variant
  }
}
