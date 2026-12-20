export const DEFAULT_TRANSLATION_PROVIDER = "deepseek";

export type TranslationModelListError =
  | "invalid-connection" | "missing-key" | "unauthorized" | "unsupported" | "rate-limit"
  | "request-failed" | "timeout" | "invalid-response" | "empty";

export type TranslationModelListResult =
  | { ok: true; models: string[] }
  | { ok: false; error: TranslationModelListError };

export interface TranslationConnection {
  provider: TranslationProvider;
  baseUrl?: string;
}

export interface TranslationCredentials extends TranslationConnection {
  apiKey?: string;
}

interface CompletionRequest {
  model: string;
  systemPrompt: string;
  userPrompt: string;
}

interface TranslationProviderAdapter {
  normalizePath(path: string): string;
  listModels(baseUrl: string, apiKey: string): Promise<TranslationModelListResult>;
  complete(baseUrl: string, apiKey: string, request: CompletionRequest): Promise<string>;
}

const openAiCompatible: TranslationProviderAdapter = {
  normalizePath(path) {
    return path.replace(/\/(?:chat\/completions|models)$/, "");
  },
  async listModels(baseUrl, apiKey) {
    const signal = AbortSignal.timeout(15_000);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/models`, {
        method: "GET",
        redirect: "error",
        headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
        signal,
      });
    } catch {
      return { ok: false, error: signal.aborted ? "timeout" : "request-failed" };
    }
    if (!response.ok) {
      const error = response.status === 401 || response.status === 403 ? "unauthorized"
        : response.status === 404 || response.status === 405 || response.status === 501 ? "unsupported"
        : response.status === 429 ? "rate-limit" : "request-failed";
      return { ok: false, error };
    }
    let payload: unknown;
    try { payload = await response.json(); }
    catch { return { ok: false, error: signal.aborted ? "timeout" : "invalid-response" }; }
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : undefined;
    if (!Array.isArray(data)) return { ok: false, error: "invalid-response" };
    if (!data.length) return { ok: false, error: "empty" };
    const models = [...new Set(data.flatMap((row) => {
      const id = typeof row?.id === "string" ? row.id.trim() : "";
      return id ? [id] : [];
    }))].sort((a, b) => a.localeCompare(b));
    return models.length ? { ok: true, models } : { ok: false, error: "invalid-response" };
  },
  async complete(baseUrl, apiKey, request) {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: request.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: request.systemPrompt },
          { role: "user", content: request.userPrompt },
        ],
      }),
    });
    if (!response.ok) throw new Error(`LLM request failed (HTTP ${response.status})`);
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    return payload.choices?.[0]?.message?.content?.trim() ?? "";
  },
};

interface TranslationProviderDefinition {
  label: string;
  labelKey?: string;
  baseUrl: string;
  adapter: TranslationProviderAdapter;
}

// Add a provider here to expose it in settings and route model discovery and translation through its adapter.
const providers = {
  deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", adapter: openAiCompatible },
  openai: { label: "OpenAI compatible", labelKey: "translation.openAiCompatible", baseUrl: "https://api.openai.com/v1", adapter: openAiCompatible },
} satisfies Record<string, TranslationProviderDefinition>;

export type TranslationProvider = keyof typeof providers;

export const TRANSLATION_PROVIDERS = (Object.keys(providers) as TranslationProvider[]).map((id) => {
  const { label, labelKey, baseUrl }: TranslationProviderDefinition = providers[id];
  return { id, label, labelKey, baseUrl };
});

export function resolveTranslationBaseUrl(connection: TranslationConnection): string {
  if (!Object.prototype.hasOwnProperty.call(providers, connection.provider)) throw new Error("Unsupported translation provider");
  const provider = providers[connection.provider];
  const url = new URL(connection.baseUrl?.trim() || provider.baseUrl);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid translation API URL");
  }
  const apiPath = provider.adapter.normalizePath(url.pathname.replace(/\/+$/, ""));
  return `${url.origin}${apiPath}`;
}

export function isSameTranslationConnection(a: TranslationConnection, b: TranslationConnection): boolean {
  if (a.provider !== b.provider) return false;
  try { return resolveTranslationBaseUrl(a) === resolveTranslationBaseUrl(b); }
  catch { return false; }
}

export async function listTranslationModels(connection: TranslationCredentials): Promise<TranslationModelListResult> {
  let baseUrl: string;
  try { baseUrl = resolveTranslationBaseUrl(connection); }
  catch { return { ok: false, error: "invalid-connection" }; }
  const apiKey = connection.apiKey?.trim();
  if (!apiKey) return { ok: false, error: "missing-key" };
  return providers[connection.provider].adapter.listModels(baseUrl, apiKey);
}

export async function completeTranslation(connection: TranslationCredentials & { apiKey: string }, request: CompletionRequest): Promise<string> {
  const baseUrl = resolveTranslationBaseUrl(connection);
  return providers[connection.provider].adapter.complete(baseUrl, connection.apiKey.trim(), request);
}
