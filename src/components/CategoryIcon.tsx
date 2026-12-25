import {
  AlertTriangle,
  Bookmark,
  Building2,
  CheckCircle2,
  Church,
  Circle,
  Compass,
  Droplet,
  Flag,
  GraduationCap,
  Home,
  Layers,
  MapPin,
  Square,
  Star,
} from 'lucide-react';
import { CategoryIconKey } from '../types/atlas';
import { PinLabelStyleOptions, resolvePinLabelStyle } from '../utils/pinLabelStyle';

export const GENERAL_ICON_OPTIONS: { key: CategoryIconKey; label: string }[] = [
  { key: 'map-pin', label: 'Pin' },
  { key: 'circle', label: 'Circle' },
  { key: 'square', label: 'Square' },
  { key: 'star', label: 'Star' },
  { key: 'flag', label: 'Flag' },
  { key: 'bookmark', label: 'Bookmark' },
  { key: 'compass', label: 'Compass' },
  { key: 'layers', label: 'Layer' },
  { key: 'home', label: 'Home' },
  { key: 'building-2', label: 'Building' },
  { key: 'droplet', label: 'Droplet' },
  { key: 'check-circle', label: 'Check' },
  { key: 'alert-triangle', label: 'Alert' },
  { key: 'graduation-cap', label: 'Education' },
];

export function CategoryIcon({
  icon,
  className = 'w-4 h-4',
}: {
  icon: CategoryIconKey;
  className?: string;
}) {
  switch (icon) {
    case 'circle':
      return <Circle className={className} />;
    case 'square':
      return <Square className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'flag':
      return <Flag className={className} />;
    case 'bookmark':
      return <Bookmark className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'droplet':
      return <Droplet className={className} />;
    case 'check-circle':
      return <CheckCircle2 className={className} />;
    case 'alert-triangle':
      return <AlertTriangle className={className} />;
    case 'church':
      return <Church className={className} />;
    case 'graduation-cap':
      return <GraduationCap className={className} />;
    case 'building-2':
      return <Building2 className={className} />;
    default:
      return <MapPin className={className} />;
  }
}

const OUTLINE =
  'stroke="#FFFFFF" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round" style="paint-order:stroke fill"';

