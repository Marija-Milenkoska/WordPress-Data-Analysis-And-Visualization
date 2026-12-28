import { t, format } from "./i18n";
import { validate, type Dataset, type DashboardConfig } from "./contracts";
export type Metadata = {
  id: number;
  ownerId: number;
  title: string;
  revision: number;
  datasetId: number;
  bytes: number;
  createdAt: string;
  updatedAt: string;
};
export type Saved<T> = Metadata & {
  data: T;
};
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    public code = "",
    public dependencies: {
      id: number;
      title: string;
    }[] = [],
  ) {
    super(message);
  }
}
export class CreateIdentity {
  private body = "";
  private key = "";
  for(data: unknown) {
    const body = JSON.stringify(data);
    if (body !== this.body || !this.key) {
      this.body = body;
      this.key = crypto.randomUUID();
    }
    return this.key;
  }
  reset() {
    this.body = "";
    this.key = "";
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  requestKey?: string,
): Promise<T> {
  if (!window.DataScopeWP)
    throw Error(
      t("Зачувување бара WordPress. Отвори DataScope од WordPress менито."),
    );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const send = () =>
      fetch(window.DataScopeWP!.root + path, {
        signal: controller.signal,
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-WP-Nonce": window.DataScopeWP!.nonce,
          ...(requestKey
            ? {
                "X-DataScope-Request": requestKey,
              }
            : {}),
        },
        ...(data === undefined
          ? {}
          : {
              body: JSON.stringify(data),
            }),
      });
    let response = await send();
    let body = await response.json();
    if (
      body.code === "rest_cookie_invalid_nonce" &&
      window.DataScopeWP.nonceUrl
    ) {
      const renewed = await fetch(window.DataScopeWP.nonceUrl, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      const nonce = (await renewed.text()).trim();
      if (!renewed.ok || !/^[a-zA-Z0-9]{10}$/.test(nonce))
        throw new ApiError(
          t(
            "Сесијата истече. Најави се повторно во WordPress со истиот корисник во друг таб, па повтори Зачувај тука. Локалните промени се задржани.",
          ),
          401,
          "session_expired",
        );
      window.DataScopeWP.nonce = nonce;
      // Retry once only: the rejected nonce request did not execute a mutation.
      response = await send();
      body = await response.json();
    }
    if (!response.ok)
      throw new ApiError(
        `${body.message ?? t("Барањето не успеа.")} ${(body.data?.fields ?? [])
          .slice(0, 5)
          .map(
            (e: { path: string; message: string }) => `${e.path}: ${e.message}`,
          )
          .join("; ")}`,
        response.status,
        body.code,
        body.data?.dependencies ?? [],
      );
    return body as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      controller.signal.aborted
        ? t(
            "Барањето истече. Исходот е непознат; Повтори го истото зачувување без да го менуваш документот.",
          )
        : t("Мрежна грешка. Податоците остануваат локални; обиди се повторно."),
    );
  } finally {
    clearTimeout(timer);
  }
}
export function assertDataset(data: unknown): asserts data is Dataset {
  const errors = validate("Dataset", data);
  if (errors.length)
    throw Error(
      errors
        .slice(0, 5)
        .map((e) => `${e.path}: ${e.message}`)
        .join("; "),
    );
}
export function assertDashboard(
  data: unknown,
  dataset: Dataset,
): asserts data is DashboardConfig {
  const errors = validate("DashboardConfig", data, dataset);
  if (errors.length)
    throw Error(errors.map((e) => `${e.path}: ${e.message}`).join("; "));
}
