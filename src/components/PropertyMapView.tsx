import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import OLMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import OSM from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import TileWMS from 'ol/source/TileWMS';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { fromLonLat, toLonLat } from 'ol/proj';
import Style from 'ol/style/Style';
import CircleStyle from 'ol/style/Circle';
import Fill from 'ol/style/Fill';
import Stroke from 'ol/style/Stroke';
import TextStyle from 'ol/style/Text';
import 'ol/ol.css';
import {
  Building2,
  Compass,
  FolderKanban,
  Layers,
  LocateFixed,
  MapPin,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import type { Project, Property, WorkOrder } from '../types/index.ts';
import { haversineMeters } from '../utils/fastighetDomain.ts';
import {
  BaseLayerId,
  STADSATLAS_FASTIGHET_LAYERS,
  STADSATLAS_FASTIGHET_WMS_URL,
} from '../utils/origoMapUtils.ts';

interface PropertyMapViewProps {
  properties: Property[];
  workorders: WorkOrder[];
  projects: Project[];
  onOpenProperty: (propertyId: string) => void;
  onNewWorkOrderForProperty: (propertyId: string) => void;
  onUpdatePropertyCoords: (propertyId: string, lat: number, lng: number) => Promise<void>;
}

const EXEMPEL_CENTER: [number, number] = [17.0038, 59.005];

function colorForFacility(facilityType?: string): string {
  const f = (facilityType || '').toLowerCase();
  if (f.includes('säbo') || f.includes('särskilt') || f.includes('vård')) return '#0f766e';
  if (f.includes('hemtjänst') || f.includes('hemvård')) return '#0284c7';
  if (f.includes('korttid') || f.includes('rehab')) return '#1d4ed8';
  if (f.includes('dag') || f.includes('mötesplats') || f.includes('kultur')) return '#d97706';
  if (f.includes('bostad')) return '#059669';
  return '#475569';
}

export const PropertyMapView: React.FC<PropertyMapViewProps> = ({
  properties,
  workorders,
  projects,
  onOpenProperty,
  onNewWorkOrderForProperty,
  onUpdatePropertyCoords,
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<OLMap | null>(null);
  const vectorSourceRef = useRef<VectorSource>(new VectorSource());
  const baseLayersRef = useRef<Partial<Record<BaseLayerId, TileLayer<OSM | XYZ>>> | null>(null);
  const stadsatlasLayerRef = useRef<TileLayer<TileWMS> | null>(null);

  const [baseLayer, setBaseLayer] = useState<BaseLayerId>('osm');
  const [showStadsatlas, setShowStadsatlas] = useState<boolean>(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [placingPropertyId, setPlacingPropertyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mapFilter, setMapFilter] = useState<'alla' | 'arenden' | 'projekt' | 'utan-position'>('alla');
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  const placingRef = useRef<string | null>(null);
  placingRef.current = placingPropertyId;

  const openWoCountByProp = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of workorders) {
      if (w.status !== 'Klart' && w.status !== 'Stängd' && w.propertyId) {
        map.set(w.propertyId, (map.get(w.propertyId) || 0) + 1);
      }
    }
    return map;
  }, [workorders]);

  const activeProjectsByProp = useMemo(() => {
    const map = new Map<string, number>();
    for (const pr of projects) {
      if (pr.status !== 'Avslutat' && pr.propertyId) {
        map.set(pr.propertyId, (map.get(pr.propertyId) || 0) + 1);
      }
    }
    return map;
  }, [projects]);

  const filteredProperties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return properties.filter((p) => {
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !(p.address || '').toLowerCase().includes(q) &&
        !(p.objectNo || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (mapFilter === 'arenden') {
        return openWoCountByProp.has(p.id);
      }
      if (mapFilter === 'projekt') {
        return activeProjectsByProp.has(p.id);
      }
      if (mapFilter === 'utan-position') {
        return typeof p.lat !== 'number' || typeof p.lng !== 'number';
      }
      return true;
    });
  }, [properties, search, mapFilter, openWoCountByProp, activeProjectsByProp]);

  const placedProperties = useMemo(
    () =>
      filteredProperties.filter(
        (p) => typeof p.lat === 'number' && typeof p.lng === 'number' && !Number.isNaN(p.lat) && !Number.isNaN(p.lng)
      ),
    [filteredProperties]
  );

  const unplacedProperties = useMemo(
    () =>
      filteredProperties.filter(
        (p) => typeof p.lat !== 'number' || typeof p.lng !== 'number' || Number.isNaN(p.lat) || Number.isNaN(p.lng)
      ),
    [filteredProperties]
  );

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) || null,
    [properties, selectedPropertyId]
  );

  const onUpdatePropertyCoordsRef = useRef(onUpdatePropertyCoords);
  onUpdatePropertyCoordsRef.current = onUpdatePropertyCoords;

  const handleSaveCoords = useCallback(
    async (propId: string, lat: number, lng: number) => {
      await onUpdatePropertyCoordsRef.current(propId, Number(lat.toFixed(6)), Number(lng.toFixed(6)));
      setPlacingPropertyId(null);
      setSelectedPropertyId(propId);
    },
    []
  );

  // Initialize OpenLayers Map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const osm = new TileLayer({ source: new OSM(), visible: true });
    const ortofoto = new TileLayer({
      source: new XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attributions: '© Esri World Imagery',
      }),
      visible: false,
    });

    const stadsatlas = new TileLayer({
      source: new TileWMS({
        url: STADSATLAS_FASTIGHET_WMS_URL,
        params: {
          LAYERS: STADSATLAS_FASTIGHET_LAYERS.map((l) => l.name).join(','),
          TILED: true,
          TRANSPARENT: true,
        },
        crossOrigin: 'anonymous',
      }),
      visible: false,
      opacity: 0.85,
    });

    const vectorLayer = new VectorLayer({
      source: vectorSourceRef.current,
    });

    baseLayersRef.current = { osm, ortofoto };
    stadsatlasLayerRef.current = stadsatlas;

    const map = new OLMap({
      target: mapElRef.current,
      layers: [osm, ortofoto, stadsatlas, vectorLayer],
      view: new View({
        center: fromLonLat(EXEMPEL_CENTER),
        zoom: 12,
      }),
    });

    map.on('singleclick', (evt) => {
      if (placingRef.current) {
        const [lng, lat] = toLonLat(evt.coordinate);
        void handleSaveCoords(placingRef.current, lat, lng);
        return;
      }
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f) => f);
      if (hit && hit.get('propertyId')) {
        setSelectedPropertyId(String(hit.get('propertyId')));
      }
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.updateSize();
          })
        : null;
    if (resizeObserver && mapElRef.current) {
      resizeObserver.observe(mapElRef.current);
    }

    mapRef.current = map;
    return () => {
      resizeObserver?.disconnect();
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, [handleSaveCoords]);

  // Update base layer visibility
  useEffect(() => {
    const layers = baseLayersRef.current;
    if (!layers) return;
    (Object.keys(layers) as BaseLayerId[]).forEach((k) => {
      layers[k]?.setVisible(k === baseLayer);
    });
  }, [baseLayer]);

  // Update Stadsatlas WMS layer visibility
  useEffect(() => {
    if (stadsatlasLayerRef.current) {
      stadsatlasLayerRef.current.setVisible(showStadsatlas);
    }
  }, [showStadsatlas]);

  // Render property markers
  useEffect(() => {
    const src = vectorSourceRef.current;
    src.clear();
    for (const p of placedProperties) {
      if (typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
      const isSelected = p.id === selectedPropertyId;
      const openWo = openWoCountByProp.get(p.id) || 0;
      const fillCol = openWo > 0 ? '#d97706' : colorForFacility(p.facilityType);

      const feature = new Feature({
        geometry: new Point(fromLonLat([p.lng, p.lat])),
        propertyId: p.id,
      });
      feature.setStyle(
        new Style({
          image: new CircleStyle({
            radius: isSelected ? 11 : 8,
            fill: new Fill({ color: fillCol }),
            stroke: new Stroke({
              color: isSelected ? '#0284c7' : '#ffffff',
              width: isSelected ? 3 : 2,
            }),
          }),
          text: isSelected
            ? new TextStyle({
                text: p.name,
                offsetY: -18,
                font: '600 12px "DM Sans", sans-serif',
                fill: new Fill({ color: '#0f172a' }),
                stroke: new Stroke({ color: '#ffffff', width: 3 }),
              })
            : undefined,
        })
      );
      src.addFeature(feature);
    }
  }, [placedProperties, selectedPropertyId, openWoCountByProp]);

  const focusProperty = (prop: Property) => {
    setSelectedPropertyId(prop.id);
    if (typeof prop.lat === 'number' && typeof prop.lng === 'number' && mapRef.current) {
      mapRef.current.getView().animate({
        center: fromLonLat([prop.lng, prop.lat]),
        zoom: 15,
        duration: 400,
      });
    }
  };

  const handleFindNearest = () => {
    if (!navigator.geolocation) {
      setGpsNotice('Platsinfo stöds inte i webbläsaren.');
      return;
    }
    setGpsNotice('Hämtar position...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        let best: { prop: Property; dist: number } | null = null;
        for (const p of placedProperties) {
          if (typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
          const dist = haversineMeters(latitude, longitude, p.lat, p.lng);
          if (!best || dist < best.dist) best = { prop: p, dist };
        }
        if (best) {
          focusProperty(best.prop);
          const distLabel =
            best.dist < 1000 ? `${Math.round(best.dist)} m` : `${(best.dist / 1000).toFixed(1)} km`;
          setGpsNotice(`Närmaste lokal: ${best.prop.name} (${distLabel})`);
        } else {
          setGpsNotice('Inga lokaler har koordinater ännu.');
        }
      },
      () => setGpsNotice('Kunde inte hämta GPS-position.'),
      { timeout: 8000 }
    );
  };

  return (
    <div className="space-y-4">
      <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sök lokal, adress, objektnr..."
            className="ds-input text-xs w-full sm:w-56"
          />
          <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label="Filtrera lokaler på kartan">
            {(
              [
                ['alla', 'Alla'],
                ['arenden', 'Öppna ärenden'],
                ['projekt', 'Projekt'],
                ['utan-position', 'Utan position'],
              ] as Array<[typeof mapFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mapFilter === id}
                onClick={() => setMapFilter(id)}
                className={`px-2.5 py-1 text-xs rounded-full border cursor-pointer transition-colors ${
                  mapFilter === id
                    ? 'bg-[#0b1f3a] text-white border-[#0b1f3a] font-semibold'
                    : 'border-[var(--ds-border)] text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--ds-border)] p-0.5">
            {(
              [
                ['osm', 'Karta'],
                ['ortofoto', 'Satellit'],
              ] as Array<[BaseLayerId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBaseLayer(id)}
                className={`px-2.5 py-1 text-xs rounded-md cursor-pointer transition-colors ${
                  baseLayer === id
                    ? 'bg-[var(--ds-accent)] text-[var(--ds-accent-ink)] font-semibold'
                    : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowStadsatlas((v) => !v)}
            className={`ds-btn-secondary text-xs inline-flex items-center gap-1.5 ${
              showStadsatlas ? 'ring-2 ring-[var(--ds-accent)]' : ''
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Stadsatlas Fastighetssystem</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {gpsNotice && <span className="text-xs text-[var(--ds-muted)]">{gpsNotice}</span>}
          <button
            type="button"
            onClick={handleFindNearest}
            className="ds-btn-secondary text-xs inline-flex items-center gap-1.5"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>Närmaste lokal</span>
          </button>
        </div>
      </div>

      {placingPropertyId && (
        <div className="ds-card p-3 border-2 border-[var(--ds-accent)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium">
            <MapPin className="w-4 h-4 text-[var(--ds-accent)]" />
            <span>
              Klicka i kartan för att placera{' '}
              <strong>{properties.find((p) => p.id === placingPropertyId)?.name}</strong>
            </span>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={() => setPlacingPropertyId(null)}
            className="ds-icon-btn"
            aria-label="Stäng placeringsläge"
            data-tooltip="Stäng"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-stretch">
        <div className="lg:col-span-3 relative ds-card overflow-hidden h-[68vh] min-h-[520px] lg:h-[calc(100vh-230px)] lg:min-h-[640px]">
          <div ref={mapElRef} className="w-full h-full" />

          {selectedProperty && (
            <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-80 ds-card p-3.5 shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">{selectedProperty.name}</h3>
                  <p className="text-xs text-[var(--ds-muted)] truncate">
                    {selectedProperty.address || selectedProperty.municipality}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPropertyId(null)}
                  className="ds-icon-btn shrink-0"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2 text-xs text-[var(--ds-muted)]">
                <span className="inline-flex items-center gap-1">
                  <Wrench className="w-3.5 h-3.5" />
                  {openWoCountByProp.get(selectedProperty.id) || 0} ärenden
                </span>
                <span className="inline-flex items-center gap-1">
                  <FolderKanban className="w-3.5 h-3.5" />
                  {activeProjectsByProp.get(selectedProperty.id) || 0} projekt
                </span>
              </div>
              <div className="flex items-center gap-2 mt-3">
                <IconActionButton action="open"
                  type="button"
                  onClick={() => onOpenProperty(selectedProperty.id)}
                  className="ds-btn-primary text-xs flex-1 inline-flex items-center justify-center gap-1.5"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Öppna lokal</span>
                </IconActionButton>
                <IconActionButton action="add"
                  type="button"
                  onClick={() => onNewWorkOrderForProperty(selectedProperty.id)}
                  className="ds-btn-secondary text-xs inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ärende</span>
                </IconActionButton>
              </div>
            </div>
          )}
        </div>

        <div className="ds-card p-3 flex flex-col h-[50vh] min-h-[380px] lg:h-[calc(100vh-230px)] lg:min-h-[640px]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[var(--ds-accent)]" />
              Lokaler ({placedProperties.length}/{filteredProperties.length})
            </span>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {placedProperties.map((p) => {
              const wo = openWoCountByProp.get(p.id) || 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => focusProperty(p)}
                  className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                    selectedPropertyId === p.id
                      ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]'
                      : 'border-[var(--ds-border-soft)] hover:bg-[var(--ds-surface-2)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{p.name}</span>
                    {wo > 0 && (
                      <span
                        className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15"
                        style={{ color: 'var(--ds-warn)' }}
                      >
                        {wo}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--ds-muted)] truncate">{p.address}</p>
                </button>
              );
            })}
            {unplacedProperties.length > 0 && (
              <div className="pt-2 mt-2 border-t border-[var(--ds-border-soft)] space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--ds-muted)]">
                  Saknar koordinater ({unplacedProperties.length})
                </p>
                {unplacedProperties.slice(0, 20).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg border border-[var(--ds-border-soft)]"
                  >
                    <span className="text-xs truncate">{p.name}</span>
                    <button
                      type="button"
                      onClick={() => setPlacingPropertyId(p.id)}
                      className="ds-btn-secondary text-[11px] px-2 py-0.5 shrink-0"
                    >
                      Placera
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