function getStandaloneIconSvg(icon: CategoryIconKey, color: string): string {
  switch (icon) {
    case 'circle':
      return `<circle cx="18" cy="18" r="10.5" fill="${color}" ${OUTLINE}/>
        <circle cx="18" cy="18" r="3.4" fill="#FFFFFF"/>`;

    case 'square':
      return `<rect x="8.2" y="8.2" width="19.6" height="19.6" rx="4.2" fill="${color}" ${OUTLINE}/>
        <rect x="14.5" y="14.5" width="7" height="7" rx="1.6" fill="#FFFFFF"/>`;

    case 'star':
      return `<path d="M18 5.2l3.8 7.8 8.6 1.2-6.2 6 1.5 8.5L18 24.7l-7.7 4 1.5-8.5-6.2-6 8.6-1.2L18 5.2z" fill="${color}" ${OUTLINE}/>`;

    case 'flag':
      return `<path d="M10.5 6.5v23" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round"/>
        <path d="M10.5 6.5v23" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M11 7.2h16.5l-3.6 6.2 3.6 6.2H11V7.2z" fill="${color}" ${OUTLINE}/>`;

    case 'bookmark':
      return `<path d="M10.2 5.8h15.6a1.4 1.4 0 0 1 1.4 1.4v23.4L18 24.4l-9.2 6.2V7.2a1.4 1.4 0 0 1 1.4-1.4z" fill="${color}" ${OUTLINE}/>`;

    case 'compass':
      return `<circle cx="18" cy="18" r="11.5" fill="${color}" ${OUTLINE}/>
        <path d="M22.8 13.2l-2.6 6.9-6.9 2.6 2.6-6.9 6.9-2.6z" fill="#FFFFFF"/>`;

    case 'layers':
      return `<path d="M18 6.5L5.5 13 18 19.5 30.5 13 18 6.5z" fill="${color}" ${OUTLINE}/>
        <path d="M6.8 18.8L18 24.6l11.2-5.8" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M6.8 24.2L18 30l11.2-5.8" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'home':
      return `<path d="M18 5.5L5.8 15.8h3.1v11.7a1.5 1.5 0 0 0 1.5 1.5h15.2a1.5 1.5 0 0 0 1.5-1.5V15.8h3.1L18 5.5z" fill="${color}" ${OUTLINE}/>
        <path d="M15 29v-7.2a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5V29" fill="#FFFFFF"/>`;

    case 'droplet':
      return `<path d="M18 4.8C13.6 10.6 8.2 15.8 8.2 21.3a9.8 9.8 0 0 0 19.6 0c0-5.5-5.4-10.7-9.8-16.5z" fill="${color}" ${OUTLINE}/>
        <path d="M13.3 21.2a4.9 4.9 0 0 0 3.1 4.4" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-opacity="0.9"/>`;

    case 'check-circle':
      return `<circle cx="18" cy="18" r="11.6" fill="${color}" ${OUTLINE}/>
        <path d="M12.6 18.2l3.6 3.7 7.3-7.6" fill="none" stroke="#FFFFFF" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'alert-triangle':
      return `<path d="M18 5.8L5.4 27.6a1.9 1.9 0 0 0 1.65 2.85h21.9a1.9 1.9 0 0 0 1.65-2.85L18 5.8z" fill="${color}" ${OUTLINE}/>
        <path d="M18 13.6v7.1" stroke="#FFFFFF" stroke-width="2.9" stroke-linecap="round"/>
        <circle cx="18" cy="24.9" r="1.7" fill="#FFFFFF"/>`;

    case 'church':
      return `<path d="M18 4.5v6.2M14.8 7.5h6.4" fill="none" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round"/>
        <path d="M18 4.5v6.2M14.8 7.5h6.4" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M18 10.2l-9.8 6.4v12a1.4 1.4 0 0 0 1.4 1.4h16.8a1.4 1.4 0 0 0 1.4-1.4v-12L18 10.2z" fill="${color}" ${OUTLINE}/>
        <path d="M15.1 30v-6.2a2.9 2.9 0 0 1 5.8 0V30" fill="#FFFFFF"/>`;

    case 'graduation-cap':
      return `<path d="M18 7.4L4.6 14.3 18 21.2l13.4-6.9L18 7.4z" fill="${color}" ${OUTLINE}/>
        <path d="M10.4 17.5v5.6c0 2.4 3.4 4.3 7.6 4.3s7.6-1.9 7.6-4.3v-5.6L18 21.4l-7.6-3.9z" fill="${color}" ${OUTLINE}/>
        <path d="M10.4 17.5L18 21.4l7.6-3.9" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round" stroke-opacity="0.9"/>
        <path d="M29.4 15.6v6.9" stroke="#FFFFFF" stroke-width="4.4" stroke-linecap="round"/>
        <path d="M29.4 15.6v6.9" stroke="${color}" stroke-width="2.1" stroke-linecap="round"/>`;

    case 'building-2':
      return `<path d="M10 6.8a1.6 1.6 0 0 1 1.6-1.6h12.8A1.6 1.6 0 0 1 26 6.8v22.6H10V6.8z" fill="${color}" ${OUTLINE}/>
        <path d="M6.4 15.8a1.2 1.2 0 0 1 1.2-1.2H10v14.8H6.4V15.8zM26 14.6h2.4a1.2 1.2 0 0 1 1.2 1.2v13.6H26V14.6z" fill="${color}" ${OUTLINE}/>
        <rect x="13.4" y="9.4" width="3.2" height="3.2" rx="0.5" fill="#FFFFFF"/>
        <rect x="19.4" y="9.4" width="3.2" height="3.2" rx="0.5" fill="#FFFFFF"/>
        <rect x="13.4" y="15.2" width="3.2" height="3.2" rx="0.5" fill="#FFFFFF"/>
        <rect x="19.4" y="15.2" width="3.2" height="3.2" rx="0.5" fill="#FFFFFF"/>
        <path d="M15.8 29.4v-5.2a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2v5.2" fill="#FFFFFF"/>`;

    case 'map-pin':
    default:
      return `<path d="M18 5C12.3 5 7.7 9.6 7.7 15.3c0 7.1 10.3 15.7 10.3 15.7s10.3-8.6 10.3-15.7C28.3 9.6 23.7 5 18 5z" fill="${color}" ${OUTLINE}/>
        <circle cx="18" cy="15.2" r="3.9" fill="#FFFFFF"/>`;
  }
}

