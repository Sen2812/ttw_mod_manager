/** Preserve a readable identifier when artwork is absent or still loading. */
export default function UnitMonogram({ name }: { name: string }) {
  const first = name.trim().codePointAt(0);
  return (
    <span className="unit-monogram" aria-hidden>
      {first === undefined ? null : String.fromCodePoint(first)}
    </span>
  );
}
