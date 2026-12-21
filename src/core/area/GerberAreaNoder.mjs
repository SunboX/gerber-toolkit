import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'
import { GerberAreaMesh } from './GerberAreaMesh.mjs'
import { GerberAreaPoints } from './GerberAreaPoints.mjs'

// So few edges are compared with each other directly.
const SMALL_GROUP = 24
// A group of more edges that cannot be divided is searched for equal ones.
const LARGE_GROUP = 64
// Edges per cell that a division aims at, and its most columns and rows.
const CELL_LOAD = 8
const MOST_LINES = 2048
// An edge passes points up to one step beside it, a crossing is rounded by half
// a step. One more step covers the rounding of the overlap test.
const MARGIN = 2
// Listing an edge in one more cell takes as long as this many comparisons.
const LISTING_COST = 10
// So few tests of crossings against edges are made directly.
const FEW_TESTS = 512

/**
 * Splits edges wherever they cross, touch, or pass a corner or a crossing, and
 * moves every such place to the grid (snap rounding). Afterwards edges only
 * meet in common points, no matter how close to each other they were drawn. An
 * edge moves by less than one grid step.
 */
export class GerberAreaNoder {
    #edges
    #low
    #high
    #starts
    #ends
    #items
    #used
    #twins = null
    #points
    #crossing = new Float64Array(2)
    #nodeCount = 0
    #nodeEdge = new Int32Array(64)
    #nodePoint = new Int32Array(64)

    /** @param {import('./GerberAreaEdges.mjs').GerberAreaEdges} edges Edges in any position. */
    constructor(edges) {
        const { ay, by, count } = edges
        this.#edges = edges
        this.#low = new Float64Array(count)
        this.#high = new Float64Array(count)
        // No end has a point number yet.
        this.#starts = new Int32Array(count).fill(-1)
        this.#ends = new Int32Array(count).fill(-1)
        this.#items = new Int32Array(count * 3 + 64)
        for (let edge = 0; edge < count; edge += 1) {
            const rising = ay[edge] <= by[edge]
            this.#low[edge] = rising ? ay[edge] : by[edge]
            this.#high[edge] = rising ? by[edge] : ay[edge]
            this.#items[edge] = edge
        }
        this.#used = count
        this.#points = new GerberAreaPoints(count)
    }

    /**
     * Splits edges until they only meet in common points.
     * @param {import('./GerberAreaEdges.mjs').GerberAreaEdges} edges Edges in any position.
     * @returns {GerberAreaMesh} Points and split edges.
     */
    static split(edges) {
        return new GerberAreaNoder(edges).#split()
    }

