import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Crosshair,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  Plus,
} from 'lucide-react';
import {
  AppearancePrefs,
  BasemapLayer,
  CategoryDefinition,
  CategoryIconKey,
  CustomFieldValues,
  InteractionToolMode,
  LocationRecord,
  MapLayer,
  VectorFeature,
} from '../types/atlas';
import { resolveFeatureStyle } from '../utils/dynamicSchema';
import { formatCoord } from '../utils/geoParsers';
import { haversineDistanceMeters } from '../utils/geometryMath';
import { getLayerVisualRanks } from '../utils/layerOps';
import {
  computeClusters,
  getClusterRadius,
  getPinPixelSize,
  shouldUseFastCanvasMarkers,
} from '../utils/mapClusters';
import { isDarkBasemap } from '../utils/pinLabelStyle';
import {
  createClusterSvgMarkup,
  createPinSvgMarkup,
} from './CategoryIcon';
import { ContextMenuState } from './RightClickMenu';

interface MapCanvasProps {
  locations: LocationRecord[];
  vectorFeatures: VectorFeature[];
  categories: CategoryDefinition[];
  layers: MapLayer[];
  featureLayerMap: Record<string, string>;
  featureCustomFields: Record<string, CustomFieldValues>;
  featureIcons?: Record<string, CategoryIconKey>;
  selectedLocationId: string | null;
  selectedVectorId: string | null;
  appearance: AppearancePrefs;
  onBasemapChange: (layer: BasemapLayer) => void;
  onIconScaleChange?: (nextScale: number) => void;
  onClusterEnabledChange?: (clusterEnabled: boolean) => void;
  toolMode: InteractionToolMode;
  draftCoords: [number, number][];
  draftColor: string;
  onMapClickCoordinates: (lat: number, lng: number) => void;
  onSelectLocation: (locationId: string, anchor: { x: number; y: number }) => void;
  onSelectVector: (vectorId: string, anchor: { x: number; y: number }) => void;
  onClearSelection: () => void;
  onMoveLocation: (locationId: string, lat: number, lng: number) => void;
  onMoveVectorVertex: (vectorId: string, index: number, lat: number, lng: number) => void;
  onContextMenu: (state: ContextMenuState) => void;
  fitRequestKey: number;
  focusTarget: { lat: number; lng: number; zoom?: number; key: number } | null;
  onGpsLocated?: (lat: number, lng: number, accuracy: number) => void;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const DEFAULT_CENTER: [number, number] = [20, 0];
const DEFAULT_ZOOM = 2;

const BASEMAP_OPTIONS: { id: BasemapLayer; label: string }[] = [
  { id: 'street', label: 'Street' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'hybrid', label: 'Hybrid' },
];

function dashArrayFor(dash: 'solid' | 'dashed' | 'dotted'): string | undefined {
  if (dash === 'dashed') return '8 6';
  if (dash === 'dotted') return '2 6';
  return undefined;
}

export function MapCanvas({
  locations,
  vectorFeatures,
  categories,
  layers,
  featureLayerMap,
  featureCustomFields,
  featureIcons,
  selectedLocationId,
  selectedVectorId,
  appearance,
  onBasemapChange,
  onIconScaleChange,
  onClusterEnabledChange,
  toolMode,
  draftCoords,
  draftColor,
  onMapClickCoordinates,
  onSelectLocation,
  onSelectVector,
  onClearSelection,
  onMoveLocation,
  onMoveVectorVertex,
  onContextMenu,
  fitRequestKey,
  focusTarget,
  onGpsLocated,
  onStatusToast,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<{
    street: L.TileLayer;
    satellite: L.TileLayer;
    hybridLabels: L.TileLayer;
    terrain: L.TileLayer;
  } | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const vectorsLayerRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);
  const vertexLayerRef = useRef<L.LayerGroup | null>(null);
  const gpsLayerRef = useRef<L.LayerGroup | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const didInitialFitRef = useRef(false);

  const toolModeRef = useRef(toolMode);
  const onMapClickRef = useRef(onMapClickCoordinates);
  const onSelectLocRef = useRef(onSelectLocation);
  const onSelectVecRef = useRef(onSelectVector);
  const onClearRef = useRef(onClearSelection);
  const onMoveLocRef = useRef(onMoveLocation);
  const onMoveVertexRef = useRef(onMoveVectorVertex);
  const onContextRef = useRef(onContextMenu);

  toolModeRef.current = toolMode;
  onMapClickRef.current = onMapClickCoordinates;
  onSelectLocRef.current = onSelectLocation;
  onSelectVecRef.current = onSelectVector;
  onClearRef.current = onClearSelection;
  onMoveLocRef.current = onMoveLocation;
  onMoveVertexRef.current = onMoveVectorVertex;
  onContextRef.current = onContextMenu;

  const coordsRef = useRef<HTMLSpanElement | null>(null);
  const currentZoomRef = useRef(DEFAULT_ZOOM);
  const visibleCountRef = useRef(0);
  const [basemapMenuOpen, setBasemapMenuOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(DEFAULT_ZOOM);
  const [viewportTick, setViewportTick] = useState(0);
  const [cullTick, setCullTick] = useState(0);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const layerById = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  const layerRanks = useMemo(() => getLayerVisualRanks(layers), [layers]);

  const isLayerHidden = (layerId: string | undefined | null): boolean => {
    if (!layerId) return false;
    const layer = layerById.get(layerId);
    if (!layer) return false;
    if (!layer.visible) return true;
    if (layer.parentId) return isLayerHidden(layer.parentId);
    return false;
  };

  const isLayerLocked = (layerId: string | undefined | null): boolean => {
    if (!layerId) return false;
    const layer = layerById.get(layerId);
    if (!layer) return false;
    if (layer.locked) return true;
    if (layer.parentId) return isLayerLocked(layer.parentId);
    return false;
  };

  const visibleLocations = useMemo(
    () => locations.filter((loc) => !isLayerHidden(featureLayerMap[loc.id])),
    [locations, layers, featureLayerMap],
  );
  // Stable per-layer numbering for the "Sequence of numbers" style.  The
  // sequence is calculated from the full loaded layer, not the viewport, so
  // a marker does not change number while a user pans or zooms the map.
  const sequenceByLocationId = useMemo(() => {
    const next = new Map<string, number>();
    const grouped = new Map<string, LocationRecord[]>();
    locations.forEach((loc) => {
      const layerId = featureLayerMap[loc.id];
      if (layerId && layerById.get(layerId)?.style?.mode === 'sequence') {
        const members = grouped.get(layerId) || [];
        members.push(loc);
        grouped.set(layerId, members);
      }
    });
    grouped.forEach((members) => {
      members
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
        )
        .forEach((loc, index) => next.set(loc.id, index + 1));
    });
    return next;
  }, [locations, featureLayerMap, layerById]);
  visibleCountRef.current = visibleLocations.length;

  // Higher rank (further down in layer list) draws first so rank 0 sits visually on top
  const visibleVectors = useMemo(() => {
    const filtered = vectorFeatures.filter((vec) => !isLayerHidden(vec.layerId));
    return [...filtered].sort((a, b) => {
      const ra = a.layerId ? (layerRanks.get(a.layerId) ?? 9999) : 10000;
      const rb = b.layerId ? (layerRanks.get(b.layerId) ?? 9999) : 10000;
      return rb - ra;
    });
  }, [vectorFeatures, layers, layerRanks]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: true,
      doubleClickZoom: true,
    });

