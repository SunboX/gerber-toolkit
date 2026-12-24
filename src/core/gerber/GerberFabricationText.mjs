const SAMPLE_LENGTH = 2048
// Gerber and Excellon files consist of commands from their first character on.
const FIRST_COMMAND = /^\uFEFF?\s*(?:[%*;]|[DGMTXY]\d|INCH|METRIC)/iu
// Whole commands only: a part of one also occurs in other texts, such as "G04"
// in the name of a logic gate or "T1C2" in a list of parts.
// Coordinate format, unit, and aperture of a Gerber file.
const GERBER_SETUP = [
    /%FS[A-Z0-9]*X\d+Y\d+\*/iu,
    /%MO(?:IN|MM)\*/iu,
    /%ADD\d+[A-Z_$.]/iu
]
const COMMANDS = [
    ...GERBER_SETUP,
    // Gerber comment that ends its line or is followed by the next command.
    /^\s*G04[^*\r\n]*\*\s*(?:$|[%DGMXY])/imu,
    // Excellon header and tool definition, each on a line of its own.
    /^M48\s*(?:;.*)?$/imu,
    /^T\d+(?:[A-Z][\d.+-]+)*C[\d.]+(?:[A-Z][\d.+-]+)*\s*(?:;.*)?$/imu
]

/** Recognizes Gerber and Excellon files by the commands they start with. */
export class GerberFabricationText {
    /**
     * Returns how much of a file is needed to recognize it.
     * @returns {number} Length of the start in characters or bytes.
     */
    static get sampleLength() {
        return SAMPLE_LENGTH
    }

    /**
     * Returns whether a text is the start of a Gerber or Excellon file.
     * @param {string} text File text or its start.
     * @returns {boolean} Whether the text holds fabrication commands.
     */
    static matches(text) {
        const sample = String(text).slice(0, SAMPLE_LENGTH)
        return (
            FIRST_COMMAND.test(sample) &&
            COMMANDS.some((command) => command.test(sample))
        )
    }

    /**
     * Returns whether a file sets up coordinates or apertures as only Gerber
     * files do. Drill files come in both formats, often with the same names.
     * @param {string} text Whole text of the file.
     * @returns {boolean} Whether the file consists of Gerber commands.
     */
    static isGerber(text) {
        return GERBER_SETUP.some((command) => command.test(String(text)))
    }
}
