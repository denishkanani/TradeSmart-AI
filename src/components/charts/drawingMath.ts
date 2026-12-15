/**
 * @fileoverview Pure coordinate-projection and hit-testing math for session-local chart drawings.
 * Stores drawings in time/price coordinates and projects them cleanly on pan, zoom, and resize.
 */

import type { UTCTimestamp } from 'lightweight-charts';
import type { ChartDrawing, TrendlineDrawing } from './chartTypes';

export interface CoordinateProjector {
  timeToX: (time: UTCTimestamp) => number | null;
  priceToY: (price: number) => number | null;
  width: number;
  height: number;
}

export interface ProjectedLineGeometry {
  id: string;
  type: ChartDrawing['type'];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  label: string;
  priceText?: string;
  role?: 'support' | 'resistance';
  dashed?: boolean;
}

/**
 * Finds the nearest available candle timestamp when switching timeframes so trendlines
 * stay anchored safely without throwing if an exact timestamp does not exist in the new interval.
 */
export function resolveNearestTimestamp(
  target: UTCTimestamp,
  sortedTimes: UTCTimestamp[],
): UTCTimestamp | null {
  if (sortedTimes.length === 0) return null;
  const t = Number(target);
  if (t <= Number(sortedTimes[0])) return sortedTimes[0];
  if (t >= Number(sortedTimes[sortedTimes.length - 1])) {
    return sortedTimes[sortedTimes.length - 1];
  }

  let lo = 0;
  let hi = sortedTimes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const midVal = Number(sortedTimes[mid]);
    if (midVal === t) return sortedTimes[mid];
    if (midVal < t) lo = mid + 1;
    else hi = mid - 1;
  }

  const prev = sortedTimes[Math.max(0, hi)];
  const next = sortedTimes[Math.min(sortedTimes.length - 1, lo)];
  return Math.abs(t - Number(prev)) <= Math.abs(Number(next) - t) ? prev : next;
}

export function projectDrawings(
  drawings: ChartDrawing[],
  projector: CoordinateProjector,
  sortedTimes: UTCTimestamp[],
): ProjectedLineGeometry[] {
  const projected: ProjectedLineGeometry[] = [];
  if (projector.width <= 0 || projector.height <= 0) return projected;

  for (const drawing of drawings) {
    if (drawing.type === 'horizontal' || drawing.type === 'support_resistance') {
      const y = projector.priceToY(drawing.price);
      if (y === null || !Number.isFinite(y)) continue;
      if (y < -40 || y > projector.height + 40) continue;

      projected.push({
        id: drawing.id,
        type: drawing.type,
        x1: 0,
        y1: y,
        x2: projector.width,
        y2: y,
        color: drawing.color,
        label: drawing.label,
        priceText: `₹${drawing.price.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        role: drawing.type === 'support_resistance' ? drawing.role : undefined,
        dashed: drawing.type === 'support_resistance',
      });
    } else if (drawing.type === 'trendline') {
      const startTime =
        projector.timeToX(drawing.start.time) !== null
          ? drawing.start.time
          : resolveNearestTimestamp(drawing.start.time, sortedTimes);
      const endTime =
        projector.timeToX(drawing.end.time) !== null
          ? drawing.end.time
          : resolveNearestTimestamp(drawing.end.time, sortedTimes);

      if (startTime === null || endTime === null) continue;
      const x1 = projector.timeToX(startTime);
      const y1 = projector.priceToY(drawing.start.price);
      const x2 = projector.timeToX(endTime);
      const y2 = projector.priceToY(drawing.end.price);

      if (
        x1 === null ||
        y1 === null ||
        x2 === null ||
        y2 === null ||
        !Number.isFinite(x1) ||
        !Number.isFinite(y1) ||
        !Number.isFinite(x2) ||
        !Number.isFinite(y2)
      ) {
        continue;
      }

      projected.push({
        id: drawing.id,
        type: 'trendline',
        x1,
        y1,
        x2,
        y2,
        color: drawing.color,
        label: drawing.label,
      });
    }
  }

  return projected;
}

export function distancePointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function findHitDrawingId(
  px: number,
  py: number,
  projected: ProjectedLineGeometry[],
  tolerancePx = 10,
): string | null {
  let closestId: string | null = null;
  let closestDist = tolerancePx;

  for (const item of projected) {
    const dist = distancePointToSegment(px, py, item.x1, item.y1, item.x2, item.y2);
    if (dist <= closestDist) {
      closestDist = dist;
      closestId = item.id;
    }
  }

  return closestId;
}

export function createTrendlineDrawing(
  start: TrendlineDrawing['start'],
  end: TrendlineDrawing['end'],
): TrendlineDrawing {
  return {
    id: `tl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'trendline',
    start,
    end,
    color: '#38BDF8',
    label: 'Trendline',
  };
}
