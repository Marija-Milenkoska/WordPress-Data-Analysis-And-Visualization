import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, CreateIdentity } from "../frontend/api";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function setup() {
  vi.stubGlobal("window", {
    DataScopeWP: { root: "/wp-json/datascope/v1/", nonce: "test" },
  });
}
describe("save failure and retry", () => {
  it("renews an expired nonce once without losing the POST identity", async () => {
    setup();
    window.DataScopeWP!.nonceUrl = "/wp-admin/admin-ajax.php?action=rest-nonce";
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ code: "rest_cookie_invalid_nonce" }),
      })
      .mockResolvedValueOnce({ ok: true, text: async () => "a123456789" })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 2 }) });
    vi.stubGlobal("fetch", fetcher);
    expect(
      await api("dashboards", "POST", { title: "A" }, "same-request-key"),
    ).toEqual({ id: 2 });
    expect(fetcher.mock.calls[2][1].headers["X-WP-Nonce"]).toBe("a123456789");
    expect(fetcher.mock.calls[2][1].headers["X-DataScope-Request"]).toBe(
      "same-request-key",
    );
  });
  it("an expired login keeps the draft and stops before resubmitting", async () => {
    setup();
    window.DataScopeWP!.nonceUrl = "/wp-admin/admin-ajax.php?action=rest-nonce";
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ code: "rest_cookie_invalid_nonce" }),
      })
      .mockResolvedValueOnce({ ok: false, text: async () => "0" });
    vi.stubGlobal("fetch", fetcher);
    await expect(api("dashboards", "POST", {})).rejects.toMatchObject({
      code: "session_expired",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("reuses creation identity until content changes or success resets it", () => {
    const identity = new CreateIdentity();
    const key = identity.for({ title: "A" });
    expect(identity.for({ title: "A" })).toBe(key);
    expect(identity.for({ title: "B" })).not.toBe(key);
    const next = identity.for({ title: "B" });
    identity.reset();
    expect(identity.for({ title: "B" })).not.toBe(next);
  });
  it("keeps session/conflict errors actionable and never resolves as success", async () => {
    setup();
    for (const [status, code] of [
      [403, "rest_cookie_invalid_nonce"],
      [409, "conflict"],
    ] as const) {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue({
            ok: false,
            status,
            json: async () => ({ code, message: "Retry", data: {} }),
          }),
      );
      await expect(api("dashboards/1", "PUT", {})).rejects.toMatchObject({
        status,
        code,
      });
    }
  });
  it("timeout rejects and identical POST retry carries the same request key", async () => {
    setup();
    vi.useFakeTimers();
    const identity = new CreateIdentity(),
      body = { title: "A" };
    const fetcher = vi.fn().mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const failed = api("dashboards", "POST", body, identity.for(body)).catch(
      (e) => e,
    );
    await vi.advanceTimersByTimeAsync(25000);
    expect(await failed).toBeInstanceOf(ApiError);
    expect((await failed).message).toContain("Исходот е непознат");
    fetcher.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 1 }) });
    expect(await api("dashboards", "POST", body, identity.for(body))).toEqual({
      id: 1,
    });
    expect(fetcher.mock.calls[0][1].headers["X-DataScope-Request"]).toBe(
      fetcher.mock.calls[1][1].headers["X-DataScope-Request"],
    );
  });
  it("retains dependency details on a blocked delete", async () => {
    setup();
    const dependencies = [{ id: 3, title: "Dashboard" }];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: false,
          status: 409,
          json: async () => ({
            code: "in_use",
            message: "In use",
            data: { dependencies },
          }),
        }),
    );
    await expect(api("datasets/1", "DELETE")).rejects.toMatchObject({
      dependencies,
    });
  });
});
