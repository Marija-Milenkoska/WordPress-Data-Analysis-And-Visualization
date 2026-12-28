import { t, format } from "./i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "./contracts";
import { JobClient } from "./worker-client";
import type { Query, QueryResult } from "./query-engine";
export const createWorker = () =>
  new Worker(new URL("./dataset.worker.ts", import.meta.url), {
    type: "module",
  });
export function useAnalysis(
  dataset: Dataset,
  query: Query,
  revision = "snapshot:1",
) {
  const client = useRef<JobClient | null>(null),
    generation = useRef(0);
  const [state, setState] = useState<{
    data: QueryResult | null;
    error: string;
    loading: boolean;
    progress: number;
    stage: string;
    token?: symbol;
  }>({
    data: null,
    error: "",
    loading: true,
    progress: 0,
    stage: "",
  });
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify(query);
  const token = useMemo(() => Symbol(), [dataset, revision, key, retry]);
  useEffect(() => {
    client.current = new JobClient(createWorker, dataset, revision);
    return () => {
      generation.current++;
      client.current?.dispose();
      client.current = null;
    };
  }, [dataset, revision]);
  useEffect(() => {
    const id = ++generation.current;
    setState({
      token,
      data: null,
      error: "",
      loading: true,
      progress: 0,
      stage: t("Подготовка"),
    });
    client
      .current!.run<QueryResult>(
        {
          type: "query",
          query: JSON.parse(key),
        },
        (progress, stage) => {
          if (id === generation.current)
            setState((s) => ({
              ...s,
              progress,
              stage,
            }));
        },
      )
      .then((data) => {
        if (id === generation.current)
          setState({
            token,
            data,
            error: "",
            loading: false,
            progress: 100,
            stage: t("Готово"),
          });
      })
      .catch((e) => {
        if (id === generation.current)
          setState({
            token,
            data: null,
            error: e.message,
            loading: false,
            progress: 0,
            stage: "",
          });
      });
    return () => {
      generation.current++;
    };
  }, [dataset, revision, key, retry]);
  return {
    ...(state.token === token
      ? state
      : {
          data: null,
          error: "",
          loading: true,
          progress: 0,
          stage: t("Подготовка"),
        }),
    retry: () => setRetry((n) => n + 1),
    cancel: () => {
      generation.current++;
      client.current?.cancel();
      setState({
        token,
        data: null,
        error: t("Обработката е откажана."),
        loading: false,
        progress: 0,
        stage: "",
      });
    },
  };
}
