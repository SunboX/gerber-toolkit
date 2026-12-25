import { GerberParser } from '../../src/legacy-parser.mjs'

/** Macro that KiCad writes for pads with round corners. */
const ROUND_RECT = [
    '%AMRoundRect*',
    '0 $1 radius, $2 to $9 corners without the radius*',
    '4,1,4,$2,$3,$4,$5,$6,$7,$8,$9,$2,$3,0*',
    '1,1,$1+$1,$2,$3*',
    '1,1,$1+$1,$4,$5*',
    '1,1,$1+$1,$6,$7*',
    '1,1,$1+$1,$8,$9*',
    '20,1,$1+$1,$2,$3,$4,$5,0*',
    '20,1,$1+$1,$4,$5,$6,$7,0*',
    '20,1,$1+$1,$6,$7,$8,$9,0*',
    '20,1,$1+$1,$8,$9,$2,$3,0*%'
].join('\n')

/** Writes invented fabrication files and reads them. */
export class GerberFiles {
    /**
     * Writes a file with Gerber commands in millimeters and three decimals.
     * @param {string} fileFunction X2 file function, or an empty text.
     * @param {string[]} commands Apertures and drawing commands.
     * @returns {string} File.
     */
    static gerber(fileFunction, commands) {
        return [
            ...(fileFunction ? [`%TF.FileFunction,${fileFunction}*%`] : []),
            '%FSLAX33Y33*%',
            '%MOMM*%',
            'G75*',
            ...commands,
            'M02*'
        ].join('\n')
    }

    /**
     * Writes an Excellon file in millimeters.
     * @param {string} fileFunction X2 file function, or an empty text.
     * @param {string[]} tools Tool definitions.
     * @param {string[]} commands Drill commands.
     * @returns {string} File.
     */
    static excellon(fileFunction, tools, commands) {
        return [
            'M48',
            ...(fileFunction ? [`; #@! TF.FileFunction,${fileFunction}`] : []),
            'FMAT,2',
            'METRIC',
            ...tools,
            '%',
            'G90',
            'G05',
            ...commands,
            'M30'
        ].join('\n')
    }

    /**
     * Writes the coordinates of a Gerber command.
     * @param {number} x X in millimeters.
     * @param {number} y Y in millimeters.
     * @returns {string} Coordinates with three decimals.
     */
    static at(x, y) {
        return `X${Math.round(x * 1000)}Y${Math.round(y * 1000)}`
    }

    /**
     * Writes an aperture with round corners as KiCad does. Its corners are
     * already turned.
     * @param {number} code Aperture code.
     * @param {{ width: number, height: number, radius: number, angle?: number }} shape Shape in millimeters and degrees.
     * @returns {string} Aperture definition. The macro has to be there already.
     */
    static roundRect(code, { width, height, radius, angle = 0 }) {
        const radians = (angle * Math.PI) / 180
        const corners = [
            [-1, 1],
            [-1, -1],
            [1, -1],
            [1, 1]
        ].flatMap(([x, y]) => {
            const localX = x * (width / 2 - radius)
            const localY = y * (height / 2 - radius)
            return [
                localX * Math.cos(radians) - localY * Math.sin(radians),
                localX * Math.sin(radians) + localY * Math.cos(radians)
            ]
        })
        return `%ADD${code}RoundRect,${[radius, ...corners]
            .map((value) => value.toFixed(6))
            .join('X')}*%`
    }

    /**
     * Returns the macro for pads with round corners.
     * @returns {string}
     */
    static get roundRectMacro() {
        return ROUND_RECT
    }

    /**
     * Reads the only layer of a file.
     * @param {string} name File name.
     * @param {string} text File.
     * @returns {object} Layer.
     */
    static layer(name, text) {
        return GerberParser.parseArrayBuffer(
            name,
            new TextEncoder().encode(text)
        ).pcb.fabrication.layers[0]
    }

    /**
     * Reads the files of one board.
     * @param {Record<string, string>} files Files by name.
     * @returns {object} Native document.
     */
    static board(files) {
        const layers = Object.entries(files).map(([name, text]) =>
            GerberFiles.layer(name, text)
        )
        return {
            pcb: {
                bounds: { minX: 0, minY: 0, maxX: 20, maxY: 10 },
                fabrication: { layers }
            }
        }
    }
}
