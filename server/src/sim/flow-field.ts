/**
 * Shade pathing for one target.
 *
 * A 16 px grid covers the arena; cells that overlap an obstacle are blocked.
 * A 4-neighbour BFS stores the distance in cells from the target, and
 * `sampleDirection` turns that field into a chase direction. The module is
 * pure: the caller owns when fields are rebuilt.
 */
import type { Rect, Vec2 } from '@emberfall/shared';

/** Edge length of one pathing cell, in arena pixels. */
export const GRID_SIZE = 16;

/** Distance stored for a cell the BFS never reached. */
export const FLOW_UNREACHABLE = 0xffff;

function columnsFor(width: number): number {
  return Math.max(1, Math.ceil(width / GRID_SIZE));
}

function rowsFor(height: number): number {
  return Math.max(1, Math.ceil(height / GRID_SIZE));
}

function cellIndex(column: number, row: number, columns: number): number {
  return row * columns + column;
}

function clampCell(value: number, limit: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > limit - 1) {
    return limit - 1;
  }
  return value;
}

/** True when the cell's 16 px rect overlaps the obstacle by positive area. */
function cellOverlapsRect(column: number, row: number, rect: Rect): boolean {
  const left = column * GRID_SIZE;
  const top = row * GRID_SIZE;
  return (
    left < rect.x + rect.width &&
    left + GRID_SIZE > rect.x &&
    top < rect.y + rect.height &&
    top + GRID_SIZE > rect.y
  );
}

function markBlocked(
  blocked: Uint8Array,
  obstacles: readonly Rect[],
  columns: number,
  rows: number,
): void {
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      for (const obstacle of obstacles) {
        if (cellOverlapsRect(column, row, obstacle)) {
          blocked[cellIndex(column, row, columns)] = 1;
          break;
        }
      }
    }
  }
}

/** The walkable cell nearest to a point, or -1 when every cell is blocked. */
function nearestWalkableCell(
  blocked: Uint8Array,
  columns: number,
  rows: number,
  column: number,
  row: number,
): number {
  if (blocked[cellIndex(column, row, columns)] !== 1) {
    return cellIndex(column, row, columns);
  }

  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let candidateRow = 0; candidateRow < rows; candidateRow += 1) {
    for (let candidateColumn = 0; candidateColumn < columns; candidateColumn += 1) {
      if (blocked[cellIndex(candidateColumn, candidateRow, columns)] === 1) {
        continue;
      }
      const dx = candidateColumn - column;
      const dy = candidateRow - row;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = cellIndex(candidateColumn, candidateRow, columns);
      }
    }
  }
  return best;
}

/**
 * Builds a distance field toward `target`. Blocked cells keep
 * {@link FLOW_UNREACHABLE}; a target inside geometry snaps to the nearest
 * walkable cell.
 */
export function buildFlowField(
  obstacles: readonly Rect[],
  width: number,
  height: number,
  target: Vec2,
): Uint16Array {
  const columns = columnsFor(width);
  const rows = rowsFor(height);
  const total = columns * rows;
  const field = new Uint16Array(total);
  field.fill(FLOW_UNREACHABLE);

  const blocked = new Uint8Array(total);
  markBlocked(blocked, obstacles, columns, rows);

  const targetColumn = clampCell(Math.floor(target.x / GRID_SIZE), columns);
  const targetRow = clampCell(Math.floor(target.y / GRID_SIZE), rows);
  const start = nearestWalkableCell(blocked, columns, rows, targetColumn, targetRow);
  if (start === -1) {
    return field;
  }

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  field[start] = 0;
  queue[tail] = start;
  tail += 1;

  while (head < tail) {
    const index = queue[head] ?? 0;
    head += 1;
    const distance = field[index] ?? FLOW_UNREACHABLE;
    const column = index % columns;
    const row = (index - column) / columns;
    const nextDistance = distance + 1;

    if (column > 0) {
      const neighbour = cellIndex(column - 1, row, columns);
      if (field[neighbour] === FLOW_UNREACHABLE && blocked[neighbour] !== 1) {
        field[neighbour] = nextDistance;
        queue[tail] = neighbour;
        tail += 1;
      }
    }
    if (column < columns - 1) {
      const neighbour = cellIndex(column + 1, row, columns);
      if (field[neighbour] === FLOW_UNREACHABLE && blocked[neighbour] !== 1) {
        field[neighbour] = nextDistance;
        queue[tail] = neighbour;
        tail += 1;
      }
    }
    if (row > 0) {
      const neighbour = cellIndex(column, row - 1, columns);
      if (field[neighbour] === FLOW_UNREACHABLE && blocked[neighbour] !== 1) {
        field[neighbour] = nextDistance;
        queue[tail] = neighbour;
        tail += 1;
      }
    }
    if (row < rows - 1) {
      const neighbour = cellIndex(column, row + 1, columns);
      if (field[neighbour] === FLOW_UNREACHABLE && blocked[neighbour] !== 1) {
        field[neighbour] = nextDistance;
        queue[tail] = neighbour;
        tail += 1;
      }
    }
  }

  return field;
}

/**
 * Unit direction from the point's cell toward the 8-neighbour cell with the
 * lowest reachable distance. Returns zero when the cell is unreachable or no
 * neighbour is closer to the target.
 */
export function sampleDirection(
  field: Uint16Array,
  width: number,
  height: number,
  position: Vec2,
): Vec2 {
  const columns = columnsFor(width);
  const rows = rowsFor(height);
  const column = clampCell(Math.floor(position.x / GRID_SIZE), columns);
  const row = clampCell(Math.floor(position.y / GRID_SIZE), rows);
  const current = field[cellIndex(column, row, columns)] ?? FLOW_UNREACHABLE;
  if (current === FLOW_UNREACHABLE) {
    return { x: 0, y: 0 };
  }

  let bestDistance = current;
  let bestColumn = column;
  let bestRow = row;

  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
      if (columnOffset === 0 && rowOffset === 0) {
        continue;
      }
      const neighbourColumn = column + columnOffset;
      const neighbourRow = row + rowOffset;
      if (neighbourColumn < 0 || neighbourColumn >= columns) {
        continue;
      }
      if (neighbourRow < 0 || neighbourRow >= rows) {
        continue;
      }
      const distance = field[cellIndex(neighbourColumn, neighbourRow, columns)] ?? FLOW_UNREACHABLE;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestColumn = neighbourColumn;
        bestRow = neighbourRow;
      }
    }
  }

  if (bestColumn === column && bestRow === row) {
    return { x: 0, y: 0 };
  }

  const dx = bestColumn - column;
  const dy = bestRow - row;
  const length = Math.hypot(dx, dy);
  return { x: dx / length, y: dy / length };
}
