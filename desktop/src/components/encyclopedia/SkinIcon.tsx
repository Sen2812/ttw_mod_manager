import type { EncyclopediaSkinArt } from "../../types";
import GameImage from "../units/GameImage";
import { useImageScope, useSkinPath } from "./skin";

/** An icon from the vanilla UI skin; renders nothing visible when the game ships no such file. */
export default function SkinIcon({ name, className = "w-5 h-5" }: { name: EncyclopediaSkinArt; className?: string }) {
  const path = useSkinPath(name);
  const scope = useImageScope();
  return <GameImage scope={scope} path={path} className={`${className} shrink-0 inline-block object-contain`} />;
}
