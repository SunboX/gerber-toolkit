const CONTAINMENT_TOLERANCE_MM = 0.0127

/** Rows of a grid. A whole number holds the column and the row of a cell. */
const ROWS = 2 ** 26

/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Box Bounds in millimeters. */

/**
 * Finds out whether an opening holds a shape without looking at all openings.
 * Openings of about the same size share a grid with cells of that size.
 */
export class GerberMaskOpeningIndex {
    /** @type {Map<number, Map<number, Box[]>>} Openings by cell size and cell. */
    #grids = new Map()

    /**
     * @param {Box[]} openings Bounds of the openings.
     */
    constructor(openings) {
        for (const opening of openings) this.#add(opening)
    }

    /**
     * Checks whether an opening fully contains a shape.
     * @param {Box} shape Bounds of the shape.
     * @returns {boolean}
     */
    holds(shape) {
        const x = (shape.minX + shape.maxX) / 2
        const y = (shape.minY + shape.maxY) / 2

        for (const [size, cells] of this.#grids) {
            // An opening that holds the shape covers its center.
            const openings = cells.get(
                GerberMaskOpeningIndex.#cell(
                    Math.floor(x / size),
                    Math.floor(y / size)
                )
            )
            if (
                openings?.some((opening) =>
                    GerberMaskOpeningIndex.#contains(opening, shape)
                )
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Puts an opening into all cells that it touches.
     * @param {Box} opening Bounds of the opening.
     * @returns {void}
     */
    #add(opening) {
        const minX = opening.minX - CONTAINMENT_TOLERANCE_MM
        const minY = opening.minY - CONTAINMENT_TOLERANCE_MM
        const maxX = opening.maxX + CONTAINMENT_TOLERANCE_MM
        const maxY = opening.maxY + CONTAINMENT_TOLERANCE_MM
        // An empty or unknown extent covers no cell.
        if (!(maxX >= minX && maxY >= minY)) return

        // Cells are larger than their openings, which therefore touch no more
        // than two columns and two rows.
        const extent = Math.max(maxX - minX, maxY - minY)
        const size = 2 ** (Math.floor(Math.log2(extent)) + 1)
        const columns = [minX, maxX].map((x) => Math.floor(x / size))
        const rows = [minY, maxY].map((y) => Math.floor(y / size))

        if (!this.#grids.has(size)) this.#grids.set(size, new Map())
        const cells = this.#grids.get(size)
        for (const column of new Set(columns)) {
            for (const row of new Set(rows)) {
                const cell = GerberMaskOpeningIndex.#cell(column, row)
                if (cells.has(cell)) cells.get(cell).push(opening)
                else cells.set(cell, [opening])
            }
        }
    }

    /**
     * Joins a column and a row to one number.
     * @param {number} column Column.
     * @param {number} row Row.
     * @returns {number}
     */
    static #cell(column, row) {
        return column * ROWS + row
    }

    /**
     * Checks whether an opening fully contains a shape.
     * @param {Box} opening Bounds of the opening.
     * @param {Box} shape Bounds of the shape.
     * @returns {boolean}
     */
    static #contains(opening, shape) {
        return (
            shape.minX >= opening.minX - CONTAINMENT_TOLERANCE_MM &&
            shape.minY >= opening.minY - CONTAINMENT_TOLERANCE_MM &&
            shape.maxX <= opening.maxX + CONTAINMENT_TOLERANCE_MM &&
            shape.maxY <= opening.maxY + CONTAINMENT_TOLERANCE_MM
        )
    }
}
