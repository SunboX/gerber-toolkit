/**
 * Reads the commands of a Gerber file.
 */
export class GerberCommandReader {
    /**
     * Splits the text of a file into its commands.
     * @param {string} text Source text.
     * @returns {string[]} Commands without their end marks. Those that set up something start with a percent sign.
     */
    static read(text) {
        const commands = []
        const source = String(text || '').replace(/\r/gu, '')
        let index = 0

        while (index < source.length) {
            while (/\s/u.test(source[index] || '')) {
                index += 1
            }

            if (source[index] === '%') {
                const end = source.indexOf('%', index + 1)
                if (end === -1) {
                    break
                }
                const block = source.slice(index + 1, end)
                if (block.trim().startsWith('AM')) {
                    commands.push('%' + block.trim())
                    index = end + 1
                    continue
                }
                for (const part of block.split('*')) {
                    const trimmed = part.trim()
                    if (trimmed) {
                        commands.push('%' + trimmed)
                    }
                }
                index = end + 1
                continue
            }

            const end = source.indexOf('*', index)
            if (end === -1) {
                break
            }
            const command = source.slice(index, end).trim()
            if (command) {
                commands.push(command)
            }
            index = end + 1
        }

        return commands
    }
}
