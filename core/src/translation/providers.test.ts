import { afterEach, describe, expect, it, vi } from "vitest";
import { isSameTranslationConnection, listTranslationModels, type TranslationCredentials } from "./providers";

const deepseek: TranslationCredentials = { provider: "deepseek", apiKey: "  test-key  " };

describe("translation provider model discovery", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gets DeepSeek model IDs with authentication and no prompt body", async () => {
    const fetchMock = vi.fn(async () => Response.json({ object: "list", data: [
      { id: "deepseek-reasoner", object: "model" }, { id: "deepseek-chat" }, { id: "deepseek-chat" }, null, { id: 0 },
    ] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: true, models: ["deepseek-chat", "deepseek-reasoner"] });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("https://api.deepseek.com/v1/models", {
      method: "GET", redirect: "error", headers: { authorization: "Bearer test-key", accept: "application/json" }, signal: expect.any(AbortSignal),
    });
  });

  it("uses the sibling endpoint for a custom OpenAI-compatible chat URL", async () => {
    const fetchMock = vi.fn(async () => Response.json({ data: [{ id: "custom-model" }] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listTranslationModels({ ...deepseek, provider: "openai", baseUrl: " https://example.test/compat/v2/chat/completions/ " }))
      .resolves.toEqual({ ok: true, models: ["custom-model"] });
    expect(fetchMock).toHaveBeenCalledWith("https://example.test/compat/v2/models", expect.anything());
  });

  it("compares providers and normalized API addresses to scope credentials", () => {
    expect(isSameTranslationConnection(deepseek, { ...deepseek, baseUrl: "https://API.DEEPSEEK.COM:443/v1/chat/completions/" })).toBe(true);
    expect(isSameTranslationConnection(deepseek, { ...deepseek, baseUrl: "https://example.test/v1" })).toBe(false);
    expect(isSameTranslationConnection(deepseek, { ...deepseek, provider: "openai", baseUrl: "https://api.deepseek.com/v1" })).toBe(false);
  });

  it("makes no request for invalid addresses or missing credentials", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const baseUrl of ["ftp://example.test/v1", "https://user:password@example.test/v1", "https://example.test/v1?token=secret"]) {
      await expect(listTranslationModels({ ...deepseek, baseUrl })).resolves.toEqual({ ok: false, error: "invalid-connection" });
    }
    await expect(listTranslationModels({ ...deepseek, apiKey: " " })).resolves.toEqual({ ok: false, error: "missing-key" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[401, "unauthorized"], [403, "unauthorized"], [404, "unsupported"], [429, "rate-limit"], [500, "request-failed"]])(
    "maps HTTP %s to %s without exposing response details",
    async (status, error) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("private response", { status })));
      await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error });
    },
  );

  it("distinguishes an empty list and invalid responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({ data: [{ name: "no-id" }] }))
      .mockResolvedValueOnce(new Response("invalid JSON"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error: "empty" });
    await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error: "invalid-response" });
    await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error: "invalid-response" });
  });

  it("handles network failure and timeout", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("fetch failed"); });
    vi.stubGlobal("fetch", fetchMock);
    await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error: "request-failed" });
    const signal = AbortSignal.abort(new DOMException("Timeout", "TimeoutError"));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(signal);
    try {
      await expect(listTranslationModels(deepseek)).resolves.toEqual({ ok: false, error: "timeout" });
      expect(timeout).toHaveBeenCalledWith(15_000);
    } finally {
      timeout.mockRestore();
    }
  });
});
