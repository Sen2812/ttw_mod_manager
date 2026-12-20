import type { LocEntry } from "../db/loc-file";
import { completeTranslation, type TranslationProvider } from "./providers";

export type { TranslationProvider } from "./providers";

export interface TranslationConfig {
  provider: TranslationProvider;
  apiKey: string;
  baseUrl?: string;
  model: string;
  sourceLanguage: string;
  targetLanguage: string;
  prompt?: string;
  draft?: string;
}

export interface TranslationReference {
  key: string;
  text: string;
  sourceText?: string;
  sourceKey?: string;
  locPath?: string;
}

function keyTokens(key: string): Set<string> {
  return new Set(key.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2 && !/^(?:wh\d|main|dlc\d+|localised|localized|description|name|text|tooltip|tables?)$/.test(token)));
}

function textTokens(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
}

function overlapScore(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const token of left) if (right.has(token)) common++;
  return common / (left.size + right.size - common);
}

/** Exact key matches win. Fuzzy candidates are drawn from key overlap and, only for same-language text, source-text overlap. */
export function findTranslationReferences(
  entry: LocEntry,
  index: TranslationReference[],
  options: { sourceAndIndexLanguageMatch: boolean; locPath?: string; limit?: number },
): TranslationReference[] {
  const exact = index.filter((candidate) => candidate.key === entry.key)
    .sort((a, b) => Number(b.locPath === options.locPath) - Number(a.locPath === options.locPath));
  if (exact.length) return exact.slice(0, options.limit ?? 3);
  const sourceKeyTokens = keyTokens(entry.key);
  const sourceTextTokens = options.sourceAndIndexLanguageMatch ? textTokens(entry.text) : new Set<string>();
  return index.map((candidate) => {
    const keyScore = overlapScore(sourceKeyTokens, keyTokens(candidate.key));
    const textScore = options.sourceAndIndexLanguageMatch ? overlapScore(sourceTextTokens, textTokens(candidate.sourceText ?? "")) : 0;
    const pathScore = options.locPath && candidate.locPath === options.locPath ? 0.2 : 0;
    return { candidate, score: keyScore * 0.55 + textScore * 0.35 + pathScore };
  }).filter((item) => item.score >= 0.18).sort((a, b) => b.score - a.score)
    .slice(0, options.limit ?? 3).map((item) => item.candidate);
}

export const BUILTIN_TRANSLATION_PROMPT = [
  "You are a professional game localization translator.",
  "Translate only the provided values from the source language into the target language.",
  "Preserve every localization key, tag, placeholder, number, markup token, and line-break escape exactly.",
  "Keep proper nouns consistent with the reference localization when one is supplied.",
  "Return strict JSON as an array of objects with the same key and a translated text field.",
  "Do not add commentary or markdown fences.",
].join(" ");

const TOKEN = "__TTW_TOKEN_";
const PROTECTED = /(?:\\\\n|\\n|\[\[[^\]]+\]\]|\{\{[^}]+\}\}|%\+?\w+|<[^>]+>)/g;

function protect(text: string): { value: string; tokens: string[] } {
  const tokens: string[] = [];
  const value = text.replace(PROTECTED, (match) => {
    const index = tokens.push(match) - 1;
    return `${TOKEN}${index}__`;
  });
  return { value, tokens };
}

function restore(text: string, tokens: string[]): string {
  return text.replace(new RegExp(`${TOKEN}(\\d+)__`, "g"), (_match, index) => tokens[Number(index)] ?? _match);
}

export function buildTranslationPrompt(
  entries: LocEntry[],
  references: TranslationReference[],
  config: Pick<TranslationConfig, "sourceLanguage" | "targetLanguage" | "prompt" | "draft">,
): string {
  const refMap = new Map<string, TranslationReference[]>();
  for (const item of references) {
    const sourceKey = item.sourceKey ?? item.key;
    const group = refMap.get(sourceKey) ?? [];
    group.push(item);
    refMap.set(sourceKey, group);
  }
  const rows = entries.map((entry) => {
    const protectedSource = protect(entry.text);
    const usedIndices = new Set<number>();
    return {
      key: entry.key,
      source: protectedSource.value,
      draft: config.draft?.replace(PROTECTED, (token) => {
        const index = protectedSource.tokens.findIndex((sourceToken, i) => sourceToken === token && !usedIndices.has(i));
        if (index >= 0) usedIndices.add(index);
        return index < 0 ? token : `${TOKEN}${index}__`;
      }),
      references: (refMap.get(entry.key) ?? []).map(({ key, text, sourceText }) => ({ key, text, sourceText })),
    };
  });
  return [
    config.prompt?.trim() || BUILTIN_TRANSLATION_PROMPT,
    `Source language: ${config.sourceLanguage}`,
    `Target language: ${config.targetLanguage}`,
    config.draft === undefined ? "Translate the source." : "Polish the supplied draft in the target language. Check it against the source for meaning and preserve every game token from the source.",
    "Reference values are optional and should be used for terminology only.",
    JSON.stringify(rows),
  ].join("\n");
}

async function translateBatch(entries: LocEntry[], references: TranslationReference[], config: TranslationConfig): Promise<Map<string, string>> {
  const content = await completeTranslation(config, {
    model: config.model.trim(),
    systemPrompt: config.prompt?.trim() || BUILTIN_TRANSLATION_PROMPT,
    userPrompt: buildTranslationPrompt(entries, references, config),
  });
  if (!content) throw new Error("LLM returned an empty response");
  const json = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  let translated: Array<{ key: string; text: string }>;
  try { translated = JSON.parse(json); } catch { throw new Error("LLM response was not valid JSON"); }
  if (!Array.isArray(translated)) throw new Error("LLM response must be a JSON array");
  return new Map(translated.filter((entry) => entry && typeof entry.key === "string" && typeof entry.text === "string" && entry.text.trim()).map((entry) => [entry.key, entry.text]));
}

export async function translateLocEntries(entries: LocEntry[], references: TranslationReference[], config: TranslationConfig): Promise<{ entries: LocEntry[]; translatedCount: number }> {
  if (!config.apiKey.trim()) throw new Error("An API key is required");
  if (!config.model.trim()) throw new Error("A model is required");
  const resultByKey = new Map<string, string>();
  for (let offset = 0; offset < entries.length; offset += 30) {
    const batch = entries.slice(offset, offset + 30);
    const batchKeys = new Set(batch.map((entry) => entry.key));
    const translated = await translateBatch(batch, references.filter((reference) => batchKeys.has(reference.sourceKey ?? reference.key)), config);
    for (const [key, value] of translated) resultByKey.set(key, value);
  }
  const output = entries.map((entry) => {
    const value = resultByKey.get(entry.key);
    if (typeof value !== "string") return entry;
    const protectedSource = protect(entry.text);
    for (let tokenIndex = 0; tokenIndex < protectedSource.tokens.length; tokenIndex++) {
      if (!value.includes(`${TOKEN}${tokenIndex}__`)) {
        throw new Error(`Translation changed a required game token in key: ${entry.key}`);
      }
    }
    return { ...entry, text: restore(value, protectedSource.tokens) };
  });
  return { entries: output, translatedCount: output.filter((entry) => resultByKey.has(entry.key)).length };
}
