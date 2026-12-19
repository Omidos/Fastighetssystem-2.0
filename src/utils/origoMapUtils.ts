import Feature from 'ol/Feature';
import Geometry from 'ol/geom/Geometry';
import Circle from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import Polygon, { fromCircle } from 'ol/geom/Polygon';
import { getArea, getLength } from 'ol/sphere';
import Style from 'ol/style/Style';
import Fill from 'ol/style/Fill';
import Stroke from 'ol/style/Stroke';
import CircleStyle from 'ol/style/Circle';
import TextStyle from 'ol/style/Text';
import Icon from 'ol/style/Icon';
import GeoJSON from 'ol/format/GeoJSON';
import { Occupancy, Property } from '../types/index.ts';

export type BaseLayerId = 'ortofoto' | 'osm';

export type CareLayerKey =
  | 'hemtjanst'
  | 'sabo'
  | 'korttid'
  | 'dagverksamhet'
  | 'bostader'
  | 'ovrigt';

export interface CareLayerDef {
  key: CareLayerKey;
  label: string;
  color: string;
  stroke: string;
}

export const CARE_LAYERS: CareLayerDef[] = [
  { key: 'hemtjanst', label: 'Hemtjänst', color: '#14532d', stroke: '#052e16' },
  { key: 'sabo', label: 'Vård- och omsorgsboende (SÄBO)', color: '#d97706', stroke: '#92400e' },
  { key: 'korttid', label: 'Korttidsboende', color: '#1e3a8a', stroke: '#172554' },
  { key: 'dagverksamhet', label: 'Dagverksamhet & mötesplatser', color: '#be185d', stroke: '#831843' },
  { key: 'bostader', label: 'Bostäder & stöd', color: '#7c3aed', stroke: '#4c1d95' },
  { key: 'ovrigt', label: 'Övriga lokaler', color: '#0f766e', stroke: '#115e59' },
];

export const STADSATLAS_FASTIGHET_WMS_URL = 'https://stadsatlas.exempel.se/wms/fastighet.qgs';

export type StadsatlasFastighetLayerKey =
  | 'hvo_boende_demenssjukdom'
  | 'hvo_boende_vardbehov'
  | 'hvo_boende_demenssjukdom_vardbehov'
  | 'hvo_korttidsboenden'
  | 'hvo_hemtjanstsektioner'
  | 'hvo_motesplats_pt'
  | 'hvo_motesplats_restaurang_pt'
  | 'hvo_dagverksamheter_pt';

export interface StadsatlasFastighetLayerDef {
  name: StadsatlasFastighetLayerKey;
  label: string;
  fallbackColor: string;
  defaultVisible: boolean;
}

export const STADSATLAS_FASTIGHET_LAYERS: StadsatlasFastighetLayerDef[] = [
  {
    name: 'hvo_boende_demenssjukdom',
    label: 'Vårdboende, demens',
    fallbackColor: '#d97706',
    defaultVisible: true,
  },
  {
    name: 'hvo_boende_vardbehov',
    label: 'Vårdboende, fysiska behov',
    fallbackColor: '#ea580c',
    defaultVisible: true,
  },
  {
    name: 'hvo_boende_demenssjukdom_vardbehov',
    label: 'Vårdboende, demens & fysiska',
    fallbackColor: '#b45309',
    defaultVisible: true,
  },
  {
    name: 'hvo_korttidsboenden',
    label: 'Korttidsboende',
    fallbackColor: '#1e3a8a',
    defaultVisible: true,
  },
  {
    name: 'hvo_hemtjanstsektioner',
    label: 'Hemtjänst',
    fallbackColor: '#14532d',
    defaultVisible: true,
  },
  {
    name: 'hvo_motesplats_pt',
    label: 'Mötesplatser',
    fallbackColor: '#be185d',
    defaultVisible: true,
  },
  {
    name: 'hvo_motesplats_restaurang_pt',
    label: 'Mötesplatser med restaurang',
    fallbackColor: '#9d174d',
    defaultVisible: true,
  },
  {
    name: 'hvo_dagverksamheter_pt',
    label: 'Dagverksamheter',
    fallbackColor: '#7c3aed',
    defaultVisible: true,
  },
];

export function createDefaultStadsatlasFastighetVisibility(): Record<StadsatlasFastighetLayerKey, boolean> {
  return {
    hvo_boende_demenssjukdom: true,
    hvo_boende_vardbehov: true,
    hvo_boende_demenssjukdom_vardbehov: true,
    hvo_korttidsboenden: true,
    hvo_hemtjanstsektioner: true,
    hvo_motesplats_pt: true,
    hvo_motesplats_restaurang_pt: true,
    hvo_dagverksamheter_pt: true,
  };
}