export function createPinSvgMarkup(
  color: string,
  icon: CategoryIconKey,
  isSelected: boolean,
  sizePx = 32,
  opacity = 1,
  customIconDataUrl?: string,
  labelText?: string,
  sequenceBadge?: number,
  labelStyle?: PinLabelStyleOptions,
): string {
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#0F766E';
  const clamped = Math.max(8, Math.min(56, Math.round(sizePx)));
  const safeOpacity = Math.max(0.2, Math.min(1, opacity));
  const resolvedLabel = labelText ? resolvePinLabelStyle(labelStyle) : null;
  const labelHtml =
    labelText && resolvedLabel
      ? `<span class="${resolvedLabel.className}" style="position:absolute;top:${clamped + 1}px;left:50%;transform:translateX(-50%);${resolvedLabel.styleAttr}">${labelText.replace(/[<>&"]/g, '')}</span>`
      : '';
  const sequenceHtml =
    typeof sequenceBadge === 'number' && Number.isFinite(sequenceBadge)
      ? `<span aria-hidden="true" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-family:var(--font-mono);font-size:${Math.max(9, Math.round(clamped * 0.34))}px;font-weight:800;line-height:1;text-shadow:0 1px 2px rgba(15,23,42,0.55);pointer-events:none;">${Math.max(1, Math.round(sequenceBadge))}</span>`
      : '';

  if (customIconDataUrl && /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(customIconDataUrl)) {
    const ring = isSelected ? `box-shadow:0 0 0 3px ${safeColor}66,0 2px 6px rgba(15,23,42,0.34);` : 'box-shadow:0 2px 5px rgba(15,23,42,0.3);';
    return `<div class="fieldatlas-pin${isSelected ? ' is-selected' : ''}" style="position:relative;width:${clamped}px;height:${clamped}px;display:flex;align-items:center;justify-content:center;opacity:${safeOpacity};">
      <img src="${customIconDataUrl}" alt="" style="width:${clamped}px;height:${clamped}px;border-radius:8px;object-fit:cover;border:2px solid #FFFFFF;${ring}" />
      ${sequenceHtml}
      ${labelHtml}
    </div>`;
  }

  const shape = getStandaloneIconSvg(icon, safeColor);
  const halo = isSelected
    ? `<circle cx="18" cy="18" r="16.8" fill="${safeColor}" fill-opacity="0.22" stroke="${safeColor}" stroke-width="1.9"/>`
    : '';
  const svgStyle = isSelected
    ? 'filter:drop-shadow(0 1.5px 3px rgba(15,23,42,0.32));overflow:visible;'
    : 'overflow:visible;';
  return `<div class="fieldatlas-pin${isSelected ? ' is-selected' : ''}" style="position:relative;width:${clamped}px;height:${clamped}px;display:flex;align-items:center;justify-content:center;opacity:${safeOpacity};">
    <svg width="${clamped}" height="${clamped}" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg" style="${svgStyle}">
      ${halo}
      ${shape}
    </svg>
    ${sequenceHtml}
    ${labelHtml}
  </div>`;
}

export function createClusterSvgMarkup(
  count: number,
  color: string,
  sizePx: number,
): string {
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#0F766E';
  const label = count > 999 ? '999+' : String(count);
  const base = Math.max(22, Math.min(36, Math.round(sizePx)));
  const extraWidth = label.length >= 3 ? (label.length - 1) * 5 : label.length === 2 ? 4 : 0;
  const width = base + extraWidth;
  const fontSize = base <= 24 ? 10 : base <= 28 ? 11 : 12;
  return `<div class="fieldatlas-cluster" style="width:${width}px;height:${base}px;display:flex;align-items:center;justify-content:center;background:${safeColor};color:#FFFFFF;border:2px solid #FFFFFF;border-radius:9999px;box-shadow:0 2px 6px rgba(15,23,42,0.34);font-family:var(--font-mono);font-size:${fontSize}px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;">${label}</div>`;
}
