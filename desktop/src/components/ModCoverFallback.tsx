import {
  AudioLines, Castle, Flag, Languages, Map as MapIcon, Mountain, Package,
  PanelsTopLeft, ScrollText, Shield, Swords, Wrench, type LucideIcon,
} from "lucide-react";

const icons = new Map<string, LucideIcon>([
  ["campaign", Flag], ["faction", Flag], ["factions", Flag],
  ["units", Shield], ["unit", Shield], ["battle", Swords], ["battles", Swords],
  ["graphical", Mountain], ["graphics", Mountain], ["terrain", Mountain],
  ["ui", PanelsTopLeft], ["interface", PanelsTopLeft], ["map", MapIcon], ["maps", MapIcon],
  ["translation", Languages], ["translations", Languages], ["localization", Languages], ["localisation", Languages],
  ["music", AudioLines], ["audio", AudioLines], ["sound", AudioLines],
  ["building", Castle], ["buildings", Castle], ["script", ScrollText], ["scripting", ScrollText],
  ["fix", Wrench], ["bugfix", Wrench], ["patch", Wrench],
]);

/** Keep the same category symbol in both the list and the detail view. */
export default function ModCoverFallback({ tags }: { tags: string[] }) {
  const tag = tags.map((value) => value.trim().toLowerCase()).find((value) => icons.has(value));
  const Icon = (tag && icons.get(tag)) || Package;
  return (
    <span
      className="mod-cover-fallback"
      aria-hidden
    >
      <Icon strokeWidth={1.75} />
    </span>
  );
}
