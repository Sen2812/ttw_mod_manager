import type { EncyclopediaSkinArt } from "../../types";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE, useSkinPath } from "./skin";

/** An icon from the vanilla UI skin; renders nothing visible when the game ships no such file. */
export default function SkinIcon({ name, className = "w-5 h-5" }: { name: EncyclopediaSkinArt; className?: string }) {
  const path = useSkinPath(name);
  return <GameImage scope={ENCYCLOPEDIA_SCOPE} path={path} className={`${className} shrink-0 inline-block object-contain`} />;
}
