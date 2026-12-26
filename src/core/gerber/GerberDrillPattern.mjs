/** Most holes that a file may have after its patterns are repeated. */
const MAX_HOLES = 1_000_000

/**
 * Repeats a section of an Excellon file. A section counts from its beginning,
 * so every end after a repeat makes a larger pattern of all holes so far.
 */
export class GerberDrillPattern {
    #holes
    // Without another beginning everything belongs to the first pattern.
    #start = 0
    #end = null
    #offset = { x: 0, y: 0 }

    /** @param {object[]} holes Holes of the file, which grow with every repeat. */
    constructor(holes) {
        this.#holes = holes
    }

    /**
     * Begins a pattern with the next hole.
     * @returns {void}
     */
    begin() {
        this.#start = this.#holes.length
        this.#end = null
    }

    /**
     * Ends the pattern with the last hole. The next repeat starts from here.
     * @returns {void}
     */
    end() {
        if (this.#start === null) return
        this.#end = this.#holes.length
        this.rewind()
    }

    /**
     * Makes the next repeat start from the pattern itself.
     * @returns {void}
     */
    rewind() {
        this.#offset = { x: 0, y: 0 }
    }

    /**
     * Forgets the pattern.
     * @returns {void}
     */
    finish() {
        this.#start = null
        this.#end = null
    }

    /**
     * Repeats the pattern. Each repeat lies one step further than the one
     * before. Outside of a pattern nothing happens.
     * @param {{ x: number, y: number }} step Step in millimeters.
     * @param {{ count: number, isMirroredX: boolean, isMirroredY: boolean, isSwapped: boolean, zero: { x: number, y: number } }} options Number of repeats, how they are turned, and the zero point of the program.
     * @returns {boolean} Whether all holes have found a place.
     */
    repeat(step, options) {
        if (this.#start === null || this.#end === null) return true

        const pattern = this.#holes.slice(this.#start, this.#end)
        for (let index = 0; index < options.count; index += 1) {
            this.#offset.x += step.x
            this.#offset.y += step.y
            if (!this.#isElsewhere(options)) continue
            if (!GerberDrillPattern.hasRoom(this.#holes, pattern.length)) {
                return false
            }
            const place = this.#placement(options)
            for (const hole of pattern) {
                this.#holes.push(GerberDrillPattern.#copy(hole, place))
            }
        }
        return true
    }

    /**
     * Tells whether repeated holes may join the others. It keeps a damaged file
     * from filling the memory.
     * @param {object[]} holes Holes of the file.
     * @param {number} count Number of holes to add.
     * @returns {boolean}
     */
    static hasRoom(holes, count) {
        return holes.length + count <= MAX_HOLES
    }

    /**
     * Tells whether a repeat lies somewhere else than its pattern.
     * @param {{ isMirroredX: boolean, isMirroredY: boolean, isSwapped: boolean }} options How the repeat is turned.
     * @returns {boolean}
     */
    #isElsewhere({ isMirroredX, isMirroredY, isSwapped }) {
        const { x, y } = this.#offset
        return Boolean(x || y || isMirroredX || isMirroredY || isSwapped)
    }

    /**
     * Returns the function that moves a point of the pattern to the present
     * repeat. The zero point of the program is what a pattern turns around, and
     * its axes are exchanged after they are mirrored.
     * @param {{ isMirroredX: boolean, isMirroredY: boolean, isSwapped: boolean, zero: { x: number, y: number } }} options How the repeat is turned.
     * @returns {(x: number, y: number) => [number, number]}
     */
    #placement({ isMirroredX, isMirroredY, isSwapped, zero }) {
        const { x: offsetX, y: offsetY } = this.#offset
        return (x, y) => {
            const localX = isMirroredX ? zero.x - x : x - zero.x
            const localY = isMirroredY ? zero.y - y : y - zero.y
            return [
                zero.x + offsetX + (isSwapped ? localY : localX),
                zero.y + offsetY + (isSwapped ? localX : localY)
            ].map(GerberDrillPattern.#round)
        }
    }

    /**
     * Copies one hole to another place.
     * @param {Record<string, any>} hole Round hole or slot.
     * @param {(x: number, y: number) => [number, number]} place Function that moves a point.
     * @returns {Record<string, any>}
     */
    static #copy(hole, place) {
        if (hole.type !== 'slot') {
            const [x, y] = place(hole.x, hole.y)
            return { ...hole, x, y }
        }
        const [x1, y1] = place(hole.x1, hole.y1)
        const [x2, y2] = place(hole.x2, hole.y2)
        return { ...hole, x1, y1, x2, y2 }
    }

    /**
     * Rounds one numeric value.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #round(value) {
        return Number(value.toFixed(6))
    }
}

Object.freeze(GerberDrillPattern.prototype)
Object.freeze(GerberDrillPattern)
