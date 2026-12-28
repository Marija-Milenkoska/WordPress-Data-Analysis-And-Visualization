import { t, format, getMessages, getLanguage } from "./i18n";
import type { Dataset } from "./contracts";
export type WorkerLike = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;
export class JobClient {
  private worker: WorkerLike | null = null;
  private sequence = 0;
  private pending: {
    id: number;
    resolve: (v: any) => void;
    reject: (e: Error) => void;
    progress?: (p: number, s: string) => void;
  } | null = null;
  constructor(
    private factory: () => WorkerLike,
    private dataset: Dataset,
    private revision: string,
  ) {}
  run<T>(
    body: Record<string, unknown>,
    progress?: (p: number, s: string) => void,
  ): Promise<T> {
    if (this.pending) this.cancel();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending = {
        id,
        resolve,
        reject,
        progress,
      };
      try {
        if (!this.worker) {
          const w = this.factory();
          this.worker = w;
          w.onmessage = (e) => {
            if (w !== this.worker || e.data.id !== this.pending?.id) return;
            const m = e.data;
            if (m.type === "ready") {
              w.postMessage({
                ...body,
                id,
              });
              return;
            }
            if (m.type === "progress") {
              this.pending?.progress?.(m.progress, m.stage);
              return;
            }
            const p = this.pending;
            this.pending = null;
            if (m.type === "error") p?.reject(Error(m.error.message));
            else if (m.type === "result") p?.resolve(m.result);
          };
          w.onerror = () => this.fail(t("Worker прекина. Притисни Повтори."));
          w.onmessageerror = () =>
            this.fail(t("Worker врати нечитлив резултат. Повтори."));
          w.postMessage({
            id,
            type: "init",
            messages: getMessages(),
            language: getLanguage(),
            dataset: this.dataset,
            revision: this.revision,
          });
        } else {
          // Each request owns its callback/body, including after a cache hit.
          const w = this.worker;
          w.onmessage = (e) => {
            if (w !== this.worker || e.data.id !== this.pending?.id) return;
            if (e.data.type === "progress") {
              this.pending?.progress?.(e.data.progress, e.data.stage);
              return;
            }
            const p = this.pending;
            this.pending = null;
            if (e.data.type === "error") p?.reject(Error(e.data.error.message));
            else if (e.data.type === "result") p?.resolve(e.data.result);
          };
          w.postMessage({
            ...body,
            id,
          });
        }
      } catch (e) {
        this.fail((e as Error).message);
      }
    });
  }
  private fail(message: string) {
    this.worker?.terminate();
    this.worker = null;
    const p = this.pending;
    this.pending = null;
    p?.reject(Error(message));
  }
  cancel() {
    this.sequence++;
    this.fail(t("Обработката е откажана. Повтори кога си подготвен."));
  }
  dispose() {
    this.cancel();
  }
}
