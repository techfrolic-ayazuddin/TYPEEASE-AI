/** One shutdown transaction; flush only after native writes and their callbacks finish. */
export class Shutdown {
  private pending: Promise<void> | null = null;
  complete = false;
  constructor(
    private readonly cancel: () => void,
    private readonly stop: () => Promise<void>,
    private readonly flush: () => void,
  ) {}
  run(): Promise<void> {
    if (this.complete) return Promise.resolve();
    if (this.pending) return this.pending;
    this.pending = (async () => {
      this.cancel();
      await this.stop();
      this.flush();
      this.complete = true;
    })().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
}
