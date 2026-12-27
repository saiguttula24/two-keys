/** A copy of what the model sent. Everything is read once, so nothing can change between the question and the run. */
export function copyArguments(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Array.from(value, copyArguments);
  if (!isPlainObject(value)) throw new TypeError('The arguments must be plain JSON data');
  const fields = Object.entries(value).filter(([, item]) => item !== undefined);
  // As a key it would be invisible for the person, but could change what the tool reads
  if (fields.some(([key]) => key === '__proto__')) throw new TypeError('The arguments must not contain "__proto__"');
  return Object.fromEntries(fields.map(([key, item]) => [key, copyArguments(item)]));
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/** What JSON makes of a result. Getters and toJSON run here and never again. */
export function copyResult(value: unknown): unknown {
  const json = JSON.stringify(value, function (this: Record<string, unknown>, key: string, item: unknown) {
    const original = this[key];
    // As a list of numbers, bytes would carry private data past all patterns
    if (original instanceof ArrayBuffer || ArrayBuffer.isView(original)) return `(${original.byteLength} bytes)`;
    return typeof item === 'bigint' ? String(item) : item;
  });
  return json === undefined ? undefined : JSON.parse(json);
}

export type Leaf = string | number | boolean;

/** Rebuilds plain data with changed keys and leaves. `path` holds the names of the fields around a leaf. */
export function mapData(
  value: unknown,
  changeLeaf: (leaf: Leaf, path: readonly string[]) => Leaf,
  changeKey: (key: string) => string,
  path: readonly string[] = [],
): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => mapData(item, changeLeaf, changeKey, path));
  if (typeof value !== 'object') return changeLeaf(value as Leaf, path);
  const fields = Object.entries(value);
  return Object.fromEntries(fields.map(([key, item]) => [changeKey(key), mapData(item, changeLeaf, changeKey, [...path, key])]));
}

export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

/** The same text for the same data, whatever the order of the fields */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  const fields = Object.entries(value).filter(([, item]) => item !== undefined);
  fields.sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${fields.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
}
