/** Builds invented images for area tests and measures results without the tested code. */
export class AreaSamples {
    /**
     * Creates a repeatable source of random numbers.
     * @param {number} seed Any whole number.
     * @returns {(low: number, high: number) => number} Returns whole numbers from low to high.
     */
    static random(seed) {
        let state = (seed * 2654435761) >>> 0 || 1
        return (low, high) => {
            state ^= state << 13
            state >>>= 0
            state ^= state >>> 17
            state ^= state << 5
            state >>>= 0
            return low + Math.floor((state / 2 ** 32) * (high - low + 1))
        }
    }

    /**
     * Creates one rectangular image.
     * @param {number} left Left side.
     * @param {number} bottom Lower side.
     * @param {number} right Right side.
     * @param {number} top Upper side.
     * @returns {number[][][][]} Image with one closed ring.
     */
    static rectangle(left, bottom, right, top) {
        return [
            [
                [
                    [left, bottom],
                    [right, bottom],
                    [right, top],
                    [left, top],
                    [left, bottom]
                ]
            ]
        ]
    }

    /**
     * Creates one round image.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius.
     * @param {number} [corners] Number of corners.
     * @returns {number[][][][]} Image with one closed ring.
     */
    static circle(x, y, radius, corners = 32) {
        const ring = Array.from({ length: corners }, (_, index) => {
            const angle = (index / corners) * Math.PI * 2
            return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)]
        })
        return [[[...ring, [...ring[0]]]]]
    }

    /**
     * Returns the signed area of one ring.
     * @param {number[][]} ring Closed ring.
     * @returns {number} Area, positive for a counterclockwise ring.
     */
    static ringArea(ring) {
        let doubled = 0
        for (let index = 1; index < ring.length; index += 1) {
            const [startX, startY] = ring[index - 1]
            const [endX, endY] = ring[index]
            doubled += startX * endY - endX * startY
        }
        return doubled / 2
    }

    /**
     * Returns the area of an image. Holes run clockwise and count negative.
     * @param {number[][][][]} image Image.
     * @returns {number} Area.
     */
    static area(image) {
        return image
            .flat()
            .reduce((sum, ring) => sum + AreaSamples.ringArea(ring), 0)
    }

    /**
     * Tells whether an image covers a place. Rings may cross themselves, a
     * place counts as inside when a ring runs around it.
     * @param {number[][][][]} image Image.
     * @param {number} x Place X.
     * @param {number} y Place Y.
     * @returns {boolean} Whether the place is covered.
     */
    static covers(image, x, y) {
        return image.some(
            ([outline, ...holes]) =>
                AreaSamples.#winding(outline, x, y) !== 0 &&
                holes.every((hole) => AreaSamples.#winding(hole, x, y) === 0)
        )
    }

    /**
     * Returns places spread over the box around some images. They lie off all
     * round coordinates, so none of them is on a side of an invented shape.
     * @param {number[][][][][]} images Images.
     * @param {number} count Places per direction.
     * @returns {number[][]} Places.
     */
    static places(images, count) {
        const points = images.flat(3)
        const xs = points.map(([x]) => x)
        const ys = points.map(([, y]) => y)
        const left = Math.min(...xs)
        const bottom = Math.min(...ys)
        const width = Math.max(...xs) - left
        const height = Math.max(...ys) - bottom
        const places = []
        for (let column = 0; column < count; column += 1) {
            for (let row = 0; row < count; row += 1) {
                places.push([
                    left + (width * (column + 0.4142135)) / count,
                    bottom + (height * (row + 0.7320508)) / count
                ])
            }
        }
        return places
    }

    /**
     * Counts how often a ring runs around a place.
     * @param {number[][]} ring Closed ring.
     * @param {number} x Place X.
     * @param {number} y Place Y.
     * @returns {number} Counterclockwise turns minus clockwise turns.
     */
    static #winding(ring, x, y) {
        let winding = 0
        for (let index = 1; index < ring.length; index += 1) {
            const [startX, startY] = ring[index - 1]
            const [endX, endY] = ring[index]
            const side =
                (endX - startX) * (y - startY) - (endY - startY) * (x - startX)
            if (startY <= y && endY > y && side > 0) winding += 1
            if (startY > y && endY <= y && side < 0) winding -= 1
        }
        return winding
    }
}

Object.freeze(AreaSamples.prototype)
Object.freeze(AreaSamples)
