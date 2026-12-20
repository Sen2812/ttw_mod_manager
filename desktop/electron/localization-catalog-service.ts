import { Worker } from "node:worker_threads";
import type { LocalizationCatalogResult } from "../../core/src/translation/localization-catalog";

export class LocalizationCatalogService {
  private worker?: Worker;
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (value: LocalizationCatalogResult) => void; reject: (reason: Error) => void }>();

  constructor(private readonly workerPath: () => string) {}

  scan(paths: string[]): Promise<LocalizationCatalogResult> {
    if (!paths.length) return Promise.resolve({ paths: [], unreadable: 0 });
    if (!this.worker) {
      const worker = new Worker(this.workerPath());
      this.worker = worker;
      const fail = (error: Error) => {
        if (this.worker !== worker) return;
        this.worker = undefined;
        for (const request of this.pending.values()) request.reject(error);
        this.pending.clear();
      };
      worker.on("error", fail);
      worker.on("exit", (code) => fail(new Error(`Localization catalog worker exited (${code})`)));
      worker.on("message", ({ id, paths, unreadable }: LocalizationCatalogResult & { id: number }) => {
        this.pending.get(id)?.resolve({ paths, unreadable });
        this.pending.delete(id);
      });
      worker.unref();
    }
    const worker = this.worker;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, paths });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }
}
