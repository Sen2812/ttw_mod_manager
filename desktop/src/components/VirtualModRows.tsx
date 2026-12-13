import { useEffect, type ReactNode, type RefObject } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";

/** Fixed row height for both catalog and profile lists (py-2.5 + 40px thumb + tags line). */
export const MOD_ROW_PX = 76;

export function useModListVirtualizer(count: number, scrollRef: RefObject<HTMLDivElement | null>) {
  return useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => MOD_ROW_PX,
    // Enough to hide mount/unmount; higher values cost more DnD/sortable work on the profile side.
    overscan: 6,
  });
}

interface VirtualModRowsProps<T> {
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  items: T[];
  getItemKey: (item: T, index: number) => string;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  renderItem: (item: T, index: number) => ReactNode;
}

export function VirtualModRows<T>({
  virtualizer,
  items,
  getItemKey,
  onVisibleRangeChange,
  renderItem,
}: VirtualModRowsProps<T>) {
  const virtualItems = virtualizer.getVirtualItems();
  const rangeStart = virtualItems[0]?.index;
  const rangeEnd = virtualItems[virtualItems.length - 1]?.index;

  useEffect(() => {
    if (!onVisibleRangeChange || rangeStart === undefined || rangeEnd === undefined) return;
    onVisibleRangeChange(rangeStart, rangeEnd);
  }, [onVisibleRangeChange, rangeStart, rangeEnd]);

  if (items.length === 0) return null;

  const totalSize = virtualizer.getTotalSize();

  return (
    <div
      className="relative w-full"
      style={{ height: `${totalSize}px`, contain: "strict" }}
    >
      {virtualItems.map(virtualRow => {
        const item = items[virtualRow.index];
        return (
          <div
            key={getItemKey(item, virtualRow.index)}
            data-index={virtualRow.index}
            className="absolute left-0 top-0 w-full"
            style={{
              height: `${MOD_ROW_PX}px`,
              transform: `translate3d(0, ${virtualRow.start}px, 0)`,
              contain: "layout paint style",
            }}
          >
            {renderItem(item, virtualRow.index)}
          </div>
        );
      })}
    </div>
  );
}
