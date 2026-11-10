/** Staff-only icons, same stroke style as ../member/icons. */
type P = { size?: number; style?: React.CSSProperties };
const Svg = ({ size = 22, children, style }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden="true">{children}</svg>
);
export const IconBell = (p: P) => <Svg {...p}><path d="M6 10a6 6 0 0112 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 20a2 2 0 004 0" /></Svg>;
export const IconTicketCut = (p: P) => <Svg {...p}><path d="M4 8a2 2 0 002-2h12a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H6a2 2 0 00-2-2v-2a2 2 0 000-4z" /><path d="M10 9l4 6" /><circle cx="10" cy="14" r=".6" /><circle cx="14" cy="10" r=".6" /></Svg>;
export const IconImage = (p: P) => <Svg {...p}><rect x="4" y="5" width="16" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M20 16l-5-5-8 8" /></Svg>;
export const IconDownload = (p: P) => <Svg size={18} {...p}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Svg>;
export const IconSwap = (p: P) => <Svg size={18} {...p}><path d="M7 7h12l-3-3M17 17H5l3 3" /></Svg>;
