// @ts-check
// Inline SVG icons: one stroke weight, drawn on a 24 grid, coloured by currentColor.
const svg = (body, extra) => `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra || ''}>${body}</svg>`;

export const ICON = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  chevron: svg('<path d="m9 6 6 6-6 6"/>'),
  back: svg('<path d="m15 6-6 6 6 6"/>'),
  flame: svg('<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .2 1.6 1 2.4 2 2.6C10.500 8.500 11 5.500 12 3Z" fill="currentColor" stroke="none"/>'),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  cards: svg('<rect x="3" y="6" width="13" height="15" rx="2.500"/><path d="M8 6V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3"/>'),
  book: svg('<path d="M4 5.500A2.500 2.500 0 0 1 6.500 3H20v15H6.500A2.500 2.500 0 0 0 4 20.500Z"/><path d="M4 20.500A2.500 2.500 0 0 0 6.500 23H20"/>'.replace(/23H20/, '21H20')),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2.500"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  timeline: svg('<path d="M4 6h9M4 12h16M4 18h6"/><circle cx="16" cy="6" r="1.500" fill="currentColor"/><circle cx="13" cy="18" r="1.500" fill="currentColor"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.500" cy="6" r="1" fill="currentColor"/><circle cx="4.500" cy="12" r="1" fill="currentColor"/><circle cx="4.500" cy="18" r="1" fill="currentColor"/>'),
  chart: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.700 1.700 0 0 0 .340 1.870l.060.060a2 2 0 1 1-2.830 2.830l-.060-.060a1.700 1.700 0 0 0-1.870-.340 1.700 1.700 0 0 0-1.040 1.560V21a2 2 0 1 1-4 0v-.090a1.700 1.700 0 0 0-1.110-1.560 1.700 1.700 0 0 0-1.870.340l-.060.060a2 2 0 1 1-2.830-2.830l.060-.060a1.700 1.700 0 0 0 .340-1.870 1.700 1.700 0 0 0-1.560-1.040H3a2 2 0 1 1 0-4h.090A1.700 1.700 0 0 0 4.650 8.900a1.700 1.700 0 0 0-.340-1.870l-.060-.060a2 2 0 1 1 2.830-2.830l.060.060a1.700 1.700 0 0 0 1.870.340H9a1.700 1.700 0 0 0 1.040-1.560V3a2 2 0 1 1 4 0v.090a1.700 1.700 0 0 0 1.040 1.560 1.700 1.700 0 0 0 1.870-.340l.060-.060a2 2 0 1 1 2.830 2.830l-.060.060a1.700 1.700 0 0 0-.340 1.870V9a1.700 1.700 0 0 0 1.560 1.040H21a2 2 0 1 1 0 4h-.090a1.700 1.700 0 0 0-1.510.960Z"/>'),
  cloud: svg('<path d="M7 18a4.500 4.500 0 0 1-.500-8.970A6 6 0 0 1 18 9.500a4.250 4.250 0 0 1-.500 8.500Z"/>'),
  data: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.660 3.580 3 8 3s8-1.340 8-3V6M4 12v6c0 1.660 3.580 3 8 3s8-1.340 8-3v-6"/>'),
  pen: svg('<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16Z"/><path d="m13.500 6.500 4 4"/>'),
  scale: svg('<path d="M12 4v16M6 20h12M5 8h14M5 8l-3 6a3.500 3.500 0 0 0 6 0Zm14 0-3 6a3.500 3.500 0 0 0 6 0Z"/>'),
  deck: svg('<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6M9 12h4"/>'),
  snow: svg('<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9"/>'),
  sound: svg('<path d="M4 10v4h3l5 4V6L7 10Z"/><path d="M16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"/>'),
  target: svg('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".800" fill="currentColor"/>'),
  check2: svg('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12.500 2.700 2.700L16 9.500"/>'),
  topics: svg('<circle cx="6.500" cy="6.500" r="2.500"/><circle cx="17.500" cy="6.500" r="2.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="17.500" cy="17.500" r="2.500"/>'),
};
