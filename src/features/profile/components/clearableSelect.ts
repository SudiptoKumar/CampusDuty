// Radix Select forbids an empty-string item value, so clearing a
// select uses this sentinel in the UI and saves null to the profile.
export const NONE_VALUE = '__none__';

export function clearableSelectValue(current: string | number | null | undefined): string {
  return current === null || current === undefined || current === ''
    ? NONE_VALUE
    : String(current);
}

export function nullableFromSelect(value: string): string | null {
  return value === NONE_VALUE ? null : value;
}
