/** Line icons from the prototype (24px grid, currentColor). */
import type { ReactNode } from 'react';

function Svg({ size = 22, fill = 'none', sw = 1.8, children, style }: { size?: number; fill?: string; sw?: number; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      {children}
    </svg>
  );
}

type P = { size?: number; filled?: boolean; style?: React.CSSProperties };

export const IconMenu = (p: P) => <Svg {...p}><path d="M4 7h16M4 12h16M4 17h10" /></Svg>;
export const IconBack = (p: P) => <Svg {...p}><path d="M15 6l-6 6 6 6" /></Svg>;
export const IconChevron = (p: P) => <Svg size={20} {...p}><path d="M9 6l6 6-6 6" /></Svg>;
export const IconArrow = (p: P) => <Svg size={18} sw={2} {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
export const IconSearch = (p: P) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-3.8-3.8" /></Svg>;
export const IconMic = (p: P) => <Svg size={18} {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Svg>;
export const IconHeart = ({ filled, ...p }: P) => (
  <Svg fill={filled ? 'currentColor' : 'none'} {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" /></Svg>
);
export const IconPerson = (p: P) => <Svg {...p}><circle cx="12" cy="8" r="3.6" /><path d="M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4" /></Svg>;
export const IconGroup = (p: P) => (
  <Svg {...p}><circle cx="8" cy="9" r="2.8" /><circle cx="16" cy="9" r="2.8" /><path d="M3 19c.8-2.8 2.8-4.2 5-4.2s4.2 1.4 5 4.2M11 19c.8-2.8 2.8-4.2 5-4.2s4.2 1.4 5 4.2" /></Svg>
);
export const IconClock = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></Svg>;
export const IconPin = (p: P) => <Svg size={20} {...p}><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></Svg>;
export const IconCalendarCheck = (p: P) => (
  <Svg size={26} sw={1.9} {...p}><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4" /></Svg>
);
export const IconCalendar = (p: P) => <Svg size={30} {...p}><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16" /></Svg>;
export const IconClass = (p: P) => <Svg size={20} {...p}><path d="M5 4h10l4 4v12H5z" /><path d="M9 12h6M9 16h4" /></Svg>;
export const IconTicket = (p: P) => (
  <Svg size={20} {...p}><path d="M4 8a2 2 0 002-2h12a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H6a2 2 0 00-2-2v-2a2 2 0 000-4z" /><path d="M10 6v12" strokeDasharray="2 2" /></Svg>
);
export const IconHome = ({ filled, ...p }: P) => <Svg fill={filled ? 'currentColor' : 'none'} {...p}><path d="M4 11l8-6.5 8 6.5V20h-5.5v-5h-5v5H4z" /></Svg>;
export const IconSettings = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></Svg>
);
export const IconCheck = () => (
  <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="check-path" d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const IconCoffee = (p: P) => (
  <Svg size={26} sw={1.9} {...p}><path d="M5 9h11v5a5 5 0 01-5 5h-1a5 5 0 01-5-5z" /><path d="M16 10.5h1.5a2.5 2.5 0 010 5H16" /><path d="M8.5 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5" /></Svg>
);
