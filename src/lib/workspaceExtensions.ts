import {
  AppearancePrefs,
  CategoryIconKey,
  CustomFieldValues,
  DEFAULT_APPEARANCE_PREFS,
  FeatureAttachmentRecord,
  FeatureHistoryEntry,
  FloatingWindowId,
  FormTemplate,
  LayerFormSchema,
  MapLayer,
  VectorFeature,
  WindowGeometry,
} from '../types/atlas';

export interface WorkspaceExtensionsState {
  layers: MapLayer[];
  featureLayerMap: Record<string, string>; // locationId -> layerId
  featureCustomFields: Record<string, CustomFieldValues>; // featureId -> custom fields
  featureIcons: Record<string, CategoryIconKey>; // locationId -> individual icon override
  formSchemas: LayerFormSchema[];
  formTemplates: FormTemplate[];
  vectorFeatures: VectorFeature[];
  history: FeatureHistoryEntry[];
  attachments: FeatureAttachmentRecord[];
}

export const EMPTY_EXTENSIONS: WorkspaceExtensionsState = {
  layers: [],
  featureLayerMap: {},
  featureCustomFields: {},
  featureIcons: {},
  formSchemas: [],
  formTemplates: [],
  vectorFeatures: [],
  history: [],
  attachments: [],
};

const APPEARANCE_KEY = 'fieldatlas_appearance_v2';
const WINDOWS_KEY = 'fieldatlas_windows_v3';

function extKey(ownerId: string): string {
  return `fieldatlas_ext_v2_${ownerId}`;
}

export function loadAppearancePrefs(): AppearancePrefs {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_PREFS };
    const parsed = JSON.parse(raw) as Partial<AppearancePrefs>;
    return {
      theme: parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'auto' ? parsed.theme : 'auto',
      glassOpacity:
        typeof parsed.glassOpacity === 'number'
          ? Math.max(0.55, Math.min(0.98, parsed.glassOpacity))
          : DEFAULT_APPEARANCE_PREFS.glassOpacity,
      glassBlur:
        typeof parsed.glassBlur === 'number'
          ? Math.max(0, Math.min(28, parsed.glassBlur))
          : DEFAULT_APPEARANCE_PREFS.glassBlur,
      uiScale:
        parsed.uiScale === 'compact' || parsed.uiScale === 'default' || parsed.uiScale === 'comfortable'
          ? parsed.uiScale
          : 'default',
      basemap:
        parsed.basemap === 'street' ||
        parsed.basemap === 'satellite' ||
        parsed.basemap === 'hybrid' ||
        parsed.basemap === 'terrain' ||
        parsed.basemap === 'light' ||
        parsed.basemap === 'dark'
          ? parsed.basemap
          : 'street',
      showLabels: Boolean(parsed.showLabels),
      labelFontSize:
        typeof parsed.labelFontSize === 'number' && Number.isFinite(parsed.labelFontSize)
          ? Math.max(8, Math.min(24, Math.round(parsed.labelFontSize)))
          : DEFAULT_APPEARANCE_PREFS.labelFontSize,
      labelBgOpacity:
        typeof parsed.labelBgOpacity === 'number' && Number.isFinite(parsed.labelBgOpacity)
          ? Math.max(0, Math.min(1, parsed.labelBgOpacity))
          : DEFAULT_APPEARANCE_PREFS.labelBgOpacity,
      showHoverTooltips: parsed.showHoverTooltips !== false,
      clusterEnabled: parsed.clusterEnabled !== false,
      iconScale:
        typeof parsed.iconScale === 'number' && Number.isFinite(parsed.iconScale)
          ? Math.max(0.5, Math.min(2, parsed.iconScale))
          : DEFAULT_APPEARANCE_PREFS.iconScale,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE_PREFS };
  }
}

