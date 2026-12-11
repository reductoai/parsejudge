import { useMemo } from "react";
import type { LayoutBlock, LayoutBox } from "./api.ts";
import { getBboxRenderInfo, type PositionedBox } from "./bboxClustering.ts";
import { colorForBlockType } from "./bboxColors.ts";

const rectPath = (b: LayoutBox): string => {
  const x0 = b.left * 1000;
  const y0 = b.top * 1000;
  const x1 = (b.left + b.width) * 1000;
  const y1 = (b.top + b.height) * 1000;
  return `M${x0},${y0} H${x1} V${y1} H${x0} Z`;
};

const clipHole = (base: LayoutBox, hole: LayoutBox): LayoutBox | null => {
  const left = Math.max(base.left, hole.left);
  const top = Math.max(base.top, hole.top);
  const right = Math.min(base.left + base.width, hole.left + hole.width);
  const bottom = Math.min(base.top + base.height, hole.top + hole.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
};

export interface BboxOverlayProps {
  readonly blocks: ReadonlyArray<LayoutBlock>;
  readonly hoveredId: string | null;
  readonly selectedId: string | null;
  readonly onHover: (blockId: string | null) => void;
  readonly onSelect: (blockId: string) => void;
}

/**
 * Studio-style bounding box overlay over the original page image:
 * - SVG fill layer with overlap holes punched out (non-compounding fills)
 * - Hit targets ordered by overlap cluster z-index (smaller boxes on top)
 * - Hover highlight + type label pill + selected emphasis/dimming
 */
export const BboxOverlay = ({ blocks, hoveredId, selectedId, onHover, onSelect }: BboxOverlayProps) => {
  const positioned = useMemo<ReadonlyArray<PositionedBox>>(
    () => blocks.flatMap((b) => (b.bbox === null ? [] : [{ id: b.id, type: b.type, bbox: b.bbox }])),
    [blocks],
  );
  const renderInfo = useMemo(() => getBboxRenderInfo(positioned), [positioned]);

  if (positioned.length === 0) return null;

  const hasSelection = selectedId !== null && positioned.some((p) => p.id === selectedId);

  return (
    <div className="bbox-layer">
      <svg className="bbox-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        {positioned.map((item) => {
          const info = renderInfo.get(item.id);
          const color = colorForBlockType(item.type);
          const isSelected = selectedId === item.id;
          const isHovered = hoveredId === item.id;
          const dimmed = hasSelection && !isSelected && !isHovered;

          // Punch out higher-z overlapping boxes unless this box is actively hovered or selected.
          const holes =
            isHovered || isSelected
              ? []
              : (info?.holes ?? []).flatMap((h) => {
                  const clipped = clipHole(item.bbox, h);
                  return clipped === null ? [] : [clipped];
                });

          const fillPath = [rectPath(item.bbox), ...holes.map(rectPath)].join(" ");
          const fillOpacity = isSelected ? 0.24 : isHovered ? 0.2 : dimmed ? 0.05 : 0.12;
          const strokeOpacity = isSelected ? 0.98 : isHovered ? 0.92 : dimmed ? 0.28 : 0.68;
          const strokeWidth = isSelected ? 2.5 : isHovered ? 2 : 1.2;

          return (
            <g key={item.id}>
              <path d={fillPath} fill={color.hex} fillOpacity={fillOpacity} fillRule="evenodd" />
              <rect
                x={item.bbox.left * 1000}
                y={item.bbox.top * 1000}
                width={item.bbox.width * 1000}
                height={item.bbox.height * 1000}
                fill="none"
                stroke={color.hex}
                strokeOpacity={strokeOpacity}
                strokeWidth={strokeWidth}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
      </svg>
      {positioned.map((item) => {
        const info = renderInfo.get(item.id);
        const color = colorForBlockType(item.type);
        const isSelected = selectedId === item.id;
        const isHovered = hoveredId === item.id;
        const showLabel = isHovered || isSelected;
        const zIndex = isSelected ? 1000 : isHovered ? 900 : (info?.zIndex ?? 1);
        const labelBelow = item.bbox.top < 0.04;
        return (
          <button
            key={item.id}
            type="button"
            className={`bbox-hit${isSelected ? " selected" : ""}${isHovered ? " hovered" : ""}`}
            aria-label={`${item.type} block`}
            aria-pressed={isSelected}
            data-bbox-id={item.id}
            data-bbox-type={item.type}
            style={{
              left: `${item.bbox.left * 100}%`,
              top: `${item.bbox.top * 100}%`,
              width: `${item.bbox.width * 100}%`,
              height: `${item.bbox.height * 100}%`,
              zIndex,
            }}
            onMouseEnter={() => onHover(item.id)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(item.id)}
            onBlur={() => onHover(null)}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item.id);
            }}
          >
            {showLabel && (
              <span className={`bbox-tag${labelBelow ? " below" : ""}`} style={{ backgroundColor: color.hex }}>
                {item.type}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
