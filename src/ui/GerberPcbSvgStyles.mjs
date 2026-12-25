/**
 * Provides self-contained Gerber PCB SVG paint rules.
 */
export class GerberPcbSvgStyles {
    /**
     * Renders the SVG-local stylesheet.
     * @returns {string}
     */
    static render() {
        return [
            '.gerber-board-background{fill:none;}',
            '.gerber-board-fill{fill:var(--pcb-board-fill,#d8e8e4);stroke:var(--pcb-board-stroke,#0f746c);stroke-width:.54;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke;}',
            '.gerber-layer{isolation:isolate;}',
            '.gerber-primitive{fill:var(--pcb-footprint-fill,rgba(66,93,112,0.1));stroke:var(--pcb-footprint-track-color,rgba(66,93,112,0.72));}',
            '.gerber-role-board-outline .gerber-primitive{fill:none;stroke:var(--pcb-board-stroke,#0f746c);stroke-width:.54;stroke-linecap:round;stroke-linejoin:round;}',
            '.pcb-copper--surface .gerber-line,.pcb-copper--surface .gerber-arc{fill:none;stroke:var(--pcb-surface-track-color,rgba(199,82,45,0.92));}',
            '.pcb-copper--surface .gerber-region{fill:var(--pcb-copper-solid-fill,rgba(196,118,70,0.68));stroke:none;}',
            '.pcb-copper--surface .gerber-flash{fill:var(--pcb-copper-solid-fill,rgba(196,118,70,0.68));stroke:var(--pcb-surface-track-color,rgba(199,82,45,0.92));}',
            '.pcb-copper--surface .pcb-copper--mask-covered.gerber-line,.pcb-copper--surface .pcb-copper--mask-covered.gerber-arc{stroke:var(--pcb-mask-covered-track-color,rgba(42,95,39,.78));}',
            '.pcb-copper--surface .pcb-copper--mask-covered.gerber-region{fill:var(--pcb-mask-covered-fill,var(--pcb-copper-solid-fill,rgba(196,118,70,0.68)));stroke:none;}',
            '.pcb-copper--surface .pcb-copper--mask-covered.gerber-flash{fill:var(--pcb-mask-covered-pad-fill,rgba(42,95,39,.62));stroke:var(--pcb-mask-covered-track-color,rgba(42,95,39,.78));}',
            '.pcb-copper--surface .pcb-copper--mask-open.gerber-line,.pcb-copper--surface .pcb-copper--mask-open.gerber-arc{stroke:var(--pcb-exposed-copper-fill,rgba(217,166,29,.95));}',
            '.pcb-copper--surface .pcb-copper--mask-open.gerber-region,.pcb-copper--surface .pcb-copper--mask-open.gerber-flash{fill:var(--pcb-exposed-copper-fill,rgba(217,166,29,.95));stroke:var(--pcb-exposed-copper-stroke,rgba(154,122,27,.96));}',
            '.pcb-copper--subsurface .gerber-line,.pcb-copper--subsurface .gerber-arc{fill:none;stroke:var(--pcb-subsurface-track-color,rgba(15,116,108,0.56));}',
            '.pcb-copper--subsurface .gerber-region{fill:var(--pcb-subsurface-fill,rgba(15,116,108,0.07));stroke:none;}',
            '.pcb-copper--subsurface .gerber-flash{fill:var(--pcb-subsurface-track-color,rgba(15,116,108,0.56));stroke:var(--pcb-subsurface-track-color,rgba(15,116,108,0.56));}',
            '.pcb-copper .pcb-via{fill:var(--pcb-via-ring-fill,rgba(232,236,233,0.92));stroke:var(--pcb-surface-track-color,rgba(199,82,45,0.92));}',
            '.gerber-role-top-silkscreen .gerber-primitive,.gerber-role-bottom-silkscreen .gerber-primitive{fill:var(--pcb-footprint-fill,rgba(66,93,112,0.1));stroke:var(--pcb-footprint-track-color,rgba(66,93,112,0.72));}',
            '.gerber-role-fabrication-layer .gerber-primitive,.gerber-role-drill-map .gerber-primitive{fill:var(--pcb-footprint-fill,rgba(66,93,112,0.1));stroke:var(--pcb-footprint-track-color,rgba(66,93,112,0.72));}',
            // Areas of a drill file that are neither round holes nor slots.
            '.pcb-pad-drill.gerber-primitive{fill:var(--pcb-via-hole-fill,#0f746c);stroke:var(--pcb-via-hole-fill,#0f746c);}',
            // Shapes are translucent through their colors. With `opacity`, a
            // browser paints every single one on a surface of its own, which
            // takes many times as long.
            '.pcb-copper--surface .gerber-line,.pcb-copper--surface .gerber-arc{stroke-opacity:.94;}',
            '.pcb-copper--surface .gerber-flash{fill-opacity:.96;stroke-opacity:.96;}',
            '.pcb-copper--surface .pcb-copper--mask-covered.gerber-line,.pcb-copper--surface .pcb-copper--mask-covered.gerber-arc{stroke-opacity:.88;}',
            '.pcb-copper--surface .pcb-copper--mask-covered.gerber-flash{fill-opacity:.9;stroke-opacity:.9;}',
            '.pcb-copper--surface .pcb-copper--mask-open.gerber-primitive{fill-opacity:.96;stroke-opacity:.96;}',
            '.pcb-copper--subsurface .gerber-line,.pcb-copper--subsurface .gerber-arc{stroke-opacity:.78;}',
            '.pcb-copper--subsurface .gerber-flash{fill-opacity:.72;stroke-opacity:.72;}',
            '.pcb-copper .pcb-via{fill-opacity:1;stroke-opacity:1;}',
            '.gerber-role-top-silkscreen .gerber-primitive,.gerber-role-bottom-silkscreen .gerber-primitive{fill-opacity:.82;stroke-opacity:.82;}',
            '.gerber-role-fabrication-layer .gerber-primitive,.gerber-role-drill-map .gerber-primitive{fill-opacity:.72;stroke-opacity:.72;}',
            '.gerber-layer .gerber-line,.gerber-layer .gerber-arc{fill:none;stroke-linecap:round;stroke-linejoin:round;}',
            '.gerber-layer .gerber-flash,.gerber-layer .gerber-region{stroke-width:0;}',
            '.gerber-polarity-clear{fill:var(--canvas,#f8f5ef);stroke:var(--canvas,#f8f5ef);fill-opacity:1;stroke-opacity:1;}',
            // Whatever clears is black in its mask, also under solder mask. Other
            // colors would leave a part of the copper.
            '.gerber-clear-mask .gerber-primitive{fill:#000!important;stroke:#000!important;fill-opacity:1!important;stroke-opacity:1!important;}',
            '.gerber-clear-mask .gerber-line,.gerber-clear-mask .gerber-arc{fill:none!important;}',
            '.gerber-drill{fill:var(--pcb-via-hole-fill,#0f746c);stroke:rgba(255,255,255,.72);}',
            // Slots are lines as wide as their tool, only round holes have an edge.
            'circle.gerber-drill{stroke-width:.08;vector-effect:non-scaling-stroke;}',
            '.gerber-slot{fill:none;stroke:var(--pcb-via-hole-fill,#0f746c);stroke-linecap:round;stroke-linejoin:round;}'
        ].join('')
    }
}