export function saveAppearancePrefs(prefs: AppearancePrefs): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function createDefaultWindows(vw = 1440, vh = 900): Record<FloatingWindowId, WindowGeometry> {
  return {
    layers: {
      id: 'layers',
      x: 68,
      y: 68,
      width: 310,
      height: Math.min(470, vh - 160),
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 420,
    },
    table: {
      id: 'table',
      x: 68,
      y: Math.max(120, vh - 340),
      width: Math.min(960, vw - 140),
      height: 290,
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 421,
    },
    forms: {
      id: 'forms',
      x: Math.max(76, vw - 430),
      y: 68,
      width: 400,
      height: Math.min(560, vh - 140),
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 422,
    },
    style: {
      id: 'style',
      x: Math.max(76, vw - 390),
      y: 78,
      width: 360,
      height: Math.min(540, vh - 150),
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 423,
    },
    measure: {
      id: 'measure',
      x: 68,
      y: 68,
      width: 300,
      height: 390,
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 424,
    },
    appearance: {
      id: 'appearance',
      x: Math.max(24, vw - 340),
      y: 74,
      width: 316,
      height: 440,
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 425,
    },
    details: {
      id: 'details',
      x: Math.max(24, vw - 410),
      y: 74,
      width: 386,
      height: Math.min(620, vh - 140),
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 426,
    },
    history: {
      id: 'history',
      x: Math.max(24, vw - 380),
      y: 96,
      width: 350,
      height: 420,
      minimized: false,
      maximized: false,
      open: false,
      zIndex: 427,
    },
  };
}

export function loadWindowLayout(): Record<FloatingWindowId, WindowGeometry> {
  const defaults = createDefaultWindows(
    typeof window !== 'undefined' ? window.innerWidth : 1440,
    typeof window !== 'undefined' ? window.innerHeight : 900,
  );
  // Always return fresh defaults with all windows closed (open: false) so workspace is never cluttered on startup
  const out = { ...defaults };
  (Object.keys(defaults) as FloatingWindowId[]).forEach((id) => {
    out[id] = {
      ...defaults[id],
      open: false,
      minimized: false,
      maximized: false,
    };
  });
  return out;
}

export function saveWindowLayout(layout: Record<FloatingWindowId, WindowGeometry>): void {
  try {
    localStorage.setItem(WINDOWS_KEY, JSON.stringify(layout));
  } catch {
    // ignore quota errors
  }
}

export function loadWorkspaceExtensions(ownerId: string): WorkspaceExtensionsState {
  try {
    const raw = localStorage.getItem(extKey(ownerId));
    if (!raw) return { ...EMPTY_EXTENSIONS };
    const parsed = JSON.parse(raw) as Partial<WorkspaceExtensionsState>;
    return {
      layers: Array.isArray(parsed.layers) ? parsed.layers : [],
      featureLayerMap: parsed.featureLayerMap && typeof parsed.featureLayerMap === 'object' ? parsed.featureLayerMap : {},
      featureCustomFields:
        parsed.featureCustomFields && typeof parsed.featureCustomFields === 'object'
          ? parsed.featureCustomFields
          : {},
      featureIcons:
        parsed.featureIcons && typeof parsed.featureIcons === 'object'
          ? parsed.featureIcons
          : {},
      formSchemas: Array.isArray(parsed.formSchemas) ? parsed.formSchemas : [],
      formTemplates: Array.isArray(parsed.formTemplates) ? parsed.formTemplates : [],
      vectorFeatures: Array.isArray(parsed.vectorFeatures) ? parsed.vectorFeatures : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 500) : [],
      attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
    };
  } catch {
    return { ...EMPTY_EXTENSIONS };
  }
}

export function saveWorkspaceExtensions(
  ownerId: string,
  state: WorkspaceExtensionsState,
): void {
  try {
    localStorage.setItem(
      extKey(ownerId),
      JSON.stringify({
        ...state,
        history: state.history.slice(0, 500),
      }),
    );
  } catch {
    // Storage quota hit (e.g., large inline attachments) — persist without binary attachments
    try {
      localStorage.setItem(
        extKey(ownerId),
        JSON.stringify({
          ...state,
          attachments: [],
          history: state.history.slice(0, 300),
        }),
      );
    } catch {
      // ignore
    }
  }
}

export function clearWorkspaceExtensionsStorage(ownerId: string): void {
  try {
    localStorage.removeItem(extKey(ownerId));
  } catch {
    // ignore
  }
}
