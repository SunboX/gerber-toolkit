const FIRST_CAPACITY = 64

/**
 * Growing list of grid edges. Every edge runs to the right, a vertical one
 * up, and holds by how much the two windings rise when it is crossed from
 * below: the winding of the subject and the winding of the clip.
 */
export class GerberAreaEdges {
    /** @param {number} [capacity] Expected number of edges. */
    constructor(capacity = FIRST_CAPACITY) {
        const size = Math.max(1, capacity)
        this.count = 0
        this.ax = new Float64Array(size)
        this.ay = new Float64Array(size)
        this.bx = new Float64Array(size)
        this.by = new Float64Array(size)
        this.subject = new Int32Array(size)
        this.clip = new Int32Array(size)
    }

    /**
     * Appends one edge in its drawing direction. An edge without length has no
     * effect and is left out.
     * @param {number} ax Start X.
     * @param {number} ay Start Y.
     * @param {number} bx End X.
     * @param {number} by End Y.
     * @param {number} subject Subject winding on the left of the edge.
     * @param {number} clip Clip winding on the left of the edge.
     * @returns {void}
     */
    add(ax, ay, bx, by, subject, clip) {
        if (ax === bx && ay === by) return
        if (this.count === this.ax.length) this.#grow()
        const index = this.count
        this.count += 1
        const forward = ax < bx || (ax === bx && ay < by)
        this.ax[index] = forward ? ax : bx
        this.ay[index] = forward ? ay : by
        this.bx[index] = forward ? bx : ax
        this.by[index] = forward ? by : ay
        this.subject[index] = forward ? subject : -subject
        this.clip[index] = forward ? clip : -clip
    }

    /**
     * Appends the border of an area with a winding of one inside, or a part of
     * it.
     * @param {GerberAreaEdges} border Border with the area on the left.
     * @param {number} shift Steps to move the border to the right.
     * @param {number} subject New subject winding inside the area.
     * @param {number} clip New clip winding inside the area.
     * @param {number} [first] First edge of the part.
     * @param {number} [end] Edge after the last one of the part.
     * @returns {void}
     */
    append(border, shift, subject, clip, first = 0, end = border.count) {
        for (let edge = first; edge < end; edge += 1) {
            const winding = border.subject[edge]
            this.add(
                border.ax[edge] + shift,
                border.ay[edge],
                border.bx[edge] + shift,
                border.by[edge],
                winding * subject,
                winding * clip
            )
        }
    }

    /**
     * Doubles the room for edges.
     * @returns {void}
     */
    #grow() {
        for (const key of ['ax', 'ay', 'bx', 'by', 'subject', 'clip']) {
            const values = this[key]
            const larger = new values.constructor(values.length * 2)
            larger.set(values)
            this[key] = larger
        }
    }
}

Object.freeze(GerberAreaEdges.prototype)
Object.freeze(GerberAreaEdges)
