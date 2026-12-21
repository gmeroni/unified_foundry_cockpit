/** 'Q3.26' -> 'Q3 2026'. For the scope label, the step names and the announcement. */
export function quarterLabel(key: string): string {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  return m ? `Q${m[1]} 20${m[2]}` : key;
}
