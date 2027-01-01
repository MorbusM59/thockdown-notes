/**
 * The one byte range a `Range` header asks for, of a file `size` bytes long:
 * `bytes=a-b`, `bytes=a-` or `bytes=-n`, the file's last n bytes. Null when
 * the header is absent or anything else (several ranges included), which a
 * server answers with the whole file; `unsatisfiable` when no byte of the
 * file is in the range, answered with status 416 (RFC 9110, section 14).
 */
export function httpByteRange(header: string | null, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^\s*bytes=\s*(\d*)-(\d*)\s*$/i.exec(header ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const length = Number(match[2]);
    if (length === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (match[2] && end < start) return null;
  if (start >= size) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}
