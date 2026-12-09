import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 18, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...props,
  }
}

export function IconLogo({ size = 24, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden {...props}>
      <path d="M16 3.2 27 9.4v13.2L16 28.8 5 22.6V9.4L16 3.2Z" stroke="currentColor" strokeWidth="1.6" />
      <path d="M16 10.2 21.8 13.4v6.4L16 23 10.2 19.8v-6.4L16 10.2Z" fill="currentColor" opacity="0.18" />
      <path d="M16 10.2 21.8 13.4v6.4L16 23 10.2 19.8v-6.4L16 10.2Z" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="16" cy="16.6" r="1.7" fill="currentColor" />
    </svg>
  )
}

export const IconHosts = (p: IconProps) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="17" height="11" rx="2.2" /><path d="M8 20h8M12 15.5V20" /></svg>
)
export const IconSessions = (p: IconProps) => (
  <svg {...base(p)}><path d="M4 6.5h16M4 12h16M4 17.5h10" /></svg>
)
export const IconChat = (p: IconProps) => (
  <svg {...base(p)}><path d="M20.5 12a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2V12A7.5 7.5 0 0 1 11 4.5h2A7.5 7.5 0 0 1 20.5 12Z" /></svg>
)
export const IconSettings = (p: IconProps) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.12-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" /></svg>
)
export const IconSend = (p: IconProps) => (
  <svg {...base(p)}><path d="m4.5 12 15-7-7 15-2.2-5.8L4.5 12Z" /></svg>
)
export const IconStop = (p: IconProps) => (
  <svg {...base(p)}><rect x="6.5" y="6.5" width="11" height="11" rx="1.6" fill="currentColor" stroke="none" /></svg>
)
export const IconRefresh = (p: IconProps) => (
  <svg {...base(p)}><path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5M4 4.5v4h4M4 12.5a8 8 0 0 0 13.7 5.2L20 15.5M20 19.5v-4h-4" /></svg>
)
export const IconDownload = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 3.5v11.5M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" /></svg>
)
export const IconLock = (p: IconProps) => (
  <svg {...base(p)}><rect x="4.5" y="10" width="15" height="10" rx="2.2" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10" /></svg>
)
export const IconBolt = (p: IconProps) => (
  <svg {...base(p)}><path d="M13 3 5.5 13.5H11l-1 7.5 8-11H12.5L13 3Z" /></svg>
)
export const IconChevron = (p: IconProps) => (
  <svg {...base(p)}><path d="m9 6 6 6-6 6" /></svg>
)
export const IconChevronDown = (p: IconProps) => (
  <svg {...base(p)}><path d="m6 9 6 6 6-6" /></svg>
)
export const IconPlus = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>
)
export const IconSearch = (p: IconProps) => (
  <svg {...base(p)}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
)
export const IconPin = (p: IconProps) => (
  <svg {...base(p)}><path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6Z" /><path d="M12 15v6" /></svg>
)
export const IconFile = (p: IconProps) => (
  <svg {...base(p)}><path d="M6 3.5h7l5 5V21H6V3.5Z" /><path d="M13 3.5V9h5" /></svg>
)
export const IconFolder = (p: IconProps) => (
  <svg {...base(p)}><path d="M3.5 6.5h6l2 2.5h9V20h-17V6.5Z" /></svg>
)
export const IconTerminal = (p: IconProps) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="17" height="15" rx="2.2" /><path d="m7.5 9.5 3 2.5-3 2.5M13 15h4" /></svg>
)
export const IconSpark = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9 12 3.5Z" /></svg>
)
export const IconTool = (p: IconProps) => (
  <svg {...base(p)}><path d="M14.5 6.5a4 4 0 0 0 5 5L9 22l-3-3L16.5 8.5a4 4 0 0 1-2-2Z" /></svg>
)
export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 6.5" /></svg>
)
export const IconX = (p: IconProps) => (
  <svg {...base(p)}><path d="m6 6 12 12M18 6 6 18" /></svg>
)
export const IconPaperclip = (p: IconProps) => (
  <svg {...base(p)}><path d="M20 11.5 12.2 19.3a4.8 4.8 0 0 1-6.8-6.8l8-8a3.2 3.2 0 0 1 4.5 4.5l-8 8a1.6 1.6 0 0 1-2.3-2.3l7.3-7.3" /></svg>
)
export const IconImage = (p: IconProps) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="17" height="15" rx="2.2" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17 4.6-4.3 3.2 3 2.6-2.4 4.6 4.2" /></svg>
)
export const IconLink = (p: IconProps) => (
  <svg {...base(p)}><path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11 7.3" /><path d="M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7L13 16.7" /></svg>
)
export const IconEye = (p: IconProps) => (
  <svg {...base(p)}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>
)
export const IconChip = (p: IconProps) => (
  <svg {...base(p)}><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5" /></svg>
)
export const IconKeyboard = (p: IconProps) => (
  <svg {...base(p)}><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M6 13.5h.01M9.5 13.5h.01M13 13.5h.01M16.5 13.5h.01M8 17h8" /></svg>
)
export const IconSun = (p: IconProps) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
)
export const IconMoon = (p: IconProps) => (
  <svg {...base(p)}><path d="M20 13.5A8 8 0 0 1 10.5 4a8 8 0 1 0 9.5 9.5Z" /></svg>
)
export const IconPalette = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2.2-.9 2.2-2 0-1.3-1-1.7-1-2.8 0-.9.8-1.6 1.9-1.6H17a3.5 3.5 0 0 0 3.5-3.5C20.5 6.7 16.8 3.5 12 3.5Z" /><circle cx="7.6" cy="10.4" r="1" fill="currentColor" stroke="none" /><circle cx="10.4" cy="7.4" r="1" fill="currentColor" stroke="none" /><circle cx="14.4" cy="7.6" r="1" fill="currentColor" stroke="none" /></svg>
)
export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></svg>
)
export const IconArrowDown = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 4v16M6 14l6 6 6-6" /></svg>
)
export const IconRadar = (p: IconProps) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12 17.5 6.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>
)