    /**
     * Finds all places to split at and cuts the edges there.
     * @returns {GerberAreaMesh} Points and split edges.
     */
    #split() {
        const { count, ax, bx } = this.#edges
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (let edge = 0; edge < count; edge += 1) {
            if (ax[edge] < left) left = ax[edge]
            if (bx[edge] > right) right = bx[edge]
            if (this.#low[edge] < bottom) bottom = this.#low[edge]
            if (this.#high[edge] > top) top = this.#high[edge]
        }
        if (count) this.#divide(0, count, left, bottom, right + 1, top + 1)
        return this.#cutEdges()
    }

    /**
     * Handles the edges near a box. A box owns the points from its left and
     * lower side up to, without, the opposite sides.
     * @param {number} start First list position of the edges near the box.
     * @param {number} end List position after the last edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {void}
     */
    #divide(start, end, left, bottom, right, top) {
        const cells =
            end - start > SMALL_GROUP
                ? this.#cells(start, end, left, bottom, right, top)
                : null
        if (!cells) {
            const last =
                end - start > LARGE_GROUP ? this.#joinEqual(start, end) : end
            this.#compare(start, last, left, bottom, right, top)
            return
        }
        const { columns, first, height, rows, used, width } = cells
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const cell = row * columns + column
                if (first[cell] === first[cell + 1]) continue
                const cellLeft = left + column * width
                const cellBottom = bottom + row * height
                this.#divide(
                    first[cell],
                    first[cell + 1],
                    cellLeft,
                    cellBottom,
                    Math.min(right, cellLeft + width),
                    Math.min(top, cellBottom + height)
                )
            }
        }
        this.#used = used
    }

    /**
     * Sorts the edges near a box into cells.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {Record<string, any> | null} Cells with the list position of their first edge, or null when a division saves nothing.
     */
    #cells(start, end, left, bottom, right, top) {
        const count = end - start
        const cells = this.#layOut(start, end, left, bottom, right, top)
        const size = cells.columns * cells.rows
        if (size < 2) return null
        const first = new Int32Array(size + 1)
        for (let position = start; position < end; position += 1) {
            this.#locate(this.#items[position], cells, first, false)
        }
        const used = this.#used
        let total = 0
        let comparisons = 0
        for (let cell = 0; cell <= size; cell += 1) {
            const load = first[cell]
            first[cell] = used + total
            total += load
            comparisons += load * load
        }
        if (comparisons + total * LISTING_COST >= count * count) return null
        this.#reserve(total)
        this.#used = used + total
        const next = first.slice()
        for (let position = start; position < end; position += 1) {
            this.#locate(this.#items[position], cells, next, true)
        }
        return { ...cells, first, used }
    }

    /**
     * Makes room for more list entries.
     * @param {number} added Number of further entries.
     * @returns {void}
     */
    #reserve(added) {
        if (this.#used + added <= this.#items.length) return
        const larger = new Int32Array((this.#used + added) * 2)
        larger.set(this.#items)
        this.#items = larger
    }

    /**
     * Joins equal edges of a group. They are near the same boxes everywhere, so
     * the first one can stand for all of them.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @returns {number} List position after the last different edge.
     */
    #joinEqual(start, end) {
        const { ax, ay, bx, by, count } = this.#edges
        const items = this.#items
        const corners = new GerberAreaPoints()
        const pairs = new GerberAreaPoints()
        let last = start
        for (let position = start; position < end; position += 1) {
            const edge = items[position]
            const same =
                start +
                pairs.number(
                    corners.number(ax[edge], ay[edge]),
                    corners.number(bx[edge], by[edge])
                )
            if (same === last) {
                items[last] = edge
                last += 1
            } else {
                this.#twins ??= new Int32Array(count).fill(-1)
                this.#twins[edge] = items[same]
            }
        }
        return last
    }

    /**
     * Chooses columns and rows for a box, so that few edges reach into more
     * than one cell. Long edges get long cells.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {{ left: number, bottom: number, columns: number, rows: number, width: number, height: number }} Cells of whole grid steps.
     */
    #layOut(start, end, left, bottom, right, top) {
        const { ax, bx } = this.#edges
        const boxWidth = right - left
        const boxHeight = top - bottom
        let spreadX = 0
        let spreadY = 0
        for (let position = start; position < end; position += 1) {
            const edge = this.#items[position]
            const reachX = Math.min(bx[edge], right) - Math.max(ax[edge], left)
            const reachY =
                Math.min(this.#high[edge], top) -
                Math.max(this.#low[edge], bottom)
            if (reachX > 0) spreadX += reachX
            if (reachY > 0) spreadY += reachY
        }
        const wanted = Math.ceil((end - start) / CELL_LOAD)
        const share = Math.sqrt(
            (wanted * (spreadY + 1) * boxWidth) / ((spreadX + 1) * boxHeight)
        )
        const mostColumns = Math.min(wanted, MOST_LINES, boxWidth)
        const columns = Math.max(1, Math.min(Math.round(share), mostColumns))
        const mostRows = Math.min(MOST_LINES, boxHeight)
        const rows = Math.min(Math.ceil(wanted / columns), mostRows)
        const width = Math.ceil(boxWidth / columns)
        const height = Math.ceil(boxHeight / rows)
        return {
            left,
            bottom,
            columns: Math.ceil(boxWidth / width),
            rows: Math.ceil(boxHeight / height),
            width,
            height
        }
    }

    /**
     * Counts an edge in every cell it comes near, or lists it there.
     * @param {number} edge Edge.
     * @param {ReturnType<GerberAreaNoder['#layOut']>} cells Cells.
     * @param {Int32Array} counters Number of edges, or next list position, of every cell.
     * @param {boolean} list Whether to list the edge.
     * @returns {void}
     */
    #locate(edge, cells, counters, list) {
        const { bottom, columns, height, left, rows, width } = cells
        const startX = this.#edges.ax[edge]
        const endX = this.#edges.bx[edge]
        const minColumn = Math.floor((startX - MARGIN - left) / width)
        const maxColumn = Math.floor((endX + MARGIN - left) / width)
        const minRow = Math.floor((this.#low[edge] - MARGIN - bottom) / height)
        const maxRow = Math.floor((this.#high[edge] + MARGIN - bottom) / height)
        const firstColumn = minColumn < 0 ? 0 : minColumn
        const lastColumn = maxColumn < columns ? maxColumn : columns - 1
        const firstRow = minRow < 0 ? 0 : minRow
        const lastRow = maxRow < rows ? maxRow : rows - 1
        const isSlanted = maxColumn > minColumn && maxRow > minRow
        const startY = this.#edges.ay[edge]
        const slope = isSlanted
            ? (this.#edges.by[edge] - startY) / (endX - startX)
            : 0
        for (let column = firstColumn; column <= lastColumn; column += 1) {
            let fromRow = firstRow
            let toRow = lastRow
            if (isSlanted && endX > startX) {
                // Only the rows the edge passes within this column.
                const enterX = left + column * width - MARGIN
                const leaveX = enterX + width + 2 * MARGIN
                const enterY =
                    startY +
                    slope * ((enterX > startX ? enterX : startX) - startX)
                const leaveY =
                    startY + slope * ((leaveX < endX ? leaveX : endX) - startX)
                const low = enterY < leaveY ? enterY : leaveY
                const high = enterY < leaveY ? leaveY : enterY
                const from = Math.floor((low - MARGIN - bottom) / height)
                const to = Math.floor((high + MARGIN - bottom) / height)
                if (from > fromRow) fromRow = from
                if (to < toRow) toRow = to
            }
            for (let row = fromRow; row <= toRow; row += 1) {
                const cell = row * columns + column
                if (list) this.#items[counters[cell]] = edge
                counters[cell] += 1
            }
        }
    }

    /**
     * Numbers the points a box owns, compares all edges near it, and notes
     * where they have to be split inside of it.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {void}
     */
    #compare(start, end, left, bottom, right, top) {
        const { ax, ay, bx, by } = this.#edges
        const items = this.#items
        const low = this.#low
        const high = this.#high
        const starts = this.#starts
        const ends = this.#ends
        const points = this.#points
        const base = points.startGroup()
        const isOwn = (x, y) => x >= left && x < right && y >= bottom && y < top
        for (let position = start; position < end; position += 1) {
            const edge = items[position]
            if (isOwn(ax[edge], ay[edge])) {
                starts[edge] = points.number(ax[edge], ay[edge])
            }
            if (isOwn(bx[edge], by[edge])) {
                ends[edge] = points.number(bx[edge], by[edge])
            }
        }
        const corners = points.count
        for (let first = start; first < end - 1; first += 1) {
            const edge = items[first]
            const edgeLeft = ax[edge]
            const edgeRight = bx[edge]
            const edgeLow = low[edge]
            const edgeHigh = high[edge]
            for (let second = first + 1; second < end; second += 1) {
                const other = items[second]
                if (
                    ax[other] > edgeRight ||
                    bx[other] < edgeLeft ||
                    low[other] > edgeHigh ||
                    high[other] < edgeLow
                ) {
                    continue
                }
                // Points of other boxes have a smaller number or none yet.
                if (starts[other] >= base) this.#touch(edge, starts[other])
                if (ends[other] >= base) this.#touch(edge, ends[other])
                if (starts[edge] >= base) this.#touch(other, starts[edge])
                if (ends[edge] >= base) this.#touch(other, ends[edge])
                // Edges whose frames only touch have no crossing inside.
                if (
                    ax[other] < edgeRight &&
                    bx[other] > edgeLeft &&
                    low[other] < edgeHigh &&
                    high[other] > edgeLow &&
                    this.#crosses(edge, other) &&
                    isOwn(this.#crossing[0], this.#crossing[1])
                ) {
                    points.number(this.#crossing[0], this.#crossing[1])
                }
            }
        }
        const found = new Int32Array(points.count - corners)
        for (let index = 0; index < found.length; index += 1) {
            found[index] = corners + index
        }
        this.#match(start, end, found)
    }

    /**
     * Notes crossings on all edges that pass them. Many crossings are divided,
     * and every part only meets the edges near it.
     * @param {number} start First list position of the edges.
     * @param {number} end List position after the last edge.
     * @param {Int32Array} found Crossings.
     * @returns {void}
     */
    #match(start, end, found) {
        const { ax, bx } = this.#edges
        const { x, y } = this.#points
        const items = this.#items
        if (found.length < 2 || found.length * (end - start) <= FEW_TESTS) {
            for (const point of found) {
                for (let position = start; position < end; position += 1) {
                    const edge = items[position]
                    if (
                        x[point] >= ax[edge] &&
                        x[point] <= bx[edge] &&
                        y[point] >= this.#low[edge] &&
                        y[point] <= this.#high[edge]
                    ) {
                        this.#touch(edge, point)
                    }
                }
            }
            return
        }
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (const point of found) {
            if (x[point] < left) left = x[point]
            if (x[point] > right) right = x[point]
            if (y[point] < bottom) bottom = y[point]
            if (y[point] > top) top = y[point]
        }
        const used = this.#used
        this.#reserve(end - start)
        for (let position = start; position < end; position += 1) {
            const edge = this.#items[position]
            if (this.#isNear(edge, left, bottom, right, top)) {
                this.#items[this.#used] = edge
                this.#used += 1
            }
        }
        const near = this.#used
        const values = right - left > top - bottom ? x : y
        const middle = values === x ? (left + right) / 2 : (bottom + top) / 2
        this.#match(
            used,
            near,
            found.filter((point) => values[point] <= middle)
        )
        this.#match(
            used,
            near,
            found.filter((point) => values[point] > middle)
        )
        this.#used = used
    }

    /**
     * Tells whether an edge comes near a box.
     * @param {number} edge Edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {boolean} Whether it may pass a point in the box.
     */
    #isNear(edge, left, bottom, right, top) {
        const startX = this.#edges.ax[edge]
        const startY = this.#edges.ay[edge]
        const endX = this.#edges.bx[edge]
        const minX = left - MARGIN
        const maxX = right + MARGIN
        const minY = bottom - MARGIN
        const maxY = top + MARGIN
        if (
            startX > maxX ||
            endX < minX ||
            this.#low[edge] > maxY ||
            this.#high[edge] < minY
        ) {
            return false
        }
        if (startX === endX) return true
        const slope = (this.#edges.by[edge] - startY) / (endX - startX)
        const enterY = startX < minX ? startY + slope * (minX - startX) : startY
        const leaveY = startY + slope * ((endX > maxX ? maxX : endX) - startX)
        return enterY < leaveY
            ? enterY <= maxY && leaveY >= minY
            : leaveY <= maxY && enterY >= minY
    }

    /**
     * Notes a point on an edge that passes it. The ends of the edge itself are
     * left out.
     * @param {number} edge Edge.
     * @param {number} point Point.
     * @returns {void}
     */
    #touch(edge, point) {
        const { ax, ay, bx, by } = this.#edges
        const x = this.#points.x[point]
        const y = this.#points.y[point]
        const startX = ax[edge]
        const startY = ay[edge]
        const endX = bx[edge]
        const endY = by[edge]
        if (
            x < startX ||
            x > endX ||
            y < this.#low[edge] ||
            y > this.#high[edge] ||
            (x === startX && y === startY) ||
            (x === endX && y === endY) ||
            !GerberAreaArithmetic.passes(startX, startY, endX, endY, x, y)
        ) {
            return
        }
        if (this.#nodeCount === this.#nodeEdge.length) {
            const edges = new Int32Array(this.#nodeCount * 2)
            const points = new Int32Array(this.#nodeCount * 2)
            edges.set(this.#nodeEdge)
            points.set(this.#nodePoint)
            this.#nodeEdge = edges
            this.#nodePoint = points
        }
        this.#nodeEdge[this.#nodeCount] = edge
        this.#nodePoint[this.#nodeCount] = point
        this.#nodeCount += 1
    }

    /**
     * Tests whether two edges cross between their ends and rounds the place.
     * @param {number} edge First edge.
     * @param {number} other Second edge.
     * @returns {boolean} Whether the crossing was stored.
     */
    #crosses(edge, other) {
        const { ax, ay, bx, by } = this.#edges
        const x1 = ax[edge]
        const y1 = ay[edge]
        const x2 = bx[edge]
        const y2 = by[edge]
        const x3 = ax[other]
        const y3 = ay[other]
        const x4 = bx[other]
        const y4 = by[other]
        const start = GerberAreaArithmetic.side(x1, y1, x2, y2, x3, y3)
        const end = GerberAreaArithmetic.side(x1, y1, x2, y2, x4, y4)
        if (!((start > 0 && end < 0) || (start < 0 && end > 0))) return false
        const from = GerberAreaArithmetic.side(x3, y3, x4, y4, x1, y1)
        const to = GerberAreaArithmetic.side(x3, y3, x4, y4, x2, y2)
        if (!((from > 0 && to < 0) || (from < 0 && to > 0))) return false
        GerberAreaArithmetic.crossing(
            x1,
            y1,
            x2,
            y2,
            x3,
            y3,
            x4,
            y4,
            this.#crossing
        )
        return true
    }

    /**
     * Cuts every edge at its noted points.
     * @returns {GerberAreaMesh} Points and split edges.
     */
    #cutEdges() {
        const { count, ay, by } = this.#edges
        const { subject, clip } = this.#windings()
        const first = new Int32Array(count + 1)
        for (let node = 0; node < this.#nodeCount; node += 1) {
            first[this.#nodeEdge[node] + 1] += 1
        }
        for (let edge = 0; edge < count; edge += 1) {
            first[edge + 1] += first[edge]
        }
        const next = first.slice()
        const nodes = new Int32Array(this.#nodeCount)
        for (let node = 0; node < this.#nodeCount; node += 1) {
            nodes[next[this.#nodeEdge[node]]++] = this.#nodePoint[node]
        }
        const mesh = new GerberAreaMesh(this.#points, count + this.#nodeCount)
        for (let edge = 0; edge < count; edge += 1) {
            if (this.#twins && this.#twins[edge] >= 0) continue
            if (first[edge + 1] - first[edge] > 1) {
                this.#sortNodes(
                    nodes.subarray(first[edge], first[edge + 1]),
                    by[edge] < ay[edge]
                )
            }
            let from = this.#starts[edge]
            for (let index = first[edge]; index < first[edge + 1]; index += 1) {
                mesh.add(from, nodes[index], subject[edge], clip[edge])
                from = nodes[index]
            }
            mesh.add(from, this.#ends[edge], subject[edge], clip[edge])
        }
        return mesh
    }

    /**
     * Returns the windings of all edges. An edge that stands for equal ones
     * has the sum of their windings.
     * @returns {{ subject: Int32Array, clip: Int32Array }} Windings by edge.
     */
    #windings() {
        const { subject, clip } = this.#edges
        if (!this.#twins) return { subject, clip }
        const sums = { subject: subject.slice(), clip: clip.slice() }
        this.#twins.forEach((edge, twin) => {
            if (edge < 0) return
            sums.subject[edge] += subject[twin]
            sums.clip[edge] += clip[twin]
        })
        return sums
    }

    /**
     * Sorts the points on one edge from its start to its end. An edge passes
     * the squares of the grid in this order, because it never turns back.
     * @param {Int32Array} nodes Points on the edge.
     * @param {boolean} falling Whether the edge runs down.
     * @returns {void}
     */
    #sortNodes(nodes, falling) {
        const { x, y } = this.#points
        nodes.sort(
            (first, second) =>
                x[first] - x[second] ||
                (falling ? y[second] - y[first] : y[first] - y[second])
        )
    }
}

Object.freeze(GerberAreaNoder.prototype)
Object.freeze(GerberAreaNoder)
