/** Remove the game's inline markup (`[[b]]`, `[[img:x]][[/img]]`, `{{tr:x}}`) from loc text. */
export function stripGameMarkup(text: string): string {
  return text
    .replace(/\[\[img:[^\]]*\]\]\s*\[\[\/img\]\]/g, "")
    .replace(/\[\[\/?[a-z]+(?::[^\]]*)?\]\]/gi, "")
    .replace(/\{\{tr:([^}]*)\}\}/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
