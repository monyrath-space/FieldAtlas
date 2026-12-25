export type VerificationStatus = 'Unverified' | 'Verified' | 'Needs follow-up';

export type CoordinateSource =
  | 'manual'
  | 'gps'
  | 'latlng_import'
  | 'google_maps_url'
  | 'google_my_maps'
  | 'kml'
  | 'kmz'
  | 'csv'
  | 'geojson';

export type CategoryIconKey =
  | 'map-pin'
  | 'circle'
  | 'square'
  | 'star'
  | 'flag'
  | 'bookmark'
  | 'compass'
  | 'layers'
  | 'home'
  | 'droplet'
  | 'check-circle'
  | 'alert-triangle'
  | 'church'
  | 'graduation-cap'
  | 'building-2';

export interface CategoryDefinition {
  id: string;
  name: string;
  color: string;
  icon: CategoryIconKey;
  description?: string;
  customIconDataUrl?: string;
}

export interface LocationPhotoMeta {
  id: string;
  caption: string;
  capturedAt: string; // ISO date string
  contentType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  bundledUrl?: string;
}

export interface PhotoBlobRecord {
  id: string;
  ownerId: string;
  mapId: string;
  locationId: string;
  dataUrl: string;
  contentType: string;
  sizeBytes: number;
  caption: string;
  createdAt: string;
}

export interface FeatureAttachmentRecord {
  id: string;
  featureId: string;
  mapId: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  caption: string;
  kind: 'image' | 'document' | 'media';
  dataUrl: string;
  createdAt: string;
}

export interface MapRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  projectTeam: string;
  defaultCategoryId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
}

