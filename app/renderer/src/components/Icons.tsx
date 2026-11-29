/**
 * 線性 SVG icon 庫（feather 風格：stroke 1.5、currentColor、14px 預設）。
 * ZCode 式介面的標配——向量化、單色、隨文字色變。
 */
interface IconProps {
  size?: number;
  strokeWidth?: number;
}

function base(size = 14, strokeWidth = 1.7): { width: number; height: number; viewBox: string; fill: string; stroke: string; strokeWidth: number; strokeLinecap: "round"; strokeLinejoin: "round" } {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
}

export function PencilIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  );
}

export function RefreshIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

export function PlusIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function TrashIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

export function XIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function ChevronDownIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronRightIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function PlugIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 22v-5M9 8V2M15 8V2M9 8h6v4a3 3 0 0 1-3 3 3 3 0 0 1-3-3V8z" />
    </svg>
  );
}

export function SettingsIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function SearchIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

export function ArrowUpIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, 2)}>
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

export function ShieldIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

export function FolderIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function ShareIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 15V3M8 7l4-4 4 4" />
      <path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
    </svg>
  );
}

export function HelpIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4" />
      <path d="M12 17.5h.01" />
    </svg>
  );
}

export function PanelIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </svg>
  );
}

export function TermIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="m5 7 5 5-5 5M13 17h6" />
    </svg>
  );
}

export function EyeIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </svg>
  );
}

export function CoffeeIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4 9h13v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9Z" />
      <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" />
      <path d="M7.5 5.5c0-1 .6-1.2.6-2M11 5.5c0-1 .6-1.2.6-2M14.5 5.5c0-1 .6-1.2.6-2" />
    </svg>
  );
}

export function EyeOffIcon({ size, strokeWidth }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.7A11 11 0 0 1 12 5.5c6.5 0 10 6.5 10 6.5a17.6 17.6 0 0 1-3.3 4.1" />
      <path d="M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 6.5 10 6.5a10.9 10.9 0 0 0 5.4-1.5" />
      <path d="M9.9 9.9a2.6 2.6 0 0 0 3.6 3.6" />
    </svg>
  );
}
