/*
 * The Assistant's own drawn icons (moved from Assistant.jsx). Decorative:
 * each control that shows one carries its own name.
 */
const svg = { "aria-hidden": "true", focusable: "false", fill: "none", stroke: "currentColor", viewBox: "0 0 24 24" };

export function MenuGlyph(p) {
  return (<svg {...svg} strokeWidth="1.8" {...p}><path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" /></svg>);
}
export function SparkleGlyph(p) {
  return (<svg {...svg} strokeWidth="1.6" {...p}><path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3zM19 14l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2zM5 16l.5 1.5L7 18l-1.5.5L5 20l-.5-1.5L3 18l1.5-.5L5 16z" /></svg>);
}
export function SearchGlyph(p) {
  return (<svg {...svg} strokeWidth="1.6" {...p}><circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="M21 21l-4.3-4.3" /></svg>);
}
export function CloseGlyph(p) {
  return (<svg {...svg} strokeWidth="2" {...p}><path strokeLinecap="round" d="M6 18L18 6M6 6l12 12" /></svg>);
}
export function FlagGlyph(p) {
  return (<svg {...svg} strokeWidth="1.8" {...p}><path strokeLinecap="round" strokeLinejoin="round" d="M4 21V4M4 4h13l-2 4 2 4H4" /></svg>);
}
export function MicGlyph(p) {
  return (<svg {...svg} strokeWidth="1.8" {...p}><rect x="9" y="3" width="6" height="12" rx="3" /><path strokeLinecap="round" d="M5 11a7 7 0 0014 0M12 18v3" /></svg>);
}
export function ImageGlyph(p) {
  return (<svg {...svg} strokeWidth="1.8" {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path strokeLinecap="round" strokeLinejoin="round" d="M21 15l-5-5L5 21" /></svg>);
}
export function ChevronGlyph(p) {
  return (<svg {...svg} strokeWidth="2" {...p}><path strokeLinecap="round" d="M5 9l7 7 7-7" /></svg>);
}
export function GlobeGlyph(p) {
  return (<svg {...svg} strokeWidth="1.6" {...p}><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" /></svg>);
}
// A folded note, for the memory notes the tutor keeps.
export function NoteGlyph(p) {
  return (<svg {...svg} strokeWidth="1.7" {...p}><path strokeLinecap="round" strokeLinejoin="round" d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5" /></svg>);
}
// The arrow on a suggested starter.
export function StarterGlyph(p) {
  return (<svg {...svg} strokeWidth="2" {...p}><path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M9 7h8v8" /></svg>);
}
// The tutor, in the page bar on a phone.
export function TutorGlyph(p) {
  return (<svg {...svg} strokeWidth="1.7" {...p}><circle cx="12" cy="8" r="3.5" /><path strokeLinecap="round" d="M5 20c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5" /></svg>);
}
