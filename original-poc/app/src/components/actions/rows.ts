/**
 * 並び（アクション）の行ごとの key（純関数）。行を動かす・消す・外から並びが変わる（元に戻す）ときに、
 * 開いているフォームと打ちかけが、番号でなく中身に付いていくようにする。
 */
export interface Rows<T> {
  items: readonly T[];
  keys: readonly number[];
  /** 次に使う key。 */
  next: number;
}

export function firstRows<T>(items: readonly T[]): Rows<T> {
  return { items, keys: items.map((_, i) => i), next: items.length };
}

/**
 * 並びが `items` に変わった後の key。同じもの（同じオブジェクト）は同じ key のまま。
 * 長さが同じなら、同じ番号で中身だけが変わった行（欄を直した）も、同じ key のまま。ほかは新しい key。
 * 変わっていなければ、同じ `rows` を返す。
 */
export function trackRows<T>(rows: Rows<T>, items: readonly T[]): Rows<T> {
  const before = rows.items;
  const sameLength = before.length === items.length;
  if (sameLength && items.every((item, i) => item === before[i])) return rows;
  const used = new Set<number>();
  const found = items.map((item, i) => {
    // 同じものが 2 つ並ぶこともあるので、同じ番号のものから見る
    const at =
      before[i] === item && !used.has(i)
        ? i
        : before.findIndex((b, j) => b === item && !used.has(j));
    if (at >= 0) used.add(at);
    return at;
  });
  let next = rows.next;
  const keys = found.map((at, i) => {
    if (at >= 0) return rows.keys[at]!;
    return sameLength && !used.has(i) ? rows.keys[i]! : next++;
  });
  return { items, keys, next };
}
