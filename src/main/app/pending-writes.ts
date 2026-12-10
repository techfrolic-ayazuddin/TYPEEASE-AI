/** Keep native clipboard restoration alive until every in-flight write settles. */
export class PendingWrites {
  private readonly pending = new Set<Promise<unknown>>();
  get busy(): boolean {
    return this.pending.size > 0;
  }
  async track<T>(work: Promise<T>): Promise<T> {
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }
  async drain(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }
}
