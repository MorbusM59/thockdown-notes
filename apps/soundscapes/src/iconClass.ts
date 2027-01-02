/** The classes of an icon: a Font Awesome one by its name, or a glyph of our own (glyphs.css) by its own classes. */
export const iconClassOf = (icon: string): string => (icon.startsWith('fa-') ? `fa-solid ${icon}` : icon)
