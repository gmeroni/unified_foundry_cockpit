/**
 * Pure helpers for Avatar: initials and the decorative colour of a person.
 */

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : (parts[0][1] ?? '');
  return (first + last).toUpperCase();
}

/** The CSS colour for a person's decorative token; the neutral group colour when missing. */
export function personColor(color: string | null): string {
  if (color && /^(tl-group-[1-8])$/.test(color)) return `var(--${color})`;
  if (color && /^--tl-group-[1-8]$/.test(color)) return `var(${color})`;
  return 'var(--tl-group-8)';
}
