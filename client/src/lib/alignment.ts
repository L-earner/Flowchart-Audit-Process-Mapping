import type { XYPosition } from "@xyflow/react";
import type { ProcessGraph } from "../types";

const SNAP_PIXELS = 10;

/** Snap each axis independently to the nearest directly connected handle. */
export function snapPosition(
  id: string,
  position: XYPosition,
  edges: ProcessGraph["edges"],
  center: (id: string) => XYPosition | undefined,
  zoom: number,
): XYPosition {
  const current = center(id);
  if (!current) return position;
  const tolerance = SNAP_PIXELS / zoom;
  let dx = Infinity;
  let dy = Infinity;
  for (const { source, target } of edges) {
    const other = source === id ? target : target === id ? source : undefined;
    if (!other || other === id) continue;
    const neighbor = center(other);
    if (!neighbor) continue;
    const x = neighbor.x - current.x;
    const y = neighbor.y - current.y;
    if (Math.abs(x) < Math.abs(dx)) dx = x;
    if (Math.abs(y) < Math.abs(dy)) dy = y;
  }
  return {
    x: position.x + (Math.abs(dx) <= tolerance ? dx : 0),
    y: position.y + (Math.abs(dy) <= tolerance ? dy : 0),
  };
}
