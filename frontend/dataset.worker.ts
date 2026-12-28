import { t, format, setMessages } from "./i18n";
import { validate, type Dataset } from "./contracts";
import { profile, transform, fingerprint } from "./data-engine";
import { executeQuery, BoundedCache, type QueryResult } from "./query-engine";
let dataset: Dataset | null = null,
  revision = "",
  quality: ReturnType<typeof profile>;
let cache = new BoundedCache<QueryResult>();
self.onmessage = async ({ data: m }: MessageEvent) => {
  if (m.type === "init") setMessages(m.messages, m.language);
  try {
    self.postMessage({
      id: m.id,
      type: "progress",
      progress: 5,
      stage: t("Проверка"),
    });
    if (m.type === "init") {
      const errors = validate("Dataset", m.dataset);
      if (errors.length) throw Error(errors[0].message);
      dataset = m.dataset;
      revision = m.revision;
      quality = profile(dataset!);
      cache = new BoundedCache();
      self.postMessage({
        id: m.id,
        type: "ready",
      });
      return;
    }
    if (!dataset) throw Error(t("Dataset не е вчитан. Повтори."));
    if (m.type === "prepare") {
      const hash = m.hash || (await fingerprint(dataset));
      let result = dataset;
      for (const op of m.operations) result = transform(result, op, hash);
      self.postMessage({
        id: m.id,
        type: "result",
        result: {
          dataset: result,
          hash,
        },
      });
      return;
    }
    const key = JSON.stringify([
      revision,
      dataset.preparation ?? null,
      m.query,
    ]);
    const cached = cache.get(key);
    self.postMessage({
      id: m.id,
      type: "progress",
      progress: 30,
      stage: cached ? t("Кеш") : t("Филтри и пресметки"),
    });
    const result = cached ?? executeQuery(dataset, m.query, quality);
    if (!cached) cache.set(key, result);
    self.postMessage({
      id: m.id,
      type: "result",
      result,
    });
  } catch (e) {
    self.postMessage({
      id: m.id,
      type: "error",
      error: {
        code: "analysis_failed",
        message: (e as Error).message,
        retryable: true,
      },
    });
  }
};
