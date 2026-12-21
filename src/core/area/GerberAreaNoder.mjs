import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'
import { GerberAreaMemory } from './GerberAreaMemory.mjs'
import { GerberAreaMesh } from './GerberAreaMesh.mjs'
import { GerberAreaNodes } from './GerberAreaNodes.mjs'
import { GerberAreaPoints } from './GerberAreaPoints.mjs'

// So few edges are compared with each other directly.
const SMALL_GROUP = 32
// A group of more edges that cannot be divided is searched for equal ones.
const LARGE_GROUP = 64
// Edges per cell that a division aims at, and its most columns and rows.
const CELL_LOAD = 6
const MOST_LINES = 2048
// An edge passes points up to one step beside it, a crossing is rounded by half
// a step. One more step covers the rounding of the overlap test.
const MARGIN = 2
// Listing an edge in one more cell takes as long as this many comparisons.
const LISTING_COST = 8
// So few tests of crossings against edges are made directly.
const FEW_TESTS = 512
// Numbers per edge in a compared group: start, end, lower and upper Y.
const STRIDE = 6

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
    // Lists of edges near a box. Every division appends its lists.
    #items
    #used
    // First list position of every cell, for one division after the other.
    #table = GerberAreaMemory.take(Int32Array, 1)
    #tableUsed = 0
    // Cells of the edges that are being sorted, and where those of an edge end.
    #cellList = GerberAreaMemory.take(Int32Array, 1)
    #cellEnds = GerberAreaMemory.take(Int32Array, 1)
    // The group that is being compared, and the points its box owns.
    #group = GerberAreaMemory.take(Float64Array, SMALL_GROUP * STRIDE)
    #groupStarts = GerberAreaMemory.take(Int32Array, SMALL_GROUP)
    #groupEnds = GerberAreaMemory.take(Int32Array, SMALL_GROUP)
    #groupBegin = 0
    #left = 0
    #bottom = 0
    #right = 0
    #top = 0
    #twins = null
    #points
    #columns = [0]
    #crossing = new Float64Array(2)
    #nodes

    /** @param {import('./GerberAreaEdges.mjs').GerberAreaEdges} edges Edges in any position. */
    constructor(edges) {
        const { ay, by, count } = edges
        this.#edges = edges
        this.#low = GerberAreaMemory.take(Float64Array, count)
        this.#high = GerberAreaMemory.take(Float64Array, count)
        // Every end gets its point number from the box that owns it.
        this.#starts = GerberAreaMemory.take(Int32Array, count)
        this.#ends = GerberAreaMemory.take(Int32Array, count)
        this.#items = GerberAreaMemory.take(Int32Array, count * 3)
        this.#nodes = new GerberAreaNodes(count >> 1)
        for (let edge = 0; edge < count; edge += 1) {
            const rising = ay[edge] <= by[edge]
            this.#low[edge] = rising ? ay[edge] : by[edge]
            this.#high[edge] = rising ? by[edge] : ay[edge]
            this.#items[edge] = edge
        }
        this.#used = count
        this.#points = new GerberAreaPoints(count + (count >> 2))
    }

    /**
     * Splits edges until they only meet in common points.
     * @param {import('./GerberAreaEdges.mjs').GerberAreaEdges} edges Edges in any position.
     * @returns {GerberAreaMesh} Sorted points and split edges.
     */
    static split(edges) {
        const noder = new GerberAreaNoder(edges)
        const mesh = noder.#split()
        noder.#release()
        return mesh
    }

    /**
     * Finds all places to split at and cuts the edges there.
     * @returns {GerberAreaMesh} Sorted points and split edges.
     */
    #split() {
        const { count, ax, bx } = this.#edges
        const low = this.#low
        const high = this.#high
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (let edge = 0; edge < count; edge += 1) {
            if (ax[edge] < left) left = ax[edge]
            if (bx[edge] > right) right = bx[edge]
            if (low[edge] < bottom) bottom = low[edge]
            if (high[edge] > top) top = high[edge]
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
            this.#left = left
            this.#bottom = bottom
            this.#right = right
            this.#top = top
            this.#compare(start, last)
            return
        }
        const { columns, height, rows, table, used, width } = cells
        const isWhole = table === 0
        if (isWhole) this.#columns = []
        for (let column = 0; column < columns; column += 1) {
            // Points are found column by column, which sorts them roughly.
            if (isWhole) this.#columns.push(this.#points.count)
            const cellLeft = left + column * width
            const cellRight = Math.min(right, cellLeft + width)
            for (let row = 0; row < rows; row += 1) {
                const cell = table + column * rows + row
                const first = this.#table[cell]
                const last = this.#table[cell + 1]
                if (first === last) continue
                const cellBottom = bottom + row * height
                this.#divide(
                    first,
                    last,
                    cellLeft,
                    cellBottom,
                    cellRight,
                    Math.min(top, cellBottom + height)
                )
            }
        }
        this.#used = used
        this.#tableUsed = table
    }

    /**
     * Sorts the edges near a box into cells.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @param {number} left Box left side.
     * @param {number} bottom Box lower side.
     * @param {number} right Box right side.
     * @param {number} top Box upper side.
     * @returns {{ columns: number, rows: number, width: number, height: number, table: number, used: number } | null} Cells with the place of their list positions in the table, or null when a division saves nothing.
     */
    #cells(start, end, left, bottom, right, top) {
        const cells = this.#layOut(start, end, left, bottom, right, top)
        const size = cells.columns * cells.rows
        if (size < 2) return null
        const { table } = cells
        this.#openTable(size + 1)
        const total = this.#locate(start, end, cells)
        const first = this.#table
        const { used } = cells
        let place = used
        let comparisons = 0
        for (let cell = table; cell < table + size; cell += 1) {
            const load = first[cell]
            place += load
            first[cell] = place
            comparisons += load * load
        }
        first[table + size] = place
        const count = end - start
        if (comparisons + total * LISTING_COST >= count * count) {
            this.#tableUsed = table
            return null
        }
        this.#reserve(total)
        this.#used = place
        const items = this.#items
        const cellList = this.#cellList
        const cellEnds = this.#cellEnds
        // From the last edge to the first one, so every list keeps their order.
        let entry = total
        for (let index = count - 1; index >= 0; index -= 1) {
            const edge = items[start + index]
            const begin = index ? cellEnds[index - 1] : 0
            while (entry > begin) {
                entry -= 1
                const cell = table + cellList[entry]
                first[cell] -= 1
                items[first[cell]] = edge
            }
        }
        return cells
    }

    /**
     * Clears the part of the table for one more division.
     * @param {number} size Number of entries.
     * @returns {void}
     */
    #openTable(size) {
        const begin = this.#tableUsed
        const end = begin + size
        if (end > this.#table.length) {
            this.#table = GerberAreaMemory.grow(this.#table, end)
        }
        this.#table.fill(0, begin, end)
        this.#tableUsed = end
    }

    /**
     * Makes room for more list entries.
     * @param {number} added Number of further entries.
     * @returns {void}
     */
    #reserve(added) {
        const size = this.#used + added
        if (size <= this.#items.length) return
        this.#items = GerberAreaMemory.grow(this.#items, size)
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
        corners.release()
        pairs.release()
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
     * @returns {{ left: number, bottom: number, columns: number, rows: number, width: number, height: number, table: number, used: number }} Cells of whole grid steps.
     */
    #layOut(start, end, left, bottom, right, top) {
        const { ax, bx } = this.#edges
        const items = this.#items
        const low = this.#low
        const high = this.#high
        const boxWidth = right - left
        const boxHeight = top - bottom
        let spreadX = 0
        let spreadY = 0
        for (let position = start; position < end; position += 1) {
            const edge = items[position]
            const reachX = Math.min(bx[edge], right) - Math.max(ax[edge], left)
            const reachY =
                Math.min(high[edge], top) - Math.max(low[edge], bottom)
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
            height,
            table: this.#tableUsed,
            used: this.#used
        }
    }

    /**
     * Lists the cells that every edge comes near and counts the edges of every
     * cell in the table.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @param {ReturnType<GerberAreaNoder['#layOut']>} cells Cells.
     * @returns {number} Number of listed cells.
     */
    #locate(start, end, cells) {
        const { ax, ay, bx, by } = this.#edges
        const { bottom, columns, height, left, rows, table, width } = cells
        const items = this.#items
        const low = this.#low
        const high = this.#high
        const counters = this.#table
        const count = end - start
        if (this.#cellEnds.length < count) {
            this.#cellEnds = GerberAreaMemory.grow(this.#cellEnds, count)
        }
        const cellEnds = this.#cellEnds
        let list = this.#cellList
        let total = 0
        // The margin is wider than any rounding of these shares.
        const perWidth = 1 / width
        const perHeight = 1 / height
        const lastColumnOfAll = columns - 1
        const lastRowOfAll = rows - 1
        for (let index = 0; index < count; index += 1) {
            const edge = items[start + index]
            const startX = ax[edge]
            const endX = bx[edge]
            const minColumn = (startX - MARGIN - left) * perWidth
            const maxColumn = (endX + MARGIN - left) * perWidth
            const minRow = (low[edge] - MARGIN - bottom) * perHeight
            const maxRow = (high[edge] + MARGIN - bottom) * perHeight
            const firstColumn = minColumn > 0 ? Math.floor(minColumn) : 0
            const lastColumn =
                maxColumn < lastColumnOfAll
                    ? Math.floor(maxColumn)
                    : lastColumnOfAll
            const firstRow = minRow > 0 ? Math.floor(minRow) : 0
            const lastRow =
                maxRow < lastRowOfAll ? Math.floor(maxRow) : lastRowOfAll
            if (firstColumn === lastColumn && firstRow === lastRow) {
                const cell = firstColumn * rows + firstRow
                if (total === list.length) list = this.#growCellList(total + 1)
                list[total] = cell
                total += 1
                counters[table + cell] += 1
                cellEnds[index] = total
                continue
            }
            const isSlanted =
                firstColumn < lastColumn && firstRow < lastRow && endX > startX
            const startY = ay[edge]
            const slope = isSlanted ? (by[edge] - startY) / (endX - startX) : 0
            for (let column = firstColumn; column <= lastColumn; column += 1) {
                let fromRow = firstRow
                let toRow = lastRow
                if (isSlanted) {
                    // Only the rows the edge passes within this column.
                    const enterX = left + column * width - MARGIN
                    const leaveX = enterX + width + 2 * MARGIN
                    const enterY =
                        startY +
                        slope * ((enterX > startX ? enterX : startX) - startX)
                    const leaveY =
                        startY +
                        slope * ((leaveX < endX ? leaveX : endX) - startX)
                    const lowY = enterY < leaveY ? enterY : leaveY
                    const highY = enterY < leaveY ? leaveY : enterY
                    const from = Math.floor(
                        (lowY - MARGIN - bottom) * perHeight
                    )
                    const to = Math.floor((highY + MARGIN - bottom) * perHeight)
                    if (from > fromRow) fromRow = from
                    if (to < toRow) toRow = to
                }
                if (total + toRow - fromRow >= list.length) {
                    list = this.#growCellList(total + toRow - fromRow + 1)
                }
                for (let row = fromRow; row <= toRow; row += 1) {
                    const cell = column * rows + row
                    list[total] = cell
                    total += 1
                    counters[table + cell] += 1
                }
            }
            cellEnds[index] = total
        }
        return total
    }

    /**
     * Makes room for more listed cells.
     * @param {number} size Smallest number of entries.
     * @returns {Int32Array} List of cells.
     */
    #growCellList(size) {
        this.#cellList = GerberAreaMemory.grow(this.#cellList, size)
        return this.#cellList
    }

    /**
     * Numbers the points the box owns, compares all edges near it, and notes
     * where they have to be split inside of it.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @returns {void}
     */
    #compare(start, end) {
        const size = end - start
        const points = this.#points
        points.startGroup()
        // Edges that only meet in common ends need no comparison.
        const settled = this.#load(start, end) * STRIDE
        const corners = points.count
        const group = this.#group
        const last = size * STRIDE
        for (let first = 0; first < last - STRIDE; first += STRIDE) {
            const left = group[first]
            const right = group[first + 2]
            const low = group[first + 4]
            const high = group[first + 5]
            let second = first < settled ? settled : first + STRIDE
            for (; second < last; second += STRIDE) {
                if (
                    group[second] > right ||
                    group[second + 2] < left ||
                    group[second + 4] > high ||
                    group[second + 5] < low
                ) {
                    continue
                }
                this.#meet(first, second)
            }
        }
        if (points.count > corners) this.#match(start, end, corners)
    }

    /**
     * Gathers the edges of a group and numbers those of their ends that the
     * box owns.
     * @param {number} start First list position.
     * @param {number} end List position after the last edge.
     * @returns {number} Number of settled edges. They come first.
     */
    #load(start, end) {
        const { ax, ay, bx, by, settled } = this.#edges
        const items = this.#items
        const low = this.#low
        const high = this.#high
        const starts = this.#starts
        const ends = this.#ends
        const points = this.#points
        const left = this.#left
        const bottom = this.#bottom
        const right = this.#right
        const top = this.#top
        const size = end - start
        this.#groupBegin = start
        if (this.#groupStarts.length < size) {
            this.#groupStarts = GerberAreaMemory.grow(this.#groupStarts, size)
            this.#groupEnds = GerberAreaMemory.grow(this.#groupEnds, size)
        }
        if (this.#group.length < size * STRIDE) {
            this.#group = GerberAreaMemory.grow(this.#group, size * STRIDE)
        }
        const group = this.#group
        const groupStarts = this.#groupStarts
        const groupEnds = this.#groupEnds
        let known = 0
        for (let index = 0; index < size; index += 1) {
            const edge = items[start + index]
            if (edge < settled) known = index + 1
            const place = index * STRIDE
            const startX = ax[edge]
            const startY = ay[edge]
            const endX = bx[edge]
            const endY = by[edge]
            group[place] = startX
            group[place + 1] = startY
            group[place + 2] = endX
            group[place + 3] = endY
            group[place + 4] = low[edge]
            group[place + 5] = high[edge]
            let first = -1
            let last = -1
            if (
                startX >= left &&
                startX < right &&
                startY >= bottom &&
                startY < top
            ) {
                first = points.number(startX, startY)
                starts[edge] = first
            }
            if (endX >= left && endX < right && endY >= bottom && endY < top) {
                last = points.number(endX, endY)
                ends[edge] = last
            }
            groupStarts[index] = first
            groupEnds[index] = last
        }
        return known
    }

    /**
     * Compares two edges of the group whose frames overlap. Notes where an end
     * of one lies on the other and numbers their crossing, both only for points
     * the box owns.
     * @param {number} first Place of one edge in the group.
     * @param {number} second Place of the other edge.
     * @returns {void}
     */
    #meet(first, second) {
        const group = this.#group
        const ax = group[first]
        const ay = group[first + 1]
        const bx = group[first + 2]
        const by = group[first + 3]
        const cx = group[second]
        const cy = group[second + 1]
        const dx = group[second + 2]
        const dy = group[second + 3]
        const runX = bx - ax
        const runY = by - ay
        const otherX = dx - cx
        const otherY = dy - cy
        // Two edges from one corner only meet again when they leave it in
        // nearly the same direction.
        const along = runX * otherX + runY * otherY
        if (along >= 0) {
            if ((bx === cx && by === cy) || (ax === dx && ay === dy)) return
        }
        if (along <= 0) {
            if ((ax === cx && ay === cy) || (bx === dx && by === dy)) return
        }
        // An edge that lies on one side of the other one by more than a step
        // passes none of its points.
        const reach = runX + Math.abs(runY)
        const sideC = GerberAreaArithmetic.side(ax, ay, bx, by, cx, cy)
        const sideD = GerberAreaArithmetic.side(ax, ay, bx, by, dx, dy)
        if (sideC > reach ? sideD > reach : sideC < -reach && sideD < -reach) {
            return
        }
        const otherReach = otherX + Math.abs(otherY)
        const sideA = GerberAreaArithmetic.side(cx, cy, dx, dy, ax, ay)
        const sideB = GerberAreaArithmetic.side(cx, cy, dx, dy, bx, by)
        if (
            sideA > otherReach
                ? sideB > otherReach
                : sideA < -otherReach && sideB < -otherReach
        ) {
            return
        }
        const one = first / STRIDE
        const two = second / STRIDE
        this.#touch(one, this.#groupStarts[two], cx, cy, sideC)
        this.#touch(one, this.#groupEnds[two], dx, dy, sideD)
        this.#touch(two, this.#groupStarts[one], ax, ay, sideA)
        this.#touch(two, this.#groupEnds[one], bx, by, sideB)
        if (
            (sideC > 0 ? sideD < 0 : sideC < 0 && sideD > 0) &&
            (sideA > 0 ? sideB < 0 : sideA < 0 && sideB > 0)
        ) {
            const crossing = this.#crossing
            GerberAreaArithmetic.crossing(
                ax,
                ay,
                bx,
                by,
                cx,
                cy,
                dx,
                dy,
                crossing
            )
            if (
                crossing[0] >= this.#left &&
                crossing[0] < this.#right &&
                crossing[1] >= this.#bottom &&
                crossing[1] < this.#top
            ) {
                this.#points.number(crossing[0], crossing[1])
            }
        }
    }

    /**
     * Notes a point on an edge of the group that passes it. The ends of the
     * edge itself are left out.
     * @param {number} index Edge in the group.
     * @param {number} point Point, or -1 when another box owns it.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} side Side of the edge on which the point lies.
     * @returns {void}
     */
    #touch(index, point, x, y, side) {
        if (point < 0) return
        const group = this.#group
        const place = index * STRIDE
        const startX = group[place]
        const startY = group[place + 1]
        const endX = group[place + 2]
        const endY = group[place + 3]
        if (
            x < startX ||
            x > endX ||
            y < group[place + 4] ||
            y > group[place + 5] ||
            (x === startX && y === startY) ||
            (x === endX && y === endY) ||
            !GerberAreaArithmetic.isPassed(endX - startX, endY - startY, side)
        ) {
            return
        }
        this.#nodes.add(this.#items[this.#groupBegin + index], point)
    }

    /**
     * Notes the crossings of a group on all edges that pass them.
     * @param {number} start First list position of the edges.
     * @param {number} end List position after the last edge.
     * @param {number} first First crossing. All later points are crossings too.
     * @returns {void}
     */
    #match(start, end, first) {
        const { count } = this.#points
        const used = this.#used
        this.#reserve(count - first)
        for (let point = first; point < count; point += 1) {
            this.#items[used + point - first] = point
        }
        this.#used = used + count - first
        this.#matchList(start, end, used, this.#used)
        this.#used = used
    }

    /**
     * Notes crossings on all edges that pass them. Many crossings are divided,
     * and every part only meets the edges near it.
     * @param {number} start First list position of the edges.
     * @param {number} end List position after the last edge.
     * @param {number} begin First list position of the crossings.
     * @param {number} stop List position after the last crossing.
     * @returns {void}
     */
    #matchList(start, end, begin, stop) {
        const { x, y } = this.#points
        if (stop - begin < 2 || (stop - begin) * (end - start) <= FEW_TESTS) {
            for (let index = begin; index < stop; index += 1) {
                const point = this.#items[index]
                this.#matchOne(start, end, point, x[point], y[point])
            }
            return
        }
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (let index = begin; index < stop; index += 1) {
            const point = this.#items[index]
            if (x[point] < left) left = x[point]
            if (x[point] > right) right = x[point]
            if (y[point] < bottom) bottom = y[point]
            if (y[point] > top) top = y[point]
        }
        const used = this.#used
        this.#reserve(end - start)
        const items = this.#items
        let near = used
        for (let position = start; position < end; position += 1) {
            const edge = items[position]
            if (this.#isNear(edge, left, bottom, right, top)) {
                items[near] = edge
                near += 1
            }
        }
        this.#used = near
        const isWide = right - left > top - bottom
        const values = isWide ? x : y
        const middle = isWide ? (left + right) / 2 : (bottom + top) / 2
        let split = begin
        for (let index = begin; index < stop; index += 1) {
            const point = items[index]
            if (values[point] > middle) continue
            items[index] = items[split]
            items[split] = point
            split += 1
        }
        this.#matchList(used, near, begin, split)
        this.#matchList(used, near, split, stop)
        this.#used = used
    }

    /**
     * Notes one crossing on all edges that pass it.
     * @param {number} start First list position of the edges.
     * @param {number} end List position after the last edge.
     * @param {number} point Crossing.
     * @param {number} x Crossing X.
     * @param {number} y Crossing Y.
     * @returns {void}
     */
    #matchOne(start, end, point, x, y) {
        const { ax, ay, bx, by } = this.#edges
        const items = this.#items
        const low = this.#low
        const high = this.#high
        for (let position = start; position < end; position += 1) {
            const edge = items[position]
            if (
                x < ax[edge] ||
                x > bx[edge] ||
                y < low[edge] ||
                y > high[edge]
            ) {
                continue
            }
            if (
                GerberAreaArithmetic.passes(
                    ax[edge],
                    ay[edge],
                    bx[edge],
                    by[edge],
                    x,
                    y
                )
            ) {
                this.#nodes.add(edge, point)
            }
        }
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
     * Cuts every edge at its noted points.
     * @returns {GerberAreaMesh} Sorted points and split edges.
     */
    #cutEdges() {
        const { count, ay, by } = this.#edges
        const pointCount = this.#points.count
        const { rank, x, y } = this.#points.sort(this.#columns)
        const { subject, clip } = this.#windings()
        const found = this.#nodes
        found.gather(count, rank)
        const { first, nodes } = found
        const starts = this.#starts
        const ends = this.#ends
        const twins = this.#twins
        const mesh = new GerberAreaMesh(
            x,
            y,
            pointCount,
            count + found.count,
            found.count === 0
        )
        for (let edge = 0; edge < count; edge += 1) {
            if (twins && twins[edge] >= 0) continue
            const begin = first[edge]
            const end = first[edge + 1]
            if (end - begin > 1) found.sort(edge, by[edge] < ay[edge], x)
            let from = rank[starts[edge]]
            for (let index = begin; index < end; index += 1) {
                mesh.add(from, nodes[index], subject[edge], clip[edge])
                from = nodes[index]
            }
            mesh.add(from, rank[ends[edge]], subject[edge], clip[edge])
        }
        GerberAreaMemory.give(rank)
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
     * Gives all lists back.
     * @returns {void}
     */
    #release() {
        this.#points.release()
        this.#nodes.release()
        GerberAreaMemory.give(
            this.#low,
            this.#high,
            this.#starts,
            this.#ends,
            this.#items,
            this.#table,
            this.#cellList,
            this.#cellEnds,
            this.#group,
            this.#groupStarts,
            this.#groupEnds
        )
    }
}

Object.freeze(GerberAreaNoder.prototype)
Object.freeze(GerberAreaNoder)