    const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      updateWhenZooming: false,
      keepBuffer: 2,
      attribution: '&copy; OpenStreetMap',
    });

    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 20,
        maxNativeZoom: 18,
        updateWhenZooming: false,
        keepBuffer: 2,
        attribution: 'Imagery &copy; Esri',
      },
    );

    const hybridLabels = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 20,
        maxNativeZoom: 18,
        updateWhenZooming: false,
        keepBuffer: 2,
        pane: 'overlayPane',
      },
    );

    const terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      updateWhenZooming: false,
      keepBuffer: 2,
      attribution: '&copy; OpenTopoMap',
    });

    street.addTo(map);
    const canvasRenderer = L.canvas({ padding: 0.5 });
    canvasRendererRef.current = canvasRenderer;
    const vectorsGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);
    const vertexGroup = L.layerGroup().addTo(map);
    const draftGroup = L.layerGroup().addTo(map);
    const gpsGroup = L.layerGroup().addTo(map);

    // Update cursor readout directly via rAF + DOM ref to avoid 60fps React re-renders
    let rafCoords: number | null = null;
    let pendingCoordsText: string | null = null;
    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      pendingCoordsText = `${formatCoord(e.latlng.lat)}, ${formatCoord(e.latlng.lng)}`;
      if (rafCoords === null) {
        rafCoords = window.requestAnimationFrame(() => {
          rafCoords = null;
          if (coordsRef.current && pendingCoordsText !== null) {
            coordsRef.current.textContent = pendingCoordsText;
          }
        });
      }
    });
    map.on('mouseout', () => {
      pendingCoordsText = null;
      if (coordsRef.current) {
        coordsRef.current.textContent = `Z${currentZoomRef.current}`;
      }
    });
    map.on('zoomend', () => {
      const z = map.getZoom();
      currentZoomRef.current = z;
      setCurrentZoom(z);
      setViewportTick((t) => t + 1);
      if (visibleCountRef.current > 250) {
        setCullTick((t) => t + 1);
      }
    });
    map.on('moveend', () => {
      setViewportTick((t) => t + 1);
      if (visibleCountRef.current > 250) {
        setCullTick((t) => t + 1);
      }
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const mode = toolModeRef.current;
      if (mode === 'select' || mode === 'edit_mode') {
        onClearRef.current();
      } else {
        onMapClickRef.current(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6)),
        );
      }
    });

    map.on('contextmenu', (e: L.LeafletMouseEvent) => {
      e.originalEvent.preventDefault();
      onContextRef.current({
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    });

    // Long-press touch context menu
    let pressTimer: number | null = null;
    const container = map.getContainer();
    const onTouchStart = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      const touch = ev.touches[0];
      pressTimer = window.setTimeout(() => {
        const rect = container.getBoundingClientRect();
        const pt = L.point(touch.clientX - rect.left, touch.clientY - rect.top);
        const ll = map.containerPointToLatLng(pt);
        onContextRef.current({
          x: touch.clientX,
          y: touch.clientY,
          lat: Number(ll.lat.toFixed(6)),
          lng: Number(ll.lng.toFixed(6)),
        });
      }, 550);
    };
    const clearTouch = () => {
      if (pressTimer !== null) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
    };
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', clearTouch, { passive: true });
    container.addEventListener('touchend', clearTouch, { passive: true });

    mapRef.current = map;
    baseLayersRef.current = { street, satellite, hybridLabels, terrain };
    vectorsLayerRef.current = vectorsGroup;
    markersLayerRef.current = markersGroup;
    vertexLayerRef.current = vertexGroup;
    draftLayerRef.current = draftGroup;
    gpsLayerRef.current = gpsGroup;

    const resizeTimer = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);
    let rafResize: number | null = null;
    const resizeObserver = new ResizeObserver(() => {
      if (rafResize !== null) return;
      rafResize = window.requestAnimationFrame(() => {
        rafResize = null;
        map.invalidateSize({ animate: false });
      });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      window.clearTimeout(resizeTimer);
      if (rafCoords !== null) window.cancelAnimationFrame(rafCoords);
      if (rafResize !== null) window.cancelAnimationFrame(rafResize);
      clearTouch();
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', clearTouch);
      container.removeEventListener('touchend', clearTouch);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      canvasRendererRef.current = null;
    };
  }, []);

  // Switch between all 6 basemaps while preserving position & features
  useEffect(() => {
    const map = mapRef.current;
    const layersObj = baseLayersRef.current;
    if (!map || !layersObj) return;
    const { street, satellite, hybridLabels, terrain } = layersObj;
    const tilePane = map.getPane('tilePane');

    [street, satellite, hybridLabels, terrain].forEach((tl) => {
      if (map.hasLayer(tl)) map.removeLayer(tl);
    });

    if (tilePane) tilePane.style.filter = '';

    if (appearance.basemap === 'satellite') {
      satellite.addTo(map);
    } else if (appearance.basemap === 'hybrid') {
      satellite.addTo(map);
      hybridLabels.addTo(map);
    } else if (appearance.basemap === 'terrain') {
      terrain.addTo(map);
    } else if (appearance.basemap === 'light') {
      street.addTo(map);
      if (tilePane) tilePane.style.filter = 'grayscale(0.75) brightness(1.06) contrast(0.95)';
    } else if (appearance.basemap === 'dark') {
      street.addTo(map);
      if (tilePane) {
        tilePane.style.filter =
          'invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.92) saturate(0.7)';
      }
    } else {
      street.addTo(map);
    }
  }, [appearance.basemap]);

  // Toggle cursor feedback based on interaction mode
  useEffect(() => {
    const container = mapRef.current?.getContainer();
    if (!container) return;
    const drawing =
      toolMode !== 'select' && toolMode !== 'edit_mode';
    container.classList.toggle('drop-pin-cursor', drawing);
  }, [toolMode]);

  // Render vector shapes (lines, routes, polygons, circles) + edit vertex handles
  useEffect(() => {
    const map = mapRef.current;
    const vecGroup = vectorsLayerRef.current;
    const vtxGroup = vertexLayerRef.current;
    if (!map || !vecGroup || !vtxGroup) return;

    vecGroup.clearLayers();
    vtxGroup.clearLayers();

    visibleVectors.forEach((vec) => {
      const layerStyle = vec.layerId ? layerById.get(vec.layerId)?.style : undefined;
      const strokeDash = layerStyle?.strokeDash || vec.strokeDash;
      const strokeWidth = vec.id === selectedVectorId ? (vec.strokeWidth || 3) + 2 : vec.strokeWidth || 3;
      const locked = isLayerLocked(vec.layerId);
      const styleOpts: L.PolylineOptions = {
        color: vec.color,
        weight: strokeWidth,
        opacity: vec.opacity ?? 0.9,
        dashArray: dashArrayFor(strokeDash),
      };

      let shape: L.Layer | null = null;
      if ((vec.type === 'line' || vec.type === 'route') && vec.coordinates.length >= 2) {
        shape = L.polyline(vec.coordinates, styleOpts);
      } else if (vec.type === 'polygon' && vec.coordinates.length >= 3) {
        shape = L.polygon(vec.coordinates, {
          ...styleOpts,
          fillColor: vec.fillColor || vec.color,
          fillOpacity: vec.fillOpacity ?? 0.2,
        });
      } else if (vec.type === 'circle' && vec.coordinates.length >= 1 && vec.radiusMeters) {
        shape = L.circle(vec.coordinates[0], {
          ...styleOpts,
          radius: vec.radiusMeters,
          fillColor: vec.fillColor || vec.color,
          fillOpacity: vec.fillOpacity ?? 0.2,
        });
      }

      if (!shape) return;

      if (appearance.showHoverTooltips && 'bindTooltip' in shape) {
        (shape as L.Path).bindTooltip(vec.name, { sticky: true });
      }

      shape.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        const pt = map.latLngToContainerPoint(e.latlng);
        onSelectVecRef.current(vec.id, { x: pt.x, y: pt.y });
      });

      shape.on('contextmenu', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent.preventDefault();
        onContextRef.current({
          x: e.originalEvent.clientX,
          y: e.originalEvent.clientY,
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
          vectorId: vec.id,
          featureName: vec.name,
          locked,
        });
      });

      shape.addTo(vecGroup);

      // Show draggable vertex handles ONLY in edit_mode when unlocked
      if (toolMode === 'edit_mode' && !locked && (vec.id === selectedVectorId || selectedVectorId === null)) {
        const coordsToEdit = vec.type === 'circle' ? vec.coordinates.slice(0, 1) : vec.coordinates;
        coordsToEdit.forEach((coord, idx) => {
          const handle = L.marker(coord, {
            draggable: true,
            zIndexOffset: 700,
            icon: L.divIcon({
              className: 'fieldatlas-pin-wrapper',
              html: '<div class="fieldatlas-vertex-handle"></div>',
              iconSize: [12, 12],
              iconAnchor: [6, 6],
            }),
          });
          handle.on('dragend', () => {
            const next = handle.getLatLng();
            onMoveVertexRef.current(
              vec.id,
              idx,
              Number(next.lat.toFixed(6)),
              Number(next.lng.toFixed(6)),
            );
          });
          handle.addTo(vtxGroup);
        });
      }
    });
  }, [visibleVectors, selectedVectorId, toolMode, layerById, appearance.showHoverTooltips]);

  // Render active drawing / measurement draft overlay
  useEffect(() => {
    const group = draftLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (draftCoords.length === 0) return;

    draftCoords.forEach((coord) => {
      L.circleMarker(coord, {
        radius: 5,
        color: '#FFFFFF',
        weight: 2,
        fillColor: draftColor,
        fillOpacity: 1,
      }).addTo(group);
    });

    if (toolMode === 'draw_circle' && draftCoords.length >= 2) {
      const r = haversineDistanceMeters(
        draftCoords[0][0],
        draftCoords[0][1],
        draftCoords[1][0],
        draftCoords[1][1],
      );
      L.circle(draftCoords[0], {
        radius: r,
        color: draftColor,
        weight: 2.5,
        dashArray: '6 5',
        fillColor: draftColor,
        fillOpacity: 0.16,
      }).addTo(group);
    } else if (
      (toolMode === 'draw_polygon' || toolMode === 'measure_area') &&
      draftCoords.length >= 3
    ) {
      L.polygon(draftCoords, {
        color: draftColor,
        weight: 2.5,
        dashArray: '6 5',
        fillColor: draftColor,
        fillOpacity: 0.18,
      }).addTo(group);
    } else if (draftCoords.length >= 2) {
      L.polyline(draftCoords, {
        color: draftColor,
        weight: 2.5,
        dashArray: '6 5',
      }).addTo(group);
    }
  }, [draftCoords, draftColor, toolMode]);

  // Render zoom-scaled pin markers and tight clustering
  useEffect(() => {
    const group = markersLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    if (!didInitialFitRef.current && (visibleLocations.length > 0 || visibleVectors.length > 0)) {
      didInitialFitRef.current = true;
      const pts: [number, number][] = [
        ...visibleLocations.map((l) => [l.lat, l.lng] as [number, number]),
        ...visibleVectors.flatMap((v) => v.coordinates),
      ];
      if (pts.length > 0) {
        const bounds = L.latLngBounds(pts);
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [70, 70], maxZoom: 15 });
        }
      }
    }

    const effectiveZoom = map.getZoom();
    // Viewport culling keeps pan/zoom smooth on datasets with thousands of markers
    const cullBounds = visibleLocations.length > 250 ? map.getBounds().pad(0.45) : null;
    const renderLocations = cullBounds
      ? visibleLocations.filter(
          (l) => l.id === selectedLocationId || cullBounds.contains([l.lat, l.lng]),
        )
      : visibleLocations;

    const clusterRadius = appearance.clusterEnabled ? getClusterRadius(effectiveZoom) : 0;
    const clusters = computeClusters(
      renderLocations,
      (lat, lng) => {
        const pt = map.project([lat, lng], effectiveZoom);
        return { x: pt.x, y: pt.y };
      },
      clusterRadius,
      selectedLocationId,
    );

    let singleMarkerCount = 0;
    for (let i = 0; i < clusters.length; i += 1) {
      if (!clusters[i].isCluster) singleMarkerCount += 1;
    }
    const useFastCanvas = shouldUseFastCanvasMarkers(singleMarkerCount);
    const canvasRenderer = canvasRendererRef.current ?? undefined;

    clusters.forEach((cluster) => {
      if (cluster.isCluster) {
        const count = cluster.items.length;
        const firstColor = cluster.items[0].color;
        const allSame = cluster.items.every((item) => item.color === firstColor);
        const badgeColor = allSame ? firstColor : '#0F766E';
        const baseSize = Math.max(22, Math.min(34, getPinPixelSize(effectiveZoom) + 7));
        const label = count > 999 ? '999+' : String(count);
        const extraWidth = label.length >= 3 ? (label.length - 1) * 5 : label.length === 2 ? 4 : 0;
        const width = baseSize + extraWidth;

        const marker = L.marker([cluster.lat, cluster.lng], {
          icon: L.divIcon({
            className: 'fieldatlas-pin-wrapper',
            html: createClusterSvgMarkup(count, badgeColor, baseSize),
            iconSize: [width, baseSize],
            iconAnchor: [width / 2, baseSize / 2],
          }),
          zIndexOffset: 200 + Math.min(count, 200),
          title: `${count} locations`,
        });

        marker.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          const bounds = L.latLngBounds(
            cluster.items.map((l) => [l.lat, l.lng] as [number, number]),
          );
          if (map.getZoom() < 18 && bounds.getNorthEast().distanceTo(bounds.getSouthWest()) >= 15) {
            map.fitBounds(bounds, {
              padding: [70, 70],
              maxZoom: Math.min(map.getZoom() + 3, 18),
            });
          } else {
            const first = cluster.items[0];
            const pt = map.latLngToContainerPoint([first.lat, first.lng]);
            onSelectLocRef.current(first.id, { x: pt.x, y: pt.y });
          }
        });

        marker.addTo(group);
        return;
      }

      const loc = cluster.items[0];
      const cat = categoryById.get(loc.categoryId);
      const layerId = featureLayerMap[loc.id];
      const layer = layerId ? layerById.get(layerId) : undefined;
      const locked = isLayerLocked(layerId);
      const isSelected = loc.id === selectedLocationId;
      const customVals = featureCustomFields[loc.id] || {};
      const baseSize = getPinPixelSize(effectiveZoom, false);
      const resolved = resolveFeatureStyle(
        {
          color: loc.color,
          icon: featureIcons?.[loc.id] || cat?.icon || 'map-pin',
          size: 30,
          opacity: 1,
        },
        layer?.style,
        { ...customVals, status: loc.status, name: loc.name },
      );

      // Keep every layer's icons zoom-responsive; custom layer size acts as a relative scale around 30px
      const layerScale = resolved.size / 30;
      const iconZoomScale = appearance.iconScale ?? 1;
      const rawSize = baseSize * layerScale * iconZoomScale;
      const sizePx = Math.max(9, Math.min(54, Math.round(isSelected ? rawSize + 4 : rawSize)));

      // High-density Spread fast path: draw thousands of pins on HTML5 Canvas without flooding the DOM
      if (useFastCanvas && !isSelected) {
        const radius = Math.max(3.5, Math.min(8.5, Number((sizePx * 0.27).toFixed(1))));
        const circle = L.circleMarker([loc.lat, loc.lng], {
          renderer: canvasRenderer,
          radius,
          color: '#FFFFFF',
          weight: 1.25,
          opacity: 0.92,
          fillColor: resolved.color,
          fillOpacity: Math.max(0.6, resolved.opacity),
        });

        if (appearance.showHoverTooltips) {
          circle.on('mouseover', () => {
            if (!circle.getTooltip()) {
              circle.bindTooltip(loc.name, { direction: 'top', offset: [0, -Math.ceil(radius)] });
            }
            circle.openTooltip();
          });
          circle.on('mouseout', () => {
            circle.closeTooltip();
          });
        }

        circle.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          if (toolModeRef.current === 'select' || toolModeRef.current === 'edit_mode') {
            const pt = map.latLngToContainerPoint([loc.lat, loc.lng]);
            onSelectLocRef.current(loc.id, { x: pt.x, y: pt.y });
          } else {
            onMapClickRef.current(loc.lat, loc.lng);
          }
        });

        circle.on('dblclick', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          map.setView([loc.lat, loc.lng], Math.max(map.getZoom(), 17), { animate: true });
        });

        circle.on('contextmenu', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          e.originalEvent.preventDefault();
          onContextRef.current({
            x: e.originalEvent.clientX,
            y: e.originalEvent.clientY,
            lat: loc.lat,
            lng: loc.lng,
            locationId: loc.id,
            featureName: loc.name,
            locked,
          });
        });

        circle.addTo(group);
        return;
      }

      const showLabel = appearance.showLabels || Boolean(layer?.style?.showLabel);
      const labelStyle = showLabel
        ? {
            fontSize: layer?.style?.labelFontSize ?? appearance.labelFontSize,
            bgOpacity: layer?.style?.labelBgOpacity ?? appearance.labelBgOpacity,
            onDarkBasemap: isDarkBasemap(appearance.basemap),
          }
        : undefined;

      const layerRank = layerId ? (layerRanks.get(layerId) ?? 999) : 999;
      const marker = L.marker([loc.lat, loc.lng], {
        draggable: toolMode === 'edit_mode' && !locked,
        zIndexOffset: isSelected ? 1200 : Math.max(0, 500 - layerRank * 10),
        icon: L.divIcon({
          className: 'fieldatlas-pin-wrapper',
          html: createPinSvgMarkup(
            resolved.color,
            resolved.icon,
            isSelected,
            sizePx,
            resolved.opacity,
            resolved.customIconDataUrl,
            showLabel ? loc.name : undefined,
            sequenceByLocationId.get(loc.id),
            labelStyle,
          ),
          iconSize: [sizePx, sizePx],
          iconAnchor: [sizePx / 2, sizePx / 2],
        }),
      });

      if (appearance.showHoverTooltips && !showLabel) {
        marker.bindTooltip(loc.name, { direction: 'top', offset: [0, -Math.round(sizePx / 2)] });
      }

      marker.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        if (toolModeRef.current === 'select' || toolModeRef.current === 'edit_mode') {
          const pt = map.latLngToContainerPoint([loc.lat, loc.lng]);
          onSelectLocRef.current(loc.id, { x: pt.x, y: pt.y });
        } else {
          onMapClickRef.current(loc.lat, loc.lng);
        }
      });

      marker.on('dblclick', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        map.setView([loc.lat, loc.lng], Math.max(map.getZoom(), 17), { animate: true });
      });

      marker.on('dragend', () => {
        const next = marker.getLatLng();
        onMoveLocRef.current(
          loc.id,
          Number(next.lat.toFixed(6)),
          Number(next.lng.toFixed(6)),
        );
      });

      marker.on('contextmenu', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent.preventDefault();
        onContextRef.current({
          x: e.originalEvent.clientX,
          y: e.originalEvent.clientY,
          lat: loc.lat,
          lng: loc.lng,
          locationId: loc.id,
          featureName: loc.name,
          locked,
        });
      });

      marker.addTo(group);
    });
  }, [
    visibleLocations,
    visibleVectors,
    categoryById,
    layerById,
    layerRanks,
    featureLayerMap,
    featureCustomFields,
    featureIcons,
    sequenceByLocationId,
    selectedLocationId,
    currentZoom,
    cullTick,
    toolMode,
    appearance.showLabels,
    appearance.labelFontSize,
    appearance.labelBgOpacity,
    appearance.basemap,
    appearance.showHoverTooltips,
    appearance.clusterEnabled,
    appearance.iconScale,
  ]);

  // Fit bounds when explicitly requested
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitRequestKey === 0) return;
    const pts: [number, number][] = [
      ...visibleLocations.map((l) => [l.lat, l.lng] as [number, number]),
      ...visibleVectors.flatMap((v) => v.coordinates),
    ];
    if (pts.length === 0) {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
      return;
    }
    const bounds = L.latLngBounds(pts);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [70, 70], maxZoom: 16 });
    }
  }, [fitRequestKey]);

  // Fly to focused coordinates
  useEffect(() => {
    if (!focusTarget || !mapRef.current) return;
    mapRef.current.setView(
      [focusTarget.lat, focusTarget.lng],
      focusTarget.zoom ?? Math.max(mapRef.current.getZoom(), 15),
      { animate: true },
    );
  }, [focusTarget]);

  const inViewCount = useMemo(() => {
    const map = mapRef.current;
    if (!map || visibleLocations.length === 0) return 0;
    const bounds = map.getBounds();
    return visibleLocations.reduce(
      (n, loc) => n + (bounds.contains([loc.lat, loc.lng]) ? 1 : 0),
      0,
    );
  }, [visibleLocations, viewportTick]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] = [
      ...visibleLocations.map((l) => [l.lat, l.lng] as [number, number]),
      ...visibleVectors.flatMap((v) => v.coordinates),
    ];
    if (pts.length === 0) {
      onStatusToast('No features on this map to fit.', 'info');
      return;
    }
    map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 16 });
  };

  const handleLocateGps = () => {
    if (!navigator.geolocation) {
      onStatusToast('GPS geolocation is not supported in this browser.', 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const accuracy = Math.round(pos.coords.accuracy || 0);
        const map = mapRef.current;
        const gpsGroup = gpsLayerRef.current;
        if (map && gpsGroup) {
          gpsGroup.clearLayers();
          L.circle([lat, lng], {
            radius: Math.max(accuracy, 8),
            color: '#0F766E',
            weight: 1.5,
            fillColor: '#14B8A6',
            fillOpacity: 0.16,
          }).addTo(gpsGroup);
          L.circleMarker([lat, lng], {
            radius: 7,
            color: '#FFFFFF',
            weight: 2.5,
            fillColor: '#0F766E',
            fillOpacity: 1,
          }).addTo(gpsGroup);
          map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
        }
        onGpsLocated?.(lat, lng, accuracy);
        onStatusToast(`Located at ${formatCoord(lat)}, ${formatCoord(lng)}`, 'success');
      },
      () => {
        setLocating(false);
        onStatusToast('Unable to read GPS location. Check browser permissions.', 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div
        ref={containerRef}
        data-testid="map-canvas"
        aria-label="Interactive full-screen map"
        className="w-full h-full z-0"
      />

      {/* Right floating zoom, fit, GPS & basemap controls */}
      <div className="fixed right-3 bottom-14 z-[400] flex flex-col gap-1.5 items-end">
        {basemapMenuOpen && (
          <div className="fa-glass-window rounded-2xl p-1.5 mb-1 grid grid-cols-2 gap-1 w-48 text-slate-900 dark:text-slate-100">
            {BASEMAP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onBasemapChange(opt.id);
                  setBasemapMenuOpen(false);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[12px] font-medium transition-colors cursor-pointer ${
                  appearance.basemap === opt.id
                    ? 'bg-teal-700 text-white'
                    : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setBasemapMenuOpen((v) => !v)}
          aria-expanded={basemapMenuOpen}
          aria-label="Change basemap"
          title="Basemap style"
          className="fa-glass w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
        >
          <MapIcon className="w-4 h-4" />
        </button>

        <div className="fa-glass rounded-xl flex flex-col overflow-hidden text-slate-700 dark:text-slate-200">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
            title="Zoom in map"
            className="w-9 h-9 flex items-center justify-center border-b border-slate-900/10 dark:border-white/10 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
            title="Zoom out map"
            className="w-9 h-9 flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        {onIconScaleChange && (
          <div
            className="fa-glass rounded-xl flex flex-col overflow-hidden text-slate-700 dark:text-slate-200"
            aria-label="Icon size zoom controls"
          >
            <button
              type="button"
              onClick={() =>
                onIconScaleChange(Math.min(2, Number(((appearance.iconScale ?? 1) + 0.15).toFixed(2))))
              }
              aria-label="Zoom in icons"
              title="Enlarge icons"
              className="w-9 h-7 flex items-center justify-center border-b border-slate-900/10 dark:border-white/10 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onIconScaleChange(1)}
              aria-label="Reset icon size"
              title="Reset icon size to 100%"
              className="w-9 h-6 flex items-center justify-center border-b border-slate-900/10 dark:border-white/10 text-[9px] font-mono tabular-nums hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              {Math.round((appearance.iconScale ?? 1) * 100)}%
            </button>
            <button
              type="button"
              onClick={() =>
                onIconScaleChange(Math.max(0.5, Number(((appearance.iconScale ?? 1) - 0.15).toFixed(2))))
              }
              aria-label="Zoom out icons"
              title="Shrink icons"
              className="w-9 h-7 flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <MapPin className="w-2.5 h-2.5 opacity-80" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={handleFitAll}
          aria-label="Fit all features"
          title="Fit all (F)"
          className="fa-glass w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleLocateGps}
          disabled={locating}
          aria-label="Locate my GPS position"
          title="My location"
          className="fa-glass w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 disabled:opacity-50 cursor-pointer"
        >
          <LocateFixed className={`w-4 h-4 ${locating ? 'animate-pulse text-teal-600' : ''}`} />
        </button>
      </div>

      {/* Bottom-right quick switch: Group with counts vs Spread every point */}
      {onClusterEnabledChange && (
        <div
          role="group"
          aria-label="Pin display mode"
          className="fa-glass fixed bottom-3 right-3 z-[400] p-0.5 rounded-xl flex items-center gap-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
        >
          <button
            type="button"
            aria-pressed={appearance.clusterEnabled}
            onClick={() => onClusterEnabledChange(true)}
            title="Group nearby points into count badges"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] transition-colors cursor-pointer ${
              appearance.clusterEnabled
                ? 'bg-teal-700 text-white'
                : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Group</span>
          </button>
          <button
            type="button"
            aria-pressed={!appearance.clusterEnabled}
            onClick={() => onClusterEnabledChange(false)}
            title="Spread all points individually across the map"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] transition-colors cursor-pointer ${
              !appearance.clusterEnabled
                ? 'bg-teal-700 text-white'
                : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <MapPin className="w-3 h-3" />
            <span>Spread</span>
          </button>
        </div>
      )}

      {/* Bottom-left subtle floating readout */}
      <div className="fa-glass fixed bottom-3 left-3 z-[390] flex items-center gap-2 px-2.5 py-1 rounded-xl text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-200">
        <span className="font-semibold">
          {visibleLocations.length === 0 && visibleVectors.length === 0
            ? 'Empty map'
            : `${inViewCount}/${visibleLocations.length} pts`}
          {visibleVectors.length > 0 ? ` · ${visibleVectors.length} shapes` : ''}
        </span>
        <span className="opacity-40">|</span>
        <span ref={coordsRef} className="hidden sm:inline opacity-80">
          Z{currentZoom}
        </span>
        <span className="sm:hidden opacity-80">Z{currentZoom}</span>
        {toolMode !== 'select' && (
          <>
            <span className="opacity-40">|</span>
            <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-sans font-semibold capitalize">
              <Crosshair className="w-3 h-3" />
              {toolMode.replace('_', ' ')}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
