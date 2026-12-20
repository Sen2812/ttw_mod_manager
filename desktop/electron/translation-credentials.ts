import { isSameTranslationConnection, type TranslationConnection, type TranslationCredentials } from "../../core/src/translation/providers";

type SavedConnection = TranslationConnection & { encryptedKey?: string };

export function resolveTranslationApiKey(
  input: TranslationCredentials,
  saved: SavedConnection,
  decrypt: (encryptedKey: string) => string,
): string {
  const supplied = input.apiKey?.trim();
  if (supplied) return supplied;
  const encryptedKey = matchingEncryptedKey(input, saved);
  return encryptedKey ? decrypt(encryptedKey) : "";
}

export function matchingEncryptedKey(input: TranslationConnection, saved: SavedConnection): string | undefined {
  return isSameTranslationConnection(input, saved) ? saved.encryptedKey : undefined;
}
