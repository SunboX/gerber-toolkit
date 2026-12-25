/** Rows of a grid. A whole number holds the column and the row of a cell. */
const ROWS = 2 ** 26
/** Smallest size in millimeters that counts for a cell. */
const MIN_EXTENT = 0.001

/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds Bounds in millimeters. */

/**
 * Finds the entries near a place without looking at all of them. Entries of
 * about the same size share a grid with cells of that size.
 */
export class GerberBoundsIndex {
    /** @type {Map<number, Map<number, Bounds[]>>} Entries by cell size and cell. */
    #grids = new Map()

    /**
     * @param {Bounds[]} entries Entries with their bounds.
     */
    constructor(entries) {
        for (const entry of entries) this.#add(entry)
    }

    /**
     * Returns the entries whose bounds touch other bounds.
     * @param {Bounds} bounds Bounds to look at.
     * @returns {Bounds[]} Entries as they were handed over.
     */
    near(bounds) {
        const found = new Set()
        for (const [size, cells] of this.#grids) {
            for (const entries of GerberBoundsIndex.#cells(
                cells,
                size,
                bounds
            )) {
                for (const entry of entries) {
                    if (GerberBoundsIndex.#touches(entry, bounds)) {
                        found.add(entry)
                    }
                }
            }
        }
        return [...found]
    }

    /**
     * Puts an entry into all cells that it touches.
     * @param {Bounds} entry Entry.
     * @returns {void}
     */
    #add(entry) {
        const { minX, minY, maxX, maxY } = entry
        const extent = Math.max(maxX - minX, maxY - minY, MIN_EXTENT)
        // Damaged files hold shapes without a place, which cover no cell.
        if (!Number.isFinite(extent) || maxX < minX || maxY < minY) return

        // Cells are larger than their entries, which therefore touch no more
        // than two columns and two rows.
        const size = 2 ** (Math.floor(Math.log2(extent)) + 1)
        if (!this.#grids.has(size)) this.#grids.set(size, new Map())
        const cells = this.#grids.get(size)
        const columns = [minX, maxX].map((x) => Math.floor(x / size))
        const rows = [minY, maxY].map((y) => Math.floor(y / size))
        for (const column of new Set(columns)) {
            for (const row of new Set(rows)) {
                const cell = column * ROWS + row
                if (cells.has(cell)) cells.get(cell).push(entry)
                else cells.set(cell, [entry])
            }
        }
    }

    /**
     * Returns the entries of all cells under some bounds.
     * @param {Map<number, Bounds[]>} cells Cells of one grid.
     * @param {number} size Cell size.
     * @param {Bounds} bounds Bounds to look at.
     * @returns {Iterable<Bounds[]>} Entries by cell.
     */
    static #cells(cells, size, bounds) {
        const [left, bottom, right, top] = [
            bounds.minX,
            bounds.minY,
            bounds.maxX,
            bounds.maxY
        ].map((value) => Math.floor(value / size))
        const columns = right - left + 1
        const rows = top - bottom + 1
        // Below a large shape lie more cells than the grid has.
        if (columns * rows > cells.size) return cells.values()

        const lists = []
        // Counted from zero, because the numbers of cells that lie far away
        // are too large to be counted up.
        for (let column = 0; column < columns; column += 1) {
            for (let row = 0; row < rows; row += 1) {
                const entries = cells.get((left + column) * ROWS + bottom + row)
                if (entries) lists.push(entries)
            }
        }
        return lists
    }

    /**
     * Checks whether two bounds have a place in common.
     * @param {Bounds} one Bounds.
     * @param {Bounds} other Other bounds.
     * @returns {boolean}
     */
    static #touches(one, other) {
        return (
            one.minX <= other.maxX &&
            one.maxX >= other.minX &&
            one.minY <= other.maxY &&
            one.maxY >= other.minY
        )
    }
}
