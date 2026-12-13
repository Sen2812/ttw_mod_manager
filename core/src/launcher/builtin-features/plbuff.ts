/**
 * Companion campaign-helpers mod detection (MCT + ttw_campaign_helpers).
 * The mod lives under repo mods/ and is NOT injected or bundled by the manager.
 */

/** Pack file name of the companion MCT mod. */
export const CAMPAIGN_HELPERS_MOD_PACK_NAME = "ttw_campaign_helpers.pack";

export function normalizePackName(name: string): string {
  return name.trim().toLowerCase().replace(/\\/g, "/").split("/").pop() ?? name.trim().toLowerCase();
}

/** Detect Mod Configuration Tool among enabled packs. */
export function isMctPackName(name: string): boolean {
  const n = normalizePackName(name);
  if (!n.endsWith(".pack")) return false;
  const base = n.slice(0, -5);
  return base.includes("mod_configuration_tool")
    || base === "mct"
    || base.startsWith("mct_")
    || base.startsWith("!mct");
}

export function isCampaignHelpersPackName(name: string): boolean {
  return normalizePackName(name) === normalizePackName(CAMPAIGN_HELPERS_MOD_PACK_NAME);
}

export function hasEnabledMct(enabledModNames: Iterable<string>): boolean {
  for (const name of enabledModNames) {
    if (isMctPackName(name)) return true;
  }
  return false;
}

export function hasEnabledCampaignHelpersMod(enabledModNames: Iterable<string>): boolean {
  for (const name of enabledModNames) {
    if (isCampaignHelpersPackName(name)) return true;
  }
  return false;
}
