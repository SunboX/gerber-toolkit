import { ProjectProgress } from 'circuitjson-toolkit/project'

/** Milliseconds that a file takes to be read, for itself and for each byte. */
const FILE_DURATION = 0.5
const BYTE_DURATION = 60e-6

/** How much longer the files take to become one board than to be read. */
const BOARD_FACTOR = 2.5

/**
 * Estimates how the loading time of a project is spread over its files and the
 * board that they form. Only the proportions matter. They were measured with
 * sets of up to 10 MB.
 */
export class GerberLoadEstimate {
    /**
     * Prepares the progress of a project.
     * @param {{ name: string, bytes?: Uint8Array, packed?: { member: { uncompressedSize: number } } }[]} entries Fabrication files in the order in which they are read.
     * @param {{ documentProgress?: boolean, onProgress?: Function }} options Loader options.
     * @returns {ProjectProgress}
     */
    static progress(entries, { documentProgress, onProgress }) {
        const files = entries.map(({ name, bytes, packed }) => ({
            name,
            duration:
                FILE_DURATION +
                (packed?.member.uncompressedSize ?? bytes.byteLength) *
                    BYTE_DURATION
        }))
        const readDuration = files.reduce(
            (sum, { duration }) => sum + duration,
            0
        )

        return new ProjectProgress(
            files,
            documentProgress ? onProgress : undefined,
            readDuration * BOARD_FACTOR
        )
    }
}

Object.freeze(GerberLoadEstimate.prototype)
Object.freeze(GerberLoadEstimate)
