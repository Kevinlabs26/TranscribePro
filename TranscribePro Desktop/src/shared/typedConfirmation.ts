/**
 * Typed confirmation for dangerous switches: the user must type a given phrase.
 * Spaces around it and letter case do not matter; anything else must match.
 */
export function matchesTypedConfirmation(input: string, phrase: string): boolean {
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  const expected = normalize(phrase)
  return expected.length > 0 && normalize(input) === expected
}
