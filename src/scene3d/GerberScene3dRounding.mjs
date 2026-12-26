const DECIMALS = 6
const SCALE = 10 ** DECIMALS
/** Largest scaled number whose error stays far below the limit for ties. */
const LARGEST = 2 ** 40
/** Distance to a tie below which the scaled number cannot tell the side. */
const NEAR_TIE = 0.001

/** Rounds the numbers of a scene. */
export class GerberScene3dRounding {
    /**
     * Rounds a number to six decimals. The result is always the number that
     * `toFixed` writes. The way through a text takes much longer though, and a
     * large board has millions of coordinates.
     * @param {number} value Number.
     * @returns {number}
     */
    static round(value) {
        const scaled = value * SCALE
        const whole = Math.round(scaled)
        const isSure =
            Math.abs(scaled) < LARGEST &&
            0.5 - Math.abs(scaled - whole) > NEAR_TIE
        return isSure ? whole / SCALE : Number(value.toFixed(DECIMALS))
    }
}
