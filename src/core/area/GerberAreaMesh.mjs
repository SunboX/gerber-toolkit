/**
 * Numbered points and the edges between them. Edges only meet in common
 * points. Every edge runs to the right, a vertical one up, and holds by how
 * much the windings rise when it is crossed from below.
 */
export class GerberAreaMesh {
    /**
     * @param {import('./GerberAreaPoints.mjs').GerberAreaPoints} points Points.
     * @param {number} capacity Largest possible number of edges.
     */
    constructor(points, capacity) {
        this.pointCount = points.count
        this.x = points.x
        this.y = points.y
        this.count = 0
        this.from = new Int32Array(capacity)
        this.to = new Int32Array(capacity)
        this.subject = new Int32Array(capacity)
        this.clip = new Int32Array(capacity)
    }

    /**
     * Appends one edge in its drawing direction.
     * @param {number} from Start point.
     * @param {number} to End point.
     * @param {number} subject Subject winding on the left of the edge.
     * @param {number} clip Clip winding on the left of the edge.
     * @returns {void}
     */
    add(from, to, subject, clip) {
        if (from === to) return
        const index = this.count
        const run = this.x[to] - this.x[from]
        const forward = run > 0 || (run === 0 && this.y[to] > this.y[from])
        this.from[index] = forward ? from : to
        this.to[index] = forward ? to : from
        this.subject[index] = forward ? subject : -subject
        this.clip[index] = forward ? clip : -clip
        this.count += 1
    }
}

Object.freeze(GerberAreaMesh.prototype)
Object.freeze(GerberAreaMesh)
