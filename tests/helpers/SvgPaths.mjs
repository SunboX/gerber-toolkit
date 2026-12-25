/** Follows SVG paths of lines and circular arcs as browsers do. */
export class SvgPaths {
    /**
     * Returns points along a path, one for every degree of its arcs.
     * @param {string} data Path data with the commands M, L, A, and Z.
     * @returns {number[][]} Points in the order of the path.
     */
    static points(data) {
        const tokens = data.match(/[MLAZ]|-?[\d.]+(?:e-?\d+)?/gu) || []
        const points = []
        let start = [0, 0]
        for (let index = 0; index < tokens.length; ) {
            const command = tokens[index]
            const count = { M: 2, L: 2, A: 7, Z: 0 }[command]
            const values = tokens.slice(index + 1, index + 1 + count)
            index += 1 + count
            const from = points.at(-1)
            const to = values.slice(-2).map(Number)
            if (command === 'Z') {
                points.push(start)
            } else if (command === 'A') {
                points.push(...SvgPaths.#arc(from, values.map(Number), to))
            } else {
                points.push(to)
                if (command === 'M') start = to
            }
        }
        return points
    }

    /**
     * Returns the points along every closed part of a path.
     * @param {string} data Path data with the commands M, L, A, and Z.
     * @returns {number[][][]} Points by part.
     */
    static rings(data) {
        return data.split(/(?=M)/u).map((part) => SvgPaths.points(part))
    }

    /**
     * Returns the largest distance of some points from a path.
     * @param {number[][]} points Points that should lie on the path.
     * @param {number[][]} path Points along the path.
     * @returns {number}
     */
    static deviation(points, path) {
        return Math.max(
            ...points.map(([x, y]) =>
                Math.min(
                    ...path.map(([pathX, pathY]) =>
                        Math.hypot(pathX - x, pathY - y)
                    )
                )
            )
        )
    }

    /**
     * Returns points along one arc by the rules of the SVG specification.
     * @param {number[]} from Start of the arc.
     * @param {number[]} values Radii, rotation, large-arc flag, sweep flag, and end.
     * @param {number[]} to End of the arc.
     * @returns {number[][]} Points after the start.
     */
    static #arc(from, [givenRadius, , , isLarge, isSweep], to) {
        // An arc that ends where it starts is left out.
        if (from[0] === to[0] && from[1] === to[1]) return []

        const halfX = (from[0] - to[0]) / 2
        const halfY = (from[1] - to[1]) / 2
        const halfSquared = halfX * halfX + halfY * halfY
        const radius = Math.max(givenRadius, Math.sqrt(halfSquared))
        const reach =
            (isLarge === isSweep ? -1 : 1) *
            Math.sqrt(
                Math.max(0, (radius * radius - halfSquared) / halfSquared)
            )
        const centerX = reach * halfY + (from[0] + to[0]) / 2
        const centerY = -reach * halfX + (from[1] + to[1]) / 2
        const angle = Math.atan2(from[1] - centerY, from[0] - centerX)
        let sweep = Math.atan2(to[1] - centerY, to[0] - centerX) - angle
        if (isSweep && sweep <= 0) sweep += Math.PI * 2
        if (!isSweep && sweep >= 0) sweep -= Math.PI * 2
        const steps = Math.ceil(Math.abs(sweep) / (Math.PI / 180))
        return Array.from({ length: steps }, (_, step) => {
            const turned = angle + (sweep * (step + 1)) / steps
            return [
                centerX + radius * Math.cos(turned),
                centerY + radius * Math.sin(turned)
            ]
        })
    }
}