export function getStadsatlasLegendUrl(layerName: StadsatlasFastighetLayerKey): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetLegendGraphic',
    LAYER: layerName,
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    LAYERTITLE: 'false',
    RULELABEL: 'false',
    SYMBOLWIDTH: '6',
    SYMBOLHEIGHT: '6',
    DPI: '96',
  });
  return `${STADSATLAS_FASTIGHET_WMS_URL}?${params.toString()}`;
}

export interface StadsatlasFeatureInfo {
  layerName: string;
  layerLabel: string;
  name: string;
  address: string;
  detail?: string;
  restaurant?: string;
  url?: string;
  coord3857: [number, number];
}

function normalizeStadsatlasUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isValidHttpUrl(candidate) ? candidate : undefined;
}

export function parseStadsatlasFeatureInfoResponse(
  payload: unknown,
  fallbackCoord: [number, number]
): StadsatlasFeatureInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const features = (payload as { features?: unknown[] }).features;
  if (!Array.isArray(features) || features.length === 0) return null;
  const first = features[0] as {
    id?: string;
    geometry?: { type?: string; coordinates?: unknown };
    properties?: Record<string, unknown>;
  };
  const props = first?.properties || {};
  const rawId = String(first?.id || '');
  const layerPrefix = rawId.includes('.') ? rawId.split('.')[0] : rawId;
  const layerDef = STADSATLAS_FASTIGHET_LAYERS.find((l) => l.name === layerPrefix);

  const name = String(props.namn || props.name || layerDef?.label || 'FASTIGHETSSYSTEM-lokal').trim();
  const rawAddress = String(props.adress || '').trim();
  const postAddress = String(props.postadress || '').trim();
  const address = [rawAddress, postAddress].filter(Boolean).join(' ');
  const detail = [props.inriktning, props.sektioner, props.info]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .join(' · ');
  const restaurant = typeof props.restaurang === 'string' ? props.restaurang.trim() : '';
  const url = normalizeStadsatlasUrl(props.url);

  let coord3857: [number, number] = fallbackCoord;
  if (
    first?.geometry?.type === 'Point' &&
    Array.isArray(first.geometry.coordinates) &&
    first.geometry.coordinates.length >= 2 &&
    typeof first.geometry.coordinates[0] === 'number' &&
    typeof first.geometry.coordinates[1] === 'number'
  ) {
    coord3857 = [first.geometry.coordinates[0], first.geometry.coordinates[1]];
  }

  return {
    layerName: layerPrefix,
    layerLabel: layerDef?.label || 'Fastighetssystem (Stadsatlas)',
    name,
    address,
    detail: detail || undefined,
    restaurant: restaurant || undefined,
    url,
    coord3857,
  };
}

export interface CustomWmsLayer {
  id: string;
  name: string;
  url: string;
  layers: string;
  opacity: number;
  visible: boolean;
}

export type DrawToolMode =
  | 'none'
  | 'point'
  | 'passage'
  | 'line'
  | 'polygon'
  | 'box'
  | 'circle'
  | 'text'
  | 'modify'
  | 'delete';

export type MeasureToolMode = 'none' | 'length' | 'area';

export const DRAW_COLORS = [
  { id: 'teal', label: 'Teal', hex: '#0f766e' },
  { id: 'blue', label: 'Blå', hex: '#2563eb' },
  { id: 'red', label: 'Röd', hex: '#dc2626' },
  { id: 'amber', label: 'Orange', hex: '#d97706' },
  { id: 'purple', label: 'Lila', hex: '#7c3aed' },
  { id: 'ink', label: 'Svart', hex: '#0f172a' },
] as const;

const MAP_IDB_NAME = 'omni-map-config-db';
const MAP_IDB_VERSION = 2;
const WMS_STORE = 'wms-layers';
const WMS_KEY = 'custom-wms-list';
const DRAW_STORE = 'draw-features';
const DRAW_KEY = 'ritlager-geojson';

function openMapDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MAP_IDB_NAME, MAP_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WMS_STORE)) {
        db.createObjectStore(WMS_STORE);
      }
      if (!db.objectStoreNames.contains(DRAW_STORE)) {
        db.createObjectStore(DRAW_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSavedWmsLayers(): Promise<CustomWmsLayer[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openMapDb();
    return await new Promise<CustomWmsLayer[]>((resolve) => {
      const tx = db.transaction(WMS_STORE, 'readonly');
      const req = tx.objectStore(WMS_STORE).get(WMS_KEY);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function persistWmsLayers(layers: CustomWmsLayer[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openMapDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(WMS_STORE, 'readwrite');
      tx.objectStore(WMS_STORE).put(layers, WMS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

export async function loadSavedDrawGeoJson(): Promise<string | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openMapDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(DRAW_STORE, 'readonly');
      const req = tx.objectStore(DRAW_STORE).get(DRAW_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function persistDrawGeoJson(geoJsonText: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openMapDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DRAW_STORE, 'readwrite');
      tx.objectStore(DRAW_STORE).put(geoJsonText, DRAW_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

export function serializeFeaturesToGeoJson(features: Feature<Geometry>[]): string {
  const format = new GeoJSON();
  const exportable: Feature<Geometry>[] = [];
  for (const f of features) {
    const geom = f.getGeometry();
    if (!geom) continue;
    const clone = f.clone();
    if (geom instanceof Circle) {
      const radiusMeters = getCircleRadiusMeters(geom);
      clone.setGeometry(fromCircle(geom, 64));
      clone.set('origoShape', 'circle');
      clone.set('radiusMeters', radiusMeters);
    }
    exportable.push(clone);
  }
  return format.writeFeatures(exportable, {
    featureProjection: 'EPSG:3857',
    dataProjection: 'EPSG:4326',
    decimals: 6,
  });
}

export function deserializeGeoJsonToFeatures(geoJsonText: string): Feature<Geometry>[] {
  try {
    const format = new GeoJSON();
    return format.readFeatures(geoJsonText, {
      featureProjection: 'EPSG:3857',
      dataProjection: 'EPSG:4326',
    });
  } catch {
    return [];
  }
}

export function formatLengthMeters(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
  }
  if (meters >= 100) {
    return `${Math.round(meters)} m`;
  }
  return `${meters.toFixed(1).replace('.', ',')} m`;
}

export function formatAreaSqm(sqm: number): string {
  if (!Number.isFinite(sqm) || sqm <= 0) return '0 m²';
  if (sqm >= 10000) {
    return `${(sqm / 10000).toFixed(2).replace('.', ',')} ha`;
  }
  return `${Math.round(sqm).toLocaleString('sv-SE')} m²`;
}

export function getCircleRadiusMeters(circle: Circle): number {
  const poly = fromCircle(circle, 48);
  const area = getArea(poly);
  return Math.sqrt(Math.max(0, area) / Math.PI);
}

export function measureGeometryLabel(geom: Geometry | undefined): string {
  if (!geom) return '';
  if (geom instanceof LineString) {
    return formatLengthMeters(getLength(geom));
  }
  if (geom instanceof Polygon) {
    const area = getArea(geom);
    const perimeter = getLength(new LineString(geom.getLinearRing(0)?.getCoordinates() || []));
    return `${formatAreaSqm(area)} (${formatLengthMeters(perimeter)})`;
  }
  if (geom instanceof Circle) {
    const r = getCircleRadiusMeters(geom);
    const area = Math.PI * r * r;
    return `r ${formatLengthMeters(r)} · ${formatAreaSqm(area)}`;
  }
  return '';
}

export function classifyPropertyCareLayers(
  property: Property,
  propertyOccupancies: Occupancy[]
): CareLayerKey[] {
  const keys = new Set<CareLayerKey>();
  const haystacks = [
    ...propertyOccupancies.map((o) => `${o.businessBranch || ''} ${o.name || ''} ${o.unit || ''}`),
    property.name || '',
  ];

  for (const raw of haystacks) {
    const s = raw.toLowerCase();
    if (/hemtj[äa]nst|nattpatrull|hemsjuk/i.test(s)) keys.add('hemtjanst');
    if (/s[äa]bo|v[åa]rdbo|v[åa]rd-?\s*och\s*omsorgsbo|demensbo|s[äa]rskilt\s*bo/i.test(s)) {
      keys.add('sabo');
    }
    if (/korttid|v[äa]xelv[åa]rd/i.test(s)) keys.add('korttid');
    if (/dagverksam|m[öo]tesplats|tr[äa]ffpunkt|senior/i.test(s)) keys.add('dagverksamhet');
    if (/bost[äa]d|gruppbo|servicebo|ordbo|st[öo]dbo|lss/i.test(s)) keys.add('bostader');
  }

  if (keys.size === 0) keys.add('ovrigt');
  return Array.from(keys);
}

const pinSvgCache = new Map<string, string>();

export function buildPinSvgDataUri(
  fill: string,
  stroke: string,
  badgeText: string,
  selected: boolean
): string {
  const key = `${fill}|${stroke}|${badgeText}|${selected ? 1 : 0}`;
  const cached = pinSvgCache.get(key);
  if (cached) return cached;
  const strokeWidth = selected ? 2.8 : 1.7;
  const textNode = badgeText
    ? `<text x="16" y="16.5" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700">${badgeText.replace(/[^0-9+A-Z]/g, '')}</text>`
    : `<circle cx="16" cy="13" r="4.2" fill="#ffffff" fill-opacity="0.94"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40"><path d="M16 2C9.4 2 4 7.4 4 14c0 8.5 10.6 21.8 11.4 22.8a.8.8 0 0 0 1.2 0C17.4 35.8 28 22.5 28 14 28 7.4 22.6 2 16 2z" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>${textNode}</svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  pinSvgCache.set(key, uri);
  return uri;
}

const passagePinCache = new Map<string, string>();

function buildPassageMarkerUri(color: string): string {
  const cached = passagePinCache.get(color);
  if (cached) return cached;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" fill="${color}" stroke="#ffffff" stroke-width="2.5"/><path d="M12.5 16.5a3.5 3.5 0 1 1 3-5.2h5v2.2h-1.6v1.7h-1.8v-1.7h-1.4a3.5 3.5 0 0 1-3.2 3z" fill="#ffffff"/><circle cx="11.8" cy="13" r="1.1" fill="${color}"/></svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  passagePinCache.set(color, uri);
  return uri;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(15, 118, 110, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function createDrawFeatureStyle(
  feature: Feature<Geometry>,
  showMeasurements: boolean
): Style {
  const color = (feature.get('color') as string) || '#0f766e';
  const customLabel = ((feature.get('label') as string) || '').trim();
  const kind = (feature.get('drawKind') as string) || '';
  const geom = feature.getGeometry();
  const metricText = showMeasurements ? measureGeometryLabel(geom) : '';
  const fullLabel = [customLabel, metricText].filter(Boolean).join(' · ');

  const textStyle = fullLabel
    ? new TextStyle({
        text: fullLabel,
        font: '600 12px "DM Sans", system-ui, sans-serif',
        fill: new Fill({ color: '#0f172a' }),
        stroke: new Stroke({ color: '#ffffff', width: 3.5 }),
        backgroundFill: new Fill({ color: 'rgba(255, 255, 255, 0.90)' }),
        backgroundStroke: new Stroke({ color: hexToRgba(color, 0.55), width: 1 }),
        padding: [3, 6, 3, 6],
        offsetY: geom instanceof Point ? -22 : 0,
        overflow: true,
      })
    : undefined;

  if (geom instanceof Point) {
    if (kind === 'text') {
      return new Style({
        text: new TextStyle({
          text: customLabel || 'Anteckning',
          font: '700 13px "DM Sans", system-ui, sans-serif',
          fill: new Fill({ color }),
          stroke: new Stroke({ color: '#ffffff', width: 4 }),
          backgroundFill: new Fill({ color: 'rgba(255, 255, 255, 0.92)' }),
          backgroundStroke: new Stroke({ color, width: 1.4 }),
          padding: [4, 8, 4, 8],
          overflow: true,
        }),
      });
    }
    if (kind === 'passage') {
      return new Style({
        image: new Icon({
          src: buildPassageMarkerUri(color),
          anchor: [0.5, 0.5],
          scale: 1,
        }),
        text: textStyle,
      });
    }
    return new Style({
      image: new CircleStyle({
        radius: 7,
        fill: new Fill({ color }),
        stroke: new Stroke({ color: '#ffffff', width: 2.5 }),
      }),
      text: textStyle,
    });
  }

  return new Style({
    stroke: new Stroke({
      color,
      width: 3,
      lineDash: kind === 'line' ? undefined : undefined,
    }),
    fill: new Fill({
      color: hexToRgba(color, 0.22),
    }),
    text: textStyle,
  });
}

export function createMeasureStyle(feature: Feature<Geometry>): Style {
  const geom = feature.getGeometry();
  const label = measureGeometryLabel(geom);
  return new Style({
    stroke: new Stroke({
      color: '#dc2626',
      width: 2.6,
      lineDash: [8, 6],
    }),
    fill: new Fill({
      color: 'rgba(220, 38, 38, 0.14)',
    }),
    image: new CircleStyle({
      radius: 5,
      fill: new Fill({ color: '#dc2626' }),
      stroke: new Stroke({ color: '#ffffff', width: 2 }),
    }),
    text: label
      ? new TextStyle({
          text: label,
          font: '700 12px "JetBrains Mono", monospace',
          fill: new Fill({ color: '#ffffff' }),
          backgroundFill: new Fill({ color: '#b91c1c' }),
          padding: [3, 7, 3, 7],
          offsetY: -14,
          overflow: true,
        })
      : undefined,
  });
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
