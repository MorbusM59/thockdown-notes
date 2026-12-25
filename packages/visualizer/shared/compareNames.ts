/**
 * The order names are listed in: the reader's language, letter case and
 * accents aside. One collator for the app, because `localeCompare` with
 * options sets one up again for every pair it compares, which made sorting
 * five thousand titles take a fifth of a second instead of 8ms.
 */
export const compareNames = new Intl.Collator(undefined, { sensitivity: 'base' }).compare
