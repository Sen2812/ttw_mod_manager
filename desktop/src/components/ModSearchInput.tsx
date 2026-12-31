import { Search } from "lucide-react";

interface ModSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  /** Classes for the positioning wrapper (defaults to a plain relative box). */
  className?: string;
}

/** Shared search field for the catalog and the enabled-mod list. */
export default function ModSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = "relative",
}: ModSearchInputProps) {
  return (
    <div className={className}>
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-morandi-text-muted pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input-morandi !pl-8 !py-1.5 !text-xs w-full"
        aria-label={ariaLabel}
      />
    </div>
  );
}
