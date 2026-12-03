export { collectEffectiveRows, rowOf } from "./effective-tables";
export type { Candidate, EffectiveRows, SourceRole, SourceSpec, Values } from "./effective-tables";
export { collectLoc, languagePackNames, LANGUAGE_LOC_PACKS } from "./loc-collector";
export type { CollectLocOptions } from "./loc-collector";
export { ImageIndex, imageMimeType, DEFAULT_IMAGE_PREFIXES } from "./image-index";
export { buildUnitCatalogue, buildUnitInfos, openCatalogueContext, resolveLocReferences } from "./unit-catalogue";
export {
  buildEncyclopedia,
  encyclopediaStatScale,
  summarizeEncyclopediaUnit,
  trimEncyclopediaUnit,
  ENCYCLOPEDIA_SKIN_ART,
  UNASSIGNED_RACE,
} from "./encyclopedia";
export type {
  BuildEncyclopediaOptions,
  Encyclopedia,
  EncyclopediaRace,
  EncyclopediaSkinArt,
  EncyclopediaStatScale,
  EncyclopediaUnit,
  EncyclopediaUnitSummary,
} from "./encyclopedia";
export type {
  BuildCatalogueOptions,
  CatalogueContext,
  CatalogueContextOptions,
  UnitAbility,
  UnitAttribute,
  UnitBody,
  UnitCampaign,
  UnitCatalogue,
  UnitInfo,
  UnitMissile,
  UnitOrigin,
  UnitTactics,
  UnitWeapon,
} from "./unit-catalogue";