export interface LocationRecord {
  id: string;
  mapId: string;
  ownerId: string;
  name: string;
  categoryId: string;
  color: string;
  lat: number;
  lng: number;
  coordinateSource: CoordinateSource;
  accuracyMeters: number | null;
  verifiedAt: string | null;
  village: string;
  commune: string;
  district: string;
  province: string;
  placeDescription: string;
  status: VerificationStatus;
  notes: string;
  surveyDate: string;
  responsibleStaff: string;
  photos: LocationPhotoMeta[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  deletedAt: string | null;
  deletedWithMapId: string | null;
  version: number;
}

export interface WorkspaceSettings {
  categories: CategoryDefinition[];
  lastBackupAt: string | null;
  driveFolderNote: string;
  updatedAt: string;
}

export type SyncState = 'local_preview' | 'synced' | 'saving' | 'unsynced' | 'error';

export type BasemapLayer = 'street' | 'satellite' | 'hybrid' | 'terrain' | 'light' | 'dark';

export type ThemeMode = 'light' | 'dark' | 'auto';
export type UiScale = 'compact' | 'default' | 'comfortable';

export interface AppearancePrefs {
  theme: ThemeMode;
  glassOpacity: number; // 0.55 to 0.98
  glassBlur: number; // 0 to 28 px
  uiScale: UiScale;
  basemap: BasemapLayer;
  showLabels: boolean;
  labelFontSize: number; // 8..24 px
  labelBgOpacity: number; // 0..1 (0 = transparent)
  showHoverTooltips: boolean;
  clusterEnabled: boolean;
  iconScale: number; // 0.5..2.0 multiplier on top of zoom-responsive pin size
}

export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = {
  theme: 'auto',
  glassOpacity: 0.88,
  glassBlur: 8,
  uiScale: 'default',
  basemap: 'street',
  showLabels: false,
  labelFontSize: 10,
  labelBgOpacity: 0.88,
  showHoverTooltips: true,
  clusterEnabled: true,
  iconScale: 1,
};

// ---------------- DYNAMIC LAYERS & GROUPS ----------------
export interface MapLayer {
  id: string;
  mapId: string;
  name: string;
  parentId: string | null; // folder/group id
  isGroup: boolean;
  visible: boolean;
  locked: boolean;
  collapsed?: boolean;
  order: number;
  color: string;
  icon: CategoryIconKey;
  customIconDataUrl?: string;
  description?: string;
  style?: LayerStyleConfig;
  createdAt: string;
  updatedAt: string;
}

export interface StyleRule {
  id: string;
  fieldKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt';
  value: string;
  color: string;
  icon?: CategoryIconKey;
  size?: number;
  opacity?: number;
}

export interface LayerStyleConfig {
  /**
   * `sequence` keeps the layer appearance but adds stable numbered badges to
   * its point markers.  It is intentionally a layer-level option so existing
   * per-feature style overrides remain untouched.
   */
  mode: 'uniform' | 'rule_based' | 'individual' | 'sequence';
  color: string;
  icon: CategoryIconKey;
  customIconDataUrl?: string;
  markerSize: number; // 18..44
  opacity: number; // 0.25..1
  strokeWidth: number; // 1..10
  strokeDash: 'solid' | 'dashed' | 'dotted';
  fillOpacity: number; // 0..0.9
  showLabel: boolean;
  labelField: string; // 'name' or custom field key
  labelFontSize?: number; // 8..24 px (optional override of appearance default)
  labelBgOpacity?: number; // 0..1 (0 = transparent; optional override of appearance default)
  rules: StyleRule[];
}

export const DEFAULT_LAYER_STYLE: LayerStyleConfig = {
  mode: 'individual',
  color: '#0F766E',
  icon: 'map-pin',
  markerSize: 30,
  opacity: 1,
  strokeWidth: 3,
  strokeDash: 'solid',
  fillOpacity: 0.2,
  showLabel: false,
  labelField: 'name',
  rules: [],
};

// ---------------- DYNAMIC FORM BUILDER ----------------
export type CustomFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'currency'
  | 'date'
  | 'time'
  | 'dropdown'
  | 'multi_select'
  | 'checkbox'
  | 'yes_no'
  | 'coordinates'
  | 'url'
  | 'image'
  | 'document';

export interface ConditionalRule {
  dependsOnKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'is_true' | 'is_set';
  value: string;
}

export interface CustomFieldDef {
  id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  hidden: boolean;
  confidential?: boolean;
  order: number;
  placeholder?: string;
  defaultValue?: string;
  options?: string[]; // for dropdown / multi_select
  currencyCode?: string;
  min?: number;
  max?: number;
  condition?: ConditionalRule | null;
}

export interface LayerFormSchema {
  id: string;
  mapId: string;
  layerId: string | null; // null = map-level default schema
  fields: CustomFieldDef[];
  updatedAt: string;
}

export interface FormTemplate {
  id: string;
  name: string;
  fields: CustomFieldDef[];
  createdAt: string;
}

export type CustomFieldValue = string | number | boolean | string[] | null;
export type CustomFieldValues = Record<string, CustomFieldValue>;

// ---------------- VECTOR SHAPES (LINES, POLYGONS, CIRCLES, ROUTES) ----------------
export type VectorGeometryType = 'line' | 'polygon' | 'circle' | 'route';

export interface VectorFeature {
  id: string;
  mapId: string;
  layerId: string | null;
  type: VectorGeometryType;
  name: string;
  notes: string;
  coordinates: [number, number][]; // [lat, lng][]
  radiusMeters?: number; // for circles
  color: string;
  fillColor?: string;
  strokeWidth: number;
  strokeDash: 'solid' | 'dashed' | 'dotted';
  fillOpacity: number;
  opacity: number;
  customFields: CustomFieldValues;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

// ---------------- AUDIT HISTORY ----------------
export interface FeatureHistoryEntry {
  id: string;
  featureId: string;
  mapId: string;
  action: 'created' | 'updated' | 'moved' | 'styled' | 'layer_changed' | 'duplicated' | 'deleted' | 'restored';
  summary: string;
  actor: string;
  timestamp: string;
}

// ---------------- FLOATING WINDOWS & INTERACTION MODES ----------------
export type FloatingWindowId =
  | 'layers'
  | 'table'
  | 'forms'
  | 'style'
  | 'measure'
  | 'appearance'
  | 'details'
  | 'history';

export interface WindowGeometry {
  id: FloatingWindowId;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  open: boolean;
  zIndex: number;
}

export type InteractionToolMode =
  | 'select'
  | 'edit_mode'
  | 'drop_pin'
  | 'pick_coords'
  | 'draw_line'
  | 'draw_polygon'
  | 'draw_circle'
  | 'measure_distance'
  | 'measure_area';

export type MeasurementUnit = 'metric' | 'imperial';

// General-purpose defaults (zero organization-specific categories)
export const PROJECT_TEAMS: string[] = ['General'];

export const VERIFICATION_STATUSES: VerificationStatus[] = [
  'Unverified',
  'Verified',
  'Needs follow-up',
];

export const PIN_COLOR_PALETTE: { name: string; hex: string }[] = [
  { name: 'Teal', hex: '#0F766E' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Indigo', hex: '#4F46E5' },
  { name: 'Violet', hex: '#7C3AED' },
  { name: 'Rose', hex: '#E11D48' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Orange', hex: '#EA580C' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Green', hex: '#16A34A' },
  { name: 'Slate', hex: '#475569' },
];

export const DEFAULT_CATEGORIES: CategoryDefinition[] = [
  {
    id: 'general',
    name: 'Point',
    color: '#0F766E',
    icon: 'map-pin',
    description: 'General map location',
  },
  {
    id: 'landmark',
    name: 'Landmark',
    color: '#2563EB',
    icon: 'star',
    description: 'Notable place or reference point',
  },
  {
    id: 'flag',
    name: 'Marker',
    color: '#EA580C',
    icon: 'flag',
    description: 'Flagged item or checkpoint',
  },
  {
    id: 'area',
    name: 'Zone',
    color: '#7C3AED',
    icon: 'circle',
    description: 'Region or cluster reference',
  },
];

// Shared validation bounds synchronized with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  ID_MAX: 128,
  NAME_MAX: 160,
  DESCRIPTION_MAX: 1000,
  NOTES_MAX: 2500,
  PLACE_MAX: 200,
  ADMIN_FIELD_MAX: 120,
  STAFF_MAX: 120,
  CAPTION_MAX: 240,
  MAX_PHOTOS_PER_LOCATION: 3,
  MAX_PHOTO_DATA_URL_LENGTH: 360000,
  MAX_CATEGORIES: 30,
} as const;

export const COORDINATE_SOURCE_LABELS: Record<CoordinateSource, string> = {
  manual: 'Manual entry',
  gps: 'Device GPS',
  latlng_import: 'Coordinate import',
  google_maps_url: 'Google Maps URL',
  google_my_maps: 'Google My Maps',
  kml: 'KML import',
  kmz: 'KMZ import',
  csv: 'CSV import',
  geojson: 'GeoJSON import',
};

export interface BackupFileV1 {
  schemaVersion: 'fieldatlas-backup-v1';
  exportedAt: string;
  scope: 'current_map' | 'all_active_maps';
  sourceWorkspace: string;
  counts: {
    maps: number;
    locations: number;
    photos: number;
  };
  categories: CategoryDefinition[];
  maps: MapRecord[];
  locations: LocationRecord[];
  photos: Array<{
    id: string;
    originalLocationId: string;
    originalMapId: string;
    dataUrl: string;
    contentType: string;
    sizeBytes: number;
    caption: string;
    createdAt: string;
  }>;
  extensions?: {
    layers?: MapLayer[];
    featureLayerMap?: Record<string, string>;
    featureCustomFields?: Record<string, CustomFieldValues>;
    featureIcons?: Record<string, CategoryIconKey>;
    formSchemas?: LayerFormSchema[];
    formTemplates?: FormTemplate[];
    vectorFeatures?: VectorFeature[];
    history?: FeatureHistoryEntry[];
  };
}

// ---------------- MULTI-PROJECT WORKSPACE, SHARING & ADMIN ----------------
export const SUPER_ADMIN_EMAIL = 'monyrathket@gmail.com';

export type ProjectRole = 'owner' | 'editor' | 'viewer';
export type ProjectVisibility = 'private' | 'restricted' | 'anyone_signed_in';
export type ShareAccessRole = 'viewer' | 'editor';
export type UserPlatformRole = 'user' | 'super_admin';
export type UserAccountStatus = 'active' | 'suspended';

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserPlatformRole;
  status: UserAccountStatus;
  canEdit: boolean;
  storageBytes: number;
  projectCount: number;
  loginCount: number;
  lastLoginAt: string;
  privacyAcknowledgedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  name: string;
  description: string;
  projectTeam: string;
  defaultCategoryId: string;
  visibility: ProjectVisibility;
  linkRole: ShareAccessRole;
  memberEmails: string[];
  editorEmails: string[];
  viewerEmails: string[];
  categories: CategoryDefinition[];
  pinCount: number;
  layerCount: number;
  storageBytes: number;
  deletedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberDisplay {
  email: string;
  role: ShareAccessRole;
}

export interface ProjectExtensionsPayload {
  projectId: string;
  layers: MapLayer[];
  featureLayerMap: Record<string, string>;
  featureCustomFields: Record<string, CustomFieldValues>;
  featureIcons: Record<string, CategoryIconKey>;
  formSchemas: LayerFormSchema[];
  formTemplates: FormTemplate[];
  vectorFeatures: VectorFeature[];
  history: FeatureHistoryEntry[];
  attachments: FeatureAttachmentRecord[];
  updatedAt: string;
}

export type ActivityActionType =
  | 'login'
  | 'project_created'
  | 'project_updated'
  | 'project_duplicated'
  | 'project_deleted'
  | 'project_restored'
  | 'project_purged'
  | 'project_shared'
  | 'permission_changed'
  | 'access_revoked'
  | 'data_imported'
  | 'data_exported'
  | 'backup_created'
  | 'backup_restored'
  | 'admin_user_updated'
  | 'admin_project_restored'
  | 'admin_project_edited'
  | 'admin_backup_restored';

export interface ActivityLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  action: ActivityActionType;
  targetType: 'user' | 'project' | 'data' | 'backup' | 'system';
  targetId: string;
  targetName: string;
  ownerUid: string;
  details: string;
  isAdminAction: boolean;
  createdAt: string;
}

export interface AdminAuditLogRecord {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType: 'user' | 'project' | 'backup' | 'system';
  targetId: string;
  targetName: string;
  details: string;
  createdAt: string;
}

export interface ProjectBackupSnapshot {
  id: string;
  projectId: string;
  projectName: string;
  ownerId: string;
  ownerEmail: string;
  reason: 'manual' | 'before_delete' | 'auto_snapshot' | 'admin_snapshot';
  pinCount: number;
  storageBytes: number;
  payloadJson: string;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
}

export type ActiveAppView = 'dashboard' | 'project' | 'all_projects_map' | 'admin' | 'shared_legacy';

