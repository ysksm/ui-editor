/** その項目を除いた写し（元のものは変えない）。 */
export function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const out: Partial<T> = { ...value };
  delete out[key];
  return out as Omit<T, K>;
}
