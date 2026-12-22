import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  ExternalLink,
  ImagePlus,
  Loader2,
  LocateFixed,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  CategoryDefinition,
  COORDINATE_SOURCE_LABELS,
  CoordinateSource,
  FIELD_LIMITS,
  LocationPhotoMeta,
  LocationRecord,
  PIN_COLOR_PALETTE,
  VERIFICATION_STATUSES,
  VerificationStatus,
} from '../types/atlas';
import { isValidLatLng } from '../utils/geoParsers';
import { compressImageFile, formatBytes } from '../utils/imageUtils';
import { deletePhotoBlob, generateSafeId, getPhotoBlob, savePhotoBlob } from '../lib/storage';
import { CategoryIcon } from './CategoryIcon';

export interface LocationFormValues {
  name: string;
  categoryId: string;
  color: string;
  lat: string;
  lng: string;
  coordinateSource: CoordinateSource;
  accuracyMeters: number | null;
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
}

interface LocationEditorProps {
  mode: 'local' | 'cloud';
  ownerId: string;
  mapId: string;
  editingLocation: LocationRecord | null;
  isNew: boolean;
  defaultCategoryId: string;
  defaultStaff: string;
  pickedCoords: { lat: number; lng: number; source: CoordinateSource; accuracy?: number | null; key: number } | null;
  categories: CategoryDefinition[];
  isPickingOnMap: boolean;
  onRequestPickOnMap: () => void;
  onSave: (values: LocationFormValues, addAnother: boolean, draftId: string) => Promise<void>;
  onTrash: (location: LocationRecord) => void;
  onClose: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

function buildInitialValues(
  loc: LocationRecord | null,
  categories: CategoryDefinition[],
  defaultCategoryId: string,
  defaultStaff: string,
): LocationFormValues {
  if (loc) {
    return {
      name: loc.name,
      categoryId: loc.categoryId,
      color: loc.color,
      lat: String(loc.lat),
      lng: String(loc.lng),
      coordinateSource: loc.coordinateSource,
      accuracyMeters: loc.accuracyMeters,
      village: loc.village,
      commune: loc.commune,
      district: loc.district,
      province: loc.province,
      placeDescription: loc.placeDescription,
      status: loc.status,
      notes: loc.notes,
      surveyDate: loc.surveyDate,
      responsibleStaff: loc.responsibleStaff,
      photos: loc.photos || [],
    };
  }
  const cat = categories.find((c) => c.id === defaultCategoryId) || categories[0];
  return {
    name: '',
    categoryId: cat.id,
    color: cat.color,
    lat: '',
    lng: '',
    coordinateSource: 'manual',
    accuracyMeters: null,
    village: '',
    commune: '',
    district: '',
    province: '',
    placeDescription: '',
    status: 'Unverified',
    notes: '',
    surveyDate: new Date().toISOString().slice(0, 10),
    responsibleStaff: defaultStaff,
    photos: [],
  };
}

export function LocationEditor({
  mode,
  ownerId,
  mapId,
  editingLocation,
  isNew,
  defaultCategoryId,
  defaultStaff,
  pickedCoords,
  categories,
  isPickingOnMap,
  onRequestPickOnMap,
  onSave,
  onTrash,
  onClose,
  onStatusToast,
}: LocationEditorProps) {
  const [draftId, setDraftId] = useState<string>(() =>
    editingLocation ? editingLocation.id : generateSafeId('loc'),
  );
  const [values, setValues] = useState<LocationFormValues>(() =>
    buildInitialValues(editingLocation, categories, defaultCategoryId, defaultStaff),
  );
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; caption: string } | null>(null);
  const [replacingPhotoId, setReplacingPhotoId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Reset form when switching between pins or starting a fresh entry
  useEffect(() => {
    setDraftId(editingLocation ? editingLocation.id : generateSafeId('loc'));
    setValues(buildInitialValues(editingLocation, categories, defaultCategoryId, defaultStaff));
    setFormError(null);
    if (isNew) {
      window.setTimeout(() => nameInputRef.current?.focus(), 60);
    }
  }, [editingLocation?.id, isNew]);

  // Apply picked map / GPS coordinates
  useEffect(() => {
    if (!pickedCoords) return;
    setValues((prev) => ({
      ...prev,
      lat: pickedCoords.lat.toFixed(6),
      lng: pickedCoords.lng.toFixed(6),
      coordinateSource: pickedCoords.source,
      accuracyMeters:
        pickedCoords.accuracy !== undefined ? pickedCoords.accuracy : prev.accuracyMeters,
    }));
    setFormError(null);
  }, [pickedCoords]);

  // Load photo URLs (from bundledUrl, IndexedDB cache, or Firestore photo doc)
  useEffect(() => {
    let active = true;
    const loadPhotos = async () => {
      const next: Record<string, string> = {};
      for (const p of values.photos) {
        if (photoUrls[p.id]) {
          next[p.id] = photoUrls[p.id];
          continue;
        }
        try {
          const url = await getPhotoBlob(mode, ownerId, p.id, p.bundledUrl);
          if (url && active) {
            next[p.id] = url;
          }
        } catch {
          // leave missing slot handled gracefully by fallback UI
        }
      }
      if (active) {
        setPhotoUrls((prev) => ({ ...prev, ...next }));
      }
    };
    if (values.photos.length > 0) {
      loadPhotos();
    }
    return () => {
      active = false;
    };
  }, [values.photos, mode, ownerId]);

  const parsedLat = Number.parseFloat(values.lat);
  const parsedLng = Number.parseFloat(values.lng);
  const hasValidCoords = values.lat.trim() !== '' && values.lng.trim() !== '' && isValidLatLng(parsedLat, parsedLng);

  const handleCategoryChange = (catId: string) => {
    const cat = categories.find((c) => c.id === catId);
    setValues((prev) => ({
      ...prev,
      categoryId: catId,
      color: cat ? cat.color : prev.color,
    }));
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setFormError('GPS geolocation is not available in this browser.');
      return;
    }
    setLocatingGps(true);
    setFormError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        setValues((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
          coordinateSource: 'gps',
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
        }));
        onStatusToast(
          `Captured GPS position (±${Math.round(pos.coords.accuracy || 0)} m).`,
          'success',
        );
      },
      (err) => {
        setLocatingGps(false);
        setFormError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enable browser location access or enter coordinates manually.'
            : 'Unable to read GPS location. Try clicking Choose on map instead.',
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  };

  const handleUploadPhotos = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = FIELD_LIMITS.MAX_PHOTOS_PER_LOCATION - values.photos.length;
    if (remaining <= 0) {
      setFormError('Maximum of 3 photos per location.');
      return;
    }

    const toProcess = files.slice(0, remaining);
    setUploadingPhoto(true);
    setFormError(null);
    try {
      const addedMeta: LocationPhotoMeta[] = [];
      const addedUrls: Record<string, string> = {};

      for (const file of toProcess) {
        const compressed = await compressImageFile(file);
        const photoId = generateSafeId('photo');
        const createdAt = new Date().toISOString();
        await savePhotoBlob(mode, ownerId, {
          id: photoId,
          ownerId,
          mapId,
          locationId: draftId,
          dataUrl: compressed.dataUrl,
          contentType: compressed.contentType,
          sizeBytes: compressed.sizeBytes,
          caption: '',
          createdAt,
        });
        addedMeta.push({
          id: photoId,
          caption: '',
          capturedAt: createdAt,
          contentType: compressed.contentType,
          sizeBytes: compressed.sizeBytes,
          width: compressed.width,
          height: compressed.height,
        });
        addedUrls[photoId] = compressed.dataUrl;
      }

      setPhotoUrls((prev) => ({ ...prev, ...addedUrls }));
      setValues((prev) => ({
        ...prev,
        photos: [...prev.photos, ...addedMeta].slice(0, FIELD_LIMITS.MAX_PHOTOS_PER_LOCATION),
      }));
      onStatusToast(
        `Attached ${addedMeta.length} ${addedMeta.length === 1 ? 'photo' : 'photos'}. Remember to save.`,
        'success',
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleReplacePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = replacingPhotoId;
    setReplacingPhotoId(null);
    if (!file || !targetId) return;

    setUploadingPhoto(true);
    setFormError(null);
    try {
      const compressed = await compressImageFile(file);
      const newPhotoId = generateSafeId('photo');
      const createdAt = new Date().toISOString();
      await savePhotoBlob(mode, ownerId, {
        id: newPhotoId,
        ownerId,
        mapId,
        locationId: draftId,
        dataUrl: compressed.dataUrl,
        contentType: compressed.contentType,
        sizeBytes: compressed.sizeBytes,
        caption: values.photos.find((p) => p.id === targetId)?.caption || '',
        createdAt,
      });

      const oldMeta = values.photos.find((p) => p.id === targetId);
      if (oldMeta && !oldMeta.bundledUrl) {
        deletePhotoBlob(mode, ownerId, oldMeta.id).catch(() => {});
      }

      setPhotoUrls((prev) => ({ ...prev, [newPhotoId]: compressed.dataUrl }));
      setValues((prev) => ({
        ...prev,
        photos: prev.photos.map((p) =>
          p.id === targetId
            ? {
                id: newPhotoId,
                caption: p.caption,
                capturedAt: createdAt,
                contentType: compressed.contentType,
                sizeBytes: compressed.sizeBytes,
                width: compressed.width,
                height: compressed.height,
              }
            : p,
        ),
      }));
      onStatusToast('Photo replaced. Remember to save.', 'success');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not replace photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    const meta = values.photos.find((p) => p.id === photoId);
    setValues((prev) => ({
      ...prev,
      photos: prev.photos.filter((p) => p.id !== photoId),
    }));
    if (meta && !meta.bundledUrl && isNew) {
      deletePhotoBlob(mode, ownerId, photoId).catch(() => {});
    }
  };

  const handleSubmit = async (addAnother: boolean) => {
    setFormError(null);
    if (!values.name.trim()) {
      setFormError('Location name is required.');
      return;
    }
    if (!hasValidCoords) {
      setFormError('Enter valid WGS84 decimal coordinates (latitude -90 to 90, longitude -180 to 180).');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          ...values,
          name: values.name.trim().slice(0, FIELD_LIMITS.NAME_MAX),
          lat: parsedLat.toFixed(6),
          lng: parsedLng.toFixed(6),
        },
        addAnother,
        draftId,
      );

      if (addAnother) {
        const keepCat = values.categoryId;
        const keepStaff = values.responsibleStaff;
        const keepVillage = values.village;
        const keepCommune = values.commune;
        const keepDistrict = values.district;
        const keepProvince = values.province;
        const catObj = categories.find((c) => c.id === keepCat) || categories[0];

        setDraftId(generateSafeId('loc'));
        setValues({
          name: '',
          categoryId: keepCat,
          color: catObj.color,
          lat: '',
          lng: '',
          coordinateSource: 'manual',
          accuracyMeters: null,
          village: keepVillage,
          commune: keepCommune,
          district: keepDistrict,
          province: keepProvince,
          placeDescription: '',
          status: 'Unverified',
          notes: '',
          surveyDate: new Date().toISOString().slice(0, 10),
          responsibleStaff: keepStaff,
          photos: [],
        });
        window.setTimeout(() => nameInputRef.current?.focus(), 60);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save location.');
    } finally {
      setSaving(false);
    }
  };

  const currentCat = categories.find((c) => c.id === values.categoryId);

  return (
    <>
      <aside
        aria-label={isNew ? 'Add location' : 'Edit location'}
        className="w-full lg:w-[400px] xl:w-[420px] h-full bg-white border-l border-slate-200 flex flex-col shrink-0 z-20"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {isNew ? 'New location' : values.name || 'Edit location'}
            </h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {currentCat?.name || 'Uncategorized'}
              {!isNew && editingLocation ? ` · v${editingLocation.version}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location editor"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable form body */}
        <div className="flex-1 overflow-y-auto atlas-scroll px-5 py-4 space-y-5">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
            >
              {formError}
            </div>
          )}

          {/* Location Name */}
          <div>
            <label htmlFor="pin-name" className="block text-xs font-medium text-slate-700 mb-1.5">
              Location name
            </label>
            <input
              ref={nameInputRef}
              id="pin-name"
              type="text"
              maxLength={FIELD_LIMITS.NAME_MAX}
              value={values.name}
              onChange={(e) => setValues((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Sre Kor Afridev Well #2"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-atlas-600/20 focus:border-atlas-600"
            />
          </div>

          {/* Coordinates */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700">
                WGS84 coordinates
              </span>
              <span className="text-[11px] text-slate-500">
                {COORDINATE_SOURCE_LABELS[values.coordinateSource]}
                {values.accuracyMeters !== null ? ` · ±${values.accuracyMeters} m` : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="pin-lat" className="block text-[11px] text-slate-500 mb-1">
                  Latitude
                </label>
                <input
                  id="pin-lat"
                  type="number"
                  step="any"
                  value={values.lat}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      lat: e.target.value,
                      coordinateSource: 'manual',
                    }))
                  }
                  placeholder="13.525900"
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-atlas-600/20 focus:border-atlas-600"
                />
              </div>
              <div>
                <label htmlFor="pin-lng" className="block text-[11px] text-slate-500 mb-1">
                  Longitude
                </label>
                <input
                  id="pin-lng"
                  type="number"
                  step="any"
                  value={values.lng}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      lng: e.target.value,
                      coordinateSource: 'manual',
                    }))
                  }
                  placeholder="105.968300"
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-atlas-600/20 focus:border-atlas-600"
                />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRequestPickOnMap}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  isPickingOnMap
                    ? 'bg-atlas-600 border-atlas-600 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {isPickingOnMap ? 'Click on map…' : 'Choose on map'}
              </button>

              <button
                type="button"
                onClick={handleCaptureGps}
                disabled={locatingGps}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {locatingGps ? 'Reading GPS…' : 'Use GPS'}
              </button>

              {hasValidCoords && (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${parsedLat.toFixed(6)},${parsedLng.toFixed(6)}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-atlas-700 hover:text-atlas-800 underline underline-offset-2"
                >
                  Open in Google Maps
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Category & Color */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <label htmlFor="pin-category" className="block text-xs font-medium text-slate-700 mb-1.5">
                Category
              </label>
              <div className="relative">
                <select
                  id="pin-category"
                  value={values.categoryId}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-atlas-600/20 focus:border-atlas-600"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                Pin color
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {PIN_COLOR_PALETTE.map((swatch) => {
                  const active = values.color.toUpperCase() === swatch.hex.toUpperCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setValues((prev) => ({ ...prev, color: swatch.hex }))}
                      aria-label={`Set pin color to ${swatch.name}`}
                      title={swatch.name}
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                        active ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {active && (
                        <CategoryIcon
                          icon={currentCat?.icon || 'map-pin'}
                          className="w-3.5 h-3.5 text-white"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Verification Status */}
          <div className="pt-4 border-t border-slate-100">
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Verification status
            </span>
            <div
              role="group"
              aria-label="Verification status"
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {VERIFICATION_STATUSES.map((st) => {
                const active = values.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setValues((prev) => ({ ...prev, status: st }))}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? st === 'Verified'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : st === 'Needs follow-up'
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'Needs follow-up' ? 'Follow-up' : st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Photos (up to 3) */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700">
                Photos ({values.photos.length}/3)
              </span>
              {values.photos.length < FIELD_LIMITS.MAX_PHOTOS_PER_LOCATION && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-atlas-700 hover:text-atlas-800 disabled:opacity-60 cursor-pointer"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  Add photo
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleUploadPhotos}
              className="sr-only"
              aria-label="Upload photos"
            />
            <input
              ref={replaceInputRef}
              type="file"
              accept="image/*"
              onChange={handleReplacePhoto}
              className="sr-only"
              aria-label="Replace photo"
            />

            {values.photos.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-5 px-4 border border-dashed border-slate-300 hover:border-atlas-600 rounded-lg bg-slate-50 hover:bg-atlas-50/40 text-center transition-colors cursor-pointer"
              >
                <ImagePlus className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
                <span className="block text-xs font-medium text-slate-700">
                  Upload up to 3 site photos
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  Automatically compressed for fast sync and backups
                </span>
              </button>
            ) : (
              <div className="space-y-3">
                {values.photos.map((photo, idx) => {
                  const src = photo.bundledUrl || photoUrls[photo.id];
                  return (
                    <div
                      key={photo.id}
                      className="flex gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/60"
                    >
                      <button
                        type="button"
                        onClick={() => src && setLightboxUrl({ url: src, caption: photo.caption })}
                        aria-label={`View photo ${idx + 1}`}
                        className="w-20 h-16 rounded-md overflow-hidden bg-slate-200 shrink-0 cursor-pointer"
                      >
                        {src ? (
                          <img
                            src={src}
                            alt={photo.caption || `Site photo ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400 text-[10px]">
                            Loading
                          </div>
                        )}
                      </button>

                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <input
                          type="text"
                          value={photo.caption}
                          maxLength={FIELD_LIMITS.CAPTION_MAX}
                          onChange={(e) =>
                            setValues((prev) => ({
                              ...prev,
                              photos: prev.photos.map((p) =>
                                p.id === photo.id ? { ...p, caption: e.target.value } : p,
                              ),
                            }))
                          }
                          placeholder="Add photo description…"
                          aria-label={`Caption for photo ${idx + 1}`}
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-atlas-600"
                        />
                        <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums">
                            {formatBytes(photo.sizeBytes)}
                          </span>
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReplacingPhotoId(photo.id);
                                replaceInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(photo.id)}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Administrative Area */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <span className="block text-xs font-medium text-slate-700">
              Administrative area
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="pin-village" className="block text-[11px] text-slate-500 mb-1">
                  Village
                </label>
                <input
                  id="pin-village"
                  type="text"
                  maxLength={FIELD_LIMITS.ADMIN_FIELD_MAX}
                  value={values.village}
                  onChange={(e) => setValues((prev) => ({ ...prev, village: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
              <div>
                <label htmlFor="pin-commune" className="block text-[11px] text-slate-500 mb-1">
                  Commune
                </label>
                <input
                  id="pin-commune"
                  type="text"
                  maxLength={FIELD_LIMITS.ADMIN_FIELD_MAX}
                  value={values.commune}
                  onChange={(e) => setValues((prev) => ({ ...prev, commune: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
              <div>
                <label htmlFor="pin-district" className="block text-[11px] text-slate-500 mb-1">
                  District
                </label>
                <input
                  id="pin-district"
                  type="text"
                  maxLength={FIELD_LIMITS.ADMIN_FIELD_MAX}
                  value={values.district}
                  onChange={(e) => setValues((prev) => ({ ...prev, district: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
              <div>
                <label htmlFor="pin-province" className="block text-[11px] text-slate-500 mb-1">
                  Province
                </label>
                <input
                  id="pin-province"
                  type="text"
                  maxLength={FIELD_LIMITS.ADMIN_FIELD_MAX}
                  value={values.province}
                  onChange={(e) => setValues((prev) => ({ ...prev, province: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
            </div>
            <div>
              <label htmlFor="pin-place" className="block text-[11px] text-slate-500 mb-1">
                Place description / landmark
              </label>
              <input
                id="pin-place"
                type="text"
                maxLength={FIELD_LIMITS.PLACE_MAX}
                value={values.placeDescription}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, placeDescription: e.target.value }))
                }
                placeholder="Near pagoda lane, north side of school…"
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
              />
            </div>
          </div>

          {/* Monitoring Details */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="pin-date" className="block text-[11px] text-slate-500 mb-1">
                  Survey date
                </label>
                <input
                  id="pin-date"
                  type="date"
                  value={values.surveyDate}
                  onChange={(e) => setValues((prev) => ({ ...prev, surveyDate: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
              <div>
                <label htmlFor="pin-staff" className="block text-[11px] text-slate-500 mb-1">
                  Responsible staff
                </label>
                <input
                  id="pin-staff"
                  type="text"
                  maxLength={FIELD_LIMITS.STAFF_MAX}
                  value={values.responsibleStaff}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, responsibleStaff: e.target.value }))
                  }
                  placeholder="Field surveyor"
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-atlas-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pin-notes" className="block text-[11px] text-slate-500 mb-1">
                Field notes &amp; observations
              </label>
              <textarea
                id="pin-notes"
                rows={4}
                maxLength={FIELD_LIMITS.NOTES_MAX}
                value={values.notes}
                onChange={(e) => setValues((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Water quality observations, pump condition, household needs, follow-up actions…"
                className="w-full px-3 py-2 text-xs leading-relaxed text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-atlas-600/20 focus:border-atlas-600 resize-y"
              />
            </div>
          </div>

          {/* Audit metadata */}
          {!isNew && editingLocation && (
            <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
              <div>
                Created {new Date(editingLocation.createdAt).toLocaleDateString()} ·{' '}
                {editingLocation.createdBy || 'Unknown'}
              </div>
              <div>
                Updated {new Date(editingLocation.updatedAt).toLocaleString()} ·{' '}
                {editingLocation.updatedBy || 'Unknown'}
              </div>
            </div>
          )}
        </div>

        {/* Sticky action bar */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-col gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || uploadingPhoto}
              onClick={() => handleSubmit(false)}
              className="flex-1 px-4 py-2 text-xs font-semibold text-white bg-atlas-600 hover:bg-atlas-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save location'}
            </button>
            <button
              type="button"
              disabled={saving || uploadingPhoto}
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save + add another
            </button>
          </div>
          {!isNew && editingLocation && (
            <button
              type="button"
              onClick={() => onTrash(editingLocation)}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-red-700 hover:text-red-800 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Move to Trash
            </button>
          )}
        </div>
      </aside>

      {/* Fullscreen Photo Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[1200] bg-slate-950/88 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-700 shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-white">
              <span className="text-xs truncate">
                {lightboxUrl.caption || 'Field photo'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                aria-label="Close photo viewer"
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxUrl.url}
              alt={lightboxUrl.caption || 'Field location photo'}
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-black"
            />
          </div>
        </div>
      )}
    </>
  );
}
