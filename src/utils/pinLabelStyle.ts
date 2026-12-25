import { BasemapLayer } from '../types/atlas';

export const DEFAULT_LABEL_FONT_SIZE = 10;
export const MIN_LABEL_FONT_SIZE = 8;
export const MAX_LABEL_FONT_SIZE = 24;

export const DEFAULT_LABEL_BG_OPACITY = 0.88;

export interface PinLabelStyleOptions {
  fontSize?: number;
  bgOpacity?: number;
  onDarkBasemap?: boolean;
}

export interface ResolvedPinLabelStyle {
  fontSize: number;
  bgOpacity: number;
  isTransparent: boolean;
  className: string;
  styleAttr: string;
}

export function clampLabelFontSize(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_LABEL_FONT_SIZE;
  }
  return Math.max(MIN_LABEL_FONT_SIZE, Math.min(MAX_LABEL_FONT_SIZE, Math.round(value)));
}

export function clampLabelBgOpacity(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_LABEL_BG_OPACITY;
  }
  return Number(Math.max(0, Math.min(1, value)).toFixed(2));
}

export function isDarkBasemap(basemap?: BasemapLayer): boolean {
  return basemap === 'satellite' || basemap === 'hybrid' || basemap === 'dark';
}

export function resolvePinLabelStyle(options?: PinLabelStyleOptions): ResolvedPinLabelStyle {
  const fontSize = clampLabelFontSize(options?.fontSize);
  const bgOpacity = clampLabelBgOpacity(options?.bgOpacity);
  const isTransparent = bgOpacity <= 0.05;
  const onDarkBasemap = Boolean(options?.onDarkBasemap);

  const classes = ['fieldatlas-marker-label'];
  if (isTransparent) {
    classes.push('is-transparent');
    if (onDarkBasemap) {
      classes.push('on-dark-map');
    }
  }

  const padY = isTransparent ? 0 : Math.max(1, Math.round(fontSize * 0.14));
  const padX = isTransparent ? 2 : Math.max(4, Math.round(fontSize * 0.45));
  const radius = Math.max(3, Math.round(fontSize * 0.35));

  const borderAlpha = Number((Math.min(1, bgOpacity / 0.88) * 0.16).toFixed(3));
  const shadowAlpha = Number((Math.min(1, bgOpacity / 0.88) * 0.18).toFixed(3));

  const styleParts = [
    `font-size:${fontSize}px`,
    `line-height:1.25`,
    `padding:${padY}px ${padX}px`,
    `border-radius:${radius}px`,
    `--fa-label-bg-alpha:${bgOpacity}`,
    `--fa-label-border-alpha:${borderAlpha}`,
    `--fa-label-shadow-alpha:${shadowAlpha}`,
  ];

  return {
    fontSize,
    bgOpacity,
    isTransparent,
    className: classes.join(' '),
    styleAttr: styleParts.join(';'),
  };
}
