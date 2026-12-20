import { expect, it, vi } from "vitest";
import { matchingEncryptedKey, resolveTranslationApiKey } from "../../../desktop/electron/translation-credentials";

it("only reuses the stored translation key for the connection it was saved with", () => {
  const saved = { provider: "deepseek" as const, baseUrl: "https://api.deepseek.com/v1/", encryptedKey: "encrypted" };
  const same = { provider: saved.provider, baseUrl: "https://api.deepseek.com/v1/chat/completions" };
  const otherAddress = { ...same, baseUrl: "https://other.example/v1" };
  const otherProvider = { ...same, provider: "openai" as const };
  const decrypt = vi.fn(() => "stored-credential");
  expect(resolveTranslationApiKey(otherAddress, saved, decrypt)).toBe("");
  expect(resolveTranslationApiKey(otherProvider, saved, decrypt)).toBe("");
  expect(matchingEncryptedKey(otherAddress, saved)).toBeUndefined();
  expect(resolveTranslationApiKey({ ...otherAddress, apiKey: " new-credential " }, saved, decrypt)).toBe("new-credential");
  expect(decrypt).not.toHaveBeenCalled();
  expect(matchingEncryptedKey(same, saved)).toBe("encrypted");
  expect(resolveTranslationApiKey(same, saved, decrypt)).toBe("stored-credential");
  expect(decrypt).toHaveBeenCalledExactlyOnceWith("encrypted");
});
