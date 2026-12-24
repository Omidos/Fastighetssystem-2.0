import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ProjectDocument,
  DrawingAnnotation,
  DrawingLayerType,
  InstallationSymbolType,
  DrawingLayerConfig,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { CameraCaptureButton } from './CameraCaptureButton.tsx';
import {
  Layers,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Save,
  ZoomIn,
  ZoomOut,
  MousePointer,
  Edit3,
  Upload,
  Crosshair,
  Download,
  CheckCircle2,
  X,
  Move,
  Minus,
  MapPin,
  Grid,
  RotateCcw,
} from 'lucide-react';

export interface LayerEngineProps {
  document: ProjectDocument;
  initialAnnotations?: DrawingAnnotation[];
  onSaveAnnotations?: (annotations: DrawingAnnotation[], blueprintImageUrl?: string) => Promise<void> | void;
  onClose?: () => void;
  embedded?: boolean;
}

const INITIAL_ENGINE_LAYERS: DrawingLayerConfig[] = [
  {
    id: 'passersystem',
    name: 'Taggläsare & Passersystem',
    description: 'Taggläsare (TL), dörrcentraler (DC), motorlås',
    color: '#0d9488',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'it_natverk',
    name: 'IT-Switchar & Nätverk',
    description: 'Switchar (SW), patchpaneler, WiFi AP, serverrack',
    color: '#0284c7',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'tele_port',
    name: 'Porttelefon & Port-locations',
    description: 'Porttelefoner (PT), uttagsportar, trygghetslarm',
    color: '#6366f1',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'el_kraft',
    name: 'Elcentraler & Kraft',
    description: 'Undercentraler (EC), UPS, belysningsstyrning',
    color: '#f59e0b',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'brand_sba',
    name: 'Brandskydd & SBA',
    description: 'Rökdetektorer, dörrmagneter EI60, brandsläckare',
    color: '#dc2626',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'kablar_strak',
    name: 'Linjer & Ledningsstråk',
    description: 'Koordinatbaserade linjer, kanalisation & kabeldragning',
    color: '#10b981',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
  {
    id: 'anteckningar',
    name: 'Markörer, Text & Skisser',
    description: 'Fria markörer, textnoteringar och frihandslinjer',
    color: '#ec4899',
    visible: true,
    locked: false,
    opacity: 100,
    itemCount: 0,
  },
];

interface SymbolPreset {
  type: InstallationSymbolType;
  label: string;
  prefix: string;
  layer: DrawingLayerType;
  defaultPort: string;
  defaultModel: string;
}

const SYMBOL_PRESETS: SymbolPreset[] = [
  {
    type: 'taggläsare',
    label: 'Taggläsare (RFID/NFC)',
    prefix: 'TL',
    layer: 'passersystem',
    defaultPort: 'DC-01 / Läsarport B1',
    defaultModel: 'Vanderbilt V42 DESFire EV3',
  },
  {
    type: 'it_switch',
    label: 'IT-Switch (PoE+)',
    prefix: 'SW',
    layer: 'it_natverk',
    defaultPort: 'K-Rum 212 Rack 1 / Core-Uplink Gi1/0/1',
    defaultModel: 'Cisco Catalyst 9300-48P',
  },
  {
    type: 'porttelefon',
    label: 'Porttelefon',
    prefix: 'PT',
    layer: 'tele_port',
    defaultPort: 'SW-01 Port Gi1/0/14 (VLAN 40)',
    defaultModel: 'Aiphone IX-DV IP Video',
  },
  {
    type: 'rj45_uttag',
    label: 'Nätverksport / Uttag (RJ45)',
    prefix: 'PORT',
    layer: 'tele_port',
    defaultPort: 'Patchpanel B - Port 24',
    defaultModel: 'Dubbeluttag Cat6A Skärmad',
  },
  {
    type: 'dorrcentral',
    label: 'Dörrcentral (DC)',
    prefix: 'DC',
    layer: 'passersystem',
    defaultPort: 'SW-01 Port Gi1/0/8 (Passer-VLAN)',
    defaultModel: 'Vanderbilt Aliro / Omnis DC22',
  },
  {
    type: 'wifi_ap',
    label: 'WiFi Access Point',
    prefix: 'AP',
    layer: 'it_natverk',
    defaultPort: 'SW-01 Port Gi1/0/22 (PoE+)',
    defaultModel: 'Cisco Catalyst 9120AX',
  },
  {
    type: 'serverrack',
    label: '19" Korskopplingsrack',
    prefix: 'RACK',
    layer: 'it_natverk',
    defaultPort: 'K-Rum 212 / Fiber ODF-01',
    defaultModel: '42U 800x1000mm Glasdörr',
  },
  {
    type: 'elcentral',
    label: 'Elcentral / Undercentral',
    prefix: 'EC',
    layer: 'el_kraft',
    defaultPort: 'Stigare ST-02 / Huvudcentral HC-1',
    defaultModel: 'Schneider Prisma Plus 250A',
  },
  {
    type: 'trygghetslarm',
    label: 'Trygghetslarm / Demens',
    prefix: 'LARM',
    layer: 'tele_port',
    defaultPort: 'Larmserver Port L-08',
    defaultModel: 'Tunstall CareCom IP',
  },
  {
    type: 'rokdetektor',
    label: 'Rökdetektor / Branddörr',
    prefix: 'SBA',
    layer: 'brand_sba',
    defaultPort: 'Brandlarmcentral Slinga 2 - Adress 14',
    defaultModel: 'Esmi Optisk Detektor',
  },
];

export const LayerEngine: React.FC<LayerEngineProps> = ({
  document,
  initialAnnotations,
  onSaveAnnotations,
  onClose,
  embedded = false,
}) => {
  const [annotations, setAnnotations] = useState<DrawingAnnotation[]>(
    initialAnnotations || document.annotations || []
  );
  const [layers, setLayers] = useState<DrawingLayerConfig[]>(INITIAL_ENGINE_LAYERS);
  const [activeLayerId, setActiveLayerId] = useState<DrawingLayerType>('passersystem');
  const [soloLayerId, setSoloLayerId] = useState<DrawingLayerType | null>(null);

  // Blueprint background: either custom uploaded image URL or built-in CAD vector blueprint
  const [blueprintImageUrl, setBlueprintImageUrl] = useState<string | undefined>(
    document.blueprintImageUrl
  );
  const [blueprintOpacity, setBlueprintOpacity] = useState<number>(95);

  // Coordinate system & grid settings
  const [showCoordinateGrid, setShowCoordinateGrid] = useState<boolean>(true);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(false);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [zoomLevel, setZoomLevel] = useState<number>(100);

  // Active Drawing Tool
  const [activeTool, setActiveTool] = useState<
    'select' | 'symbol' | 'marker' | 'line' | 'freehand' | 'text'
  >('symbol');
  const [selectedPreset, setSelectedPreset] = useState<SymbolPreset>(SYMBOL_PRESETS[0]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Dragging existing marker on coordinate plane
  const [draggingAnnotationId, setDraggingAnnotationId] = useState<string | null>(null);

  // Line drawing state: start point (x1, y1) -> preview (x2, y2)
  const [lineStartPoint, setLineStartPoint] = useState<{ x: number; y: number } | null>(null);

  // Freehand drawing state
  const [isDrawingFreehand, setIsDrawingFreehand] = useState<boolean>(false);
  const [freehandPoints, setFreehandPoints] = useState<Array<{ x: number; y: number }>>([]);

  // Quick Metadata Placement Modal / Coordinate Form
  const [pendingPlacement, setPendingPlacement] = useState<{
    x: number;
    y: number;
    mode: 'symbol' | 'marker' | 'text';
  } | null>(null);
  const [formLabel, setFormLabel] = useState('');
  const [formPortLocation, setFormPortLocation] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formIp, setFormIp] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Manual Coordinate Entry state
  const [manualX, setManualX] = useState<string>('50.0');
  const [manualY, setManualY] = useState<string>('50.0');

  // Right panel view: 'layers' | 'inspector' | 'coordinates'
  const [rightTab, setRightTab] = useState<'layers' | 'inspector' | 'coordinates'>('layers');
  const [mobilePanel, setMobilePanel] = useState<'none' | 'left' | 'right'>('none');
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load fresh annotations from server on mount
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const remote = await api.getAnnotations(document.id);
        if (mounted && remote && remote.length > 0) {
          setAnnotations(remote);
        }
      } catch {
        // Fallback to document.annotations
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [document.id]);

  // Recalculate layer item counts whenever annotations change
  useEffect(() => {
    setLayers((prev) =>
      prev.map((layer) => ({
        ...layer,
        itemCount: annotations.filter((a) => a.layer === layer.id).length,
      }))
    );
  }, [annotations]);

  const showToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Convert client mouse event to normalized 0-100 coordinate space
  const getCoordinatesFromEvent = (e: React.MouseEvent<SVGSVGElement>): { x: number; y: number } => {
    if (!svgRef.current) return { x: 50, y: 50 };
    const rect = svgRef.current.getBoundingClientRect();
    let rawX = ((e.clientX - rect.left) / rect.width) * 100;
    let rawY = ((e.clientY - rect.top) / rect.height) * 100;
    rawX = Math.max(0, Math.min(100, rawX));
    rawY = Math.max(0, Math.min(100, rawY));

    if (snapToGrid) {
      rawX = Math.round(rawX * 2) / 2; // 0.5% step
      rawY = Math.round(rawY * 2) / 2;
    } else {
      rawX = Math.round(rawX * 10) / 10;
      rawY = Math.round(rawY * 10) / 10;
    }
    return { x: rawX, y: rawY };
  };

  // Determine if a layer is currently visible (taking Solo mode into account)
  const isLayerRendered = (layerId: DrawingLayerType): boolean => {
    if (soloLayerId) return soloLayerId === layerId;
    const found = layers.find((l) => l.id === layerId);
    return found ? found.visible : true;
  };

  const getLayerOpacity = (layerId: DrawingLayerType): number => {
    const found = layers.find((l) => l.id === layerId);
    return (found?.opacity ?? 100) / 100;
  };

  const isLayerLocked = (layerId: DrawingLayerType): boolean => {
    const found = layers.find((l) => l.id === layerId);
    return found ? found.locked : false;
  };

  // Toggle layer visibility
  const toggleLayerVisibility = (layerId: DrawingLayerType) => {
    if (soloLayerId === layerId) {
      setSoloLayerId(null);
    }
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l))
    );
  };

  // Toggle Solo / Isolate Layer (declutter all other layers immediately)
  const toggleSoloLayer = (layerId: DrawingLayerType) => {
    if (soloLayerId === layerId) {
      setSoloLayerId(null);
      showToast('Visar alla valda lager igen');
    } else {
      setSoloLayerId(layerId);
      const name = layers.find((l) => l.id === layerId)?.name || layerId;
      showToast(`Isolerat lager: ${name}`);
    }
  };

  const toggleAllLayers = (visible: boolean) => {
    setSoloLayerId(null);
    setLayers((prev) => prev.map((l) => ({ ...l, visible })));
    showToast(visible ? 'Alla lager tända' : 'Alla lager släckta (endast ritning visas)');
  };

  const updateLayerOpacity = (layerId: DrawingLayerType, opacity: number) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, opacity } : l))
    );
  };

  const toggleLayerLock = (layerId: DrawingLayerType) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l))
    );
  };

  // Handle Blueprint Image Upload (PNG/JPG/SVG)
  const handleBlueprintUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBlueprintImageUrl(reader.result);
        setHasUnsavedChanges(true);
        showToast(`Ritningsunderlag "${file.name}" uppladdat i koordinatsystemet`);
      }
    };
    reader.readAsDataURL(file);
  };

  // Open placement modal at given (x, y) coordinates
  const initiatePlacementAt = (
    x: number,
    y: number,
    mode: 'symbol' | 'marker' | 'text'
  ) => {
    if (mode === 'symbol') {
      const existingCount =
        annotations.filter((a) => a.symbolType === selectedPreset.type).length + 1;
      const numStr = String(existingCount).padStart(2, '0');
      setFormLabel(`${selectedPreset.prefix}-2${numStr}`);
      setFormPortLocation(selectedPreset.defaultPort);
      setFormModel(selectedPreset.defaultModel);
      setFormIp('');
      setFormNotes('');
    } else if (mode === 'marker') {
      const mCount = annotations.filter((a) => a.type === 'marker').length + 1;
      setFormLabel(`MARK-${mCount}`);
      setFormPortLocation('');
      setFormModel('Koordinatmarkör');
      setFormIp('');
      setFormNotes('');
    } else {
      setFormLabel('');
      setFormPortLocation('');
      setFormModel('');
      setFormIp('');
      setFormNotes('');
    }
    setPendingPlacement({ x, y, mode });
  };

  // Canvas Click Handler
  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (draggingAnnotationId) return;
    const coords = getCoordinatesFromEvent(e);

    if (activeTool === 'symbol') {
      if (isLayerLocked(selectedPreset.layer)) {
        showToast('Detta lager är låst. Lås upp lagret för att placera komponenter.');
        return;
      }
      initiatePlacementAt(coords.x, coords.y, 'symbol');
    } else if (activeTool === 'marker') {
      initiatePlacementAt(coords.x, coords.y, 'marker');
    } else if (activeTool === 'text') {
      initiatePlacementAt(coords.x, coords.y, 'text');
    } else if (activeTool === 'line') {
      if (!lineStartPoint) {
        setLineStartPoint(coords);
      } else {
        // Calculate metric distance (100% X = 50m, 100% Y = 32.5m in 1:100 scale)
        const dxM = (coords.x - lineStartPoint.x) * 0.5;
        const dyM = (coords.y - lineStartPoint.y) * 0.325;
        const distM = Math.round(Math.sqrt(dxM * dxM + dyM * dyM) * 10) / 10;

        const lineCount = annotations.filter((a) => a.type === 'line').length + 1;
        const newLine: DrawingAnnotation = {
          id: `line-${Date.now()}`,
          documentId: document.id,
          layer: 'kablar_strak',
          type: 'line',
          x: lineStartPoint.x,
          y: lineStartPoint.y,
          x2: coords.x,
          y2: coords.y,
          lengthMeters: distM,
          label: `Stråk L-${lineCount} (${distM}m)`,
          notes: `Från (${lineStartPoint.x}%, ${lineStartPoint.y}%) till (${coords.x}%, ${coords.y}%)`,
          color: '#10b981',
          createdAt: new Date().toISOString(),
          createdBy: 'Lokalsamordnare',
        };
        setAnnotations((prev) => [...prev, newLine]);
        setLineStartPoint(null);
        setSelectedAnnotationId(newLine.id);
        setHasUnsavedChanges(true);
        showToast(`Linje skapad: ${distM} m`);
      }
    }
  };

  // Mouse Down for Freehand Drawing
  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === 'freehand') {
      const coords = getCoordinatesFromEvent(e);
      setIsDrawingFreehand(true);
      setFreehandPoints([coords]);
    }
  };

  // Mouse Move for Live Cursor Coordinates, Dragging Markers, and Freehand
  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const coords = getCoordinatesFromEvent(e);
    setCursorCoords(coords);

    if (draggingAnnotationId) {
      setAnnotations((prev) =>
        prev.map((ann) =>
          ann.id === draggingAnnotationId
            ? { ...ann, x: coords.x, y: coords.y }
            : ann
        )
      );
      setHasUnsavedChanges(true);
      return;
    }

    if (isDrawingFreehand && activeTool === 'freehand') {
      setFreehandPoints((prev) => [...prev, coords]);
    }
  };

  const handleSvgMouseUp = () => {
    if (draggingAnnotationId) {
      setDraggingAnnotationId(null);
      showToast('Ny koordinat sparad för komponent');
    }
    if (isDrawingFreehand) {
      setIsDrawingFreehand(false);
      if (freehandPoints.length > 2) {
        const first = freehandPoints[0];
        const newSketch: DrawingAnnotation = {
          id: `sketch-${Date.now()}`,
          documentId: document.id,
          layer: 'anteckningar',
          type: 'freehand',
          x: first.x,
          y: first.y,
          points: freehandPoints,
          label: 'Frihandsskiss',
          notes: `Skiss med ${freehandPoints.length} koordinatpunkter`,
          color: '#ec4899',
          createdAt: new Date().toISOString(),
          createdBy: 'Lokalsamordnare',
        };
        setAnnotations((prev) => [...prev, newSketch]);
        setHasUnsavedChanges(true);
      }
      setFreehandPoints([]);
    }
  };

  // Confirm Modal Placement
  const handleConfirmPlacement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPlacement) return;

    const targetLayer: DrawingLayerType =
      pendingPlacement.mode === 'symbol'
        ? selectedPreset.layer
        : 'anteckningar';
    const layerColor =
      layers.find((l) => l.id === targetLayer)?.color || '#0d9488';

    const newAnn: DrawingAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      documentId: document.id,
      layer: targetLayer,
      type: pendingPlacement.mode,
      symbolType:
        pendingPlacement.mode === 'symbol' ? selectedPreset.type : undefined,
      label:
        formLabel.trim() ||
        (pendingPlacement.mode === 'symbol'
          ? selectedPreset.prefix
          : 'Notering'),
      portLocation: formPortLocation.trim() || undefined,
      modelNumber: formModel.trim() || undefined,
      ipAddress: formIp.trim() || undefined,
      notes: formNotes.trim() || undefined,
      x: pendingPlacement.x,
      y: pendingPlacement.y,
      color: layerColor,
      installedDate: new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString(),
      createdBy: 'Lokalsamordnare',
    };

    setAnnotations((prev) => [...prev, newAnn]);
    setSelectedAnnotationId(newAnn.id);
    setPendingPlacement(null);
    setHasUnsavedChanges(true);
    setRightTab('inspector');
    showToast(`${newAnn.label} placerad vid (X: ${newAnn.x}%, Y: ${newAnn.y}%)`);
  };

  // Save all annotations to backend
  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      await api.saveAnnotations(document.id, annotations);
      if (blueprintImageUrl !== document.blueprintImageUrl) {
        await api.updateDocument(document.id, { blueprintImageUrl });
      }
      if (onSaveAnnotations) {
        await onSaveAnnotations(annotations, blueprintImageUrl);
      }
      setHasUnsavedChanges(false);
      showToast('Alla ritningslager och koordinater har sparats!');
    } catch (err) {
      console.error(err);
      showToast('Kunde inte spara till servern');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAnnotation = (id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (selectedAnnotationId === id) setSelectedAnnotationId(null);
    setHasUnsavedChanges(true);
    showToast('Objekt borttaget från lagret');
  };

  // Update selected annotation coordinates or metadata directly from Inspector
  const handleUpdateSelected = (updates: Partial<DrawingAnnotation>) => {
    if (!selectedAnnotationId) return;
    setAnnotations((prev) =>
      prev.map((a) => (a.id === selectedAnnotationId ? { ...a, ...updates } : a))
    );
    setHasUnsavedChanges(true);
  };

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnotationId) || null,
    [annotations, selectedAnnotationId]
  );

  // Export coordinate metadata as JSON
  const handleExportCoordinatesJson = () => {
    const payload = {
      documentId: document.id,
      documentTitle: document.title,
      version: document.version,
      exportedAt: new Date().toISOString(),
      coordinateSystem: 'Normalized Percentage (0-100) & Metric Scale 1:100 (50m x 32.5m)',
      totalOverlayCount: annotations.length,
      overlays: annotations.map((a) => ({
        id: a.id,
        label: a.label,
        layer: a.layer,
        type: a.type,
        symbolType: a.symbolType || null,
        coordinates: {
          xPercent: a.x,
          yPercent: a.y,
          xMeters: Math.round(a.x * 0.5 * 10) / 10,
          yMeters: Math.round(a.y * 0.325 * 10) / 10,
          ...(a.x2 !== undefined ? { x2Percent: a.x2, y2Percent: a.y2 } : {}),
        },
        portLocation: a.portLocation || null,
        ipAddress: a.ipAddress || null,
        modelNumber: a.modelNumber || null,
        notes: a.notes || null,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${document.title.replace(/\s+/g, '_')}_LayerEngine_Coords.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Koordinatdata exporterad som JSON');
  };

  // Render SVG symbol glyph inside marker pin
  const renderSvgSymbolGlyph = (symbolType?: InstallationSymbolType) => {
    switch (symbolType) {
      case 'taggläsare':
        return 'TL';
      case 'it_switch':
        return 'SW';
      case 'porttelefon':
        return 'PT';
      case 'rj45_uttag':
        return 'RJ';
      case 'dorrcentral':
        return 'DC';
      case 'wifi_ap':
        return 'AP';
      case 'serverrack':
        return 'RK';
      case 'elcentral':
        return 'EC';
      case 'trygghetslarm':
        return 'LM';
      case 'rokdetektor':
        return 'RD';
      default:
        return '•';
    }
  };

  return (
    <div
      className={`bg-slate-950 text-slate-100 flex flex-col overflow-hidden ${
        embedded
          ? 'rounded-2xl border border-slate-800 shadow-xl h-[70vh] min-h-[480px] lg:h-[820px]'
          : 'w-full h-full'
      }`}
    >
      {/* TOP BAR: LayerEngine Controls, Coordinate HUD & Blueprint Upload */}
      <div className="bg-slate-900 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-teal-500/20 border border-teal-500/40 flex items-center justify-center text-teal-400">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-700">
                LayerEngine™
              </span>
              <h3 className="text-sm font-bold text-white truncate max-w-xs sm:max-w-md">
                {document.title}
              </h3>
              {document.version && (
                <span className="text-[11px] font-mono text-slate-400">
                  ({document.version})
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live Coordinate HUD */}
        <div className="hidden xl:flex items-center gap-3 bg-slate-950/90 border border-slate-800 px-3 py-1.5 rounded-xl font-mono text-xs">
          <div className="flex items-center gap-1.5 text-teal-400">
            <Crosshair className="w-3.5 h-3.5" />
            <span>
              X: <strong>{cursorCoords.x.toFixed(1)}%</strong>
            </span>
            <span>
              Y: <strong>{cursorCoords.y.toFixed(1)}%</strong>
            </span>
          </div>
          <span className="text-slate-700">|</span>
          <div className="text-slate-400 text-[11px]">
            Skala 1:100:{' '}
            <span className="text-slate-200">
              {(cursorCoords.x * 0.5).toFixed(1)}m, {(cursorCoords.y * 0.325).toFixed(1)}m
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Mobile Sidebar Toggles (< lg) */}
          <div className="flex lg:hidden items-center gap-1">
            <button
              type="button"
              onClick={() => setMobilePanel((p) => (p === 'left' ? 'none' : 'left'))}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                mobilePanel === 'left'
                  ? 'bg-teal-600 text-white border-teal-500'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              Verktyg
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel((p) => (p === 'right' ? 'none' : 'right'))}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                mobilePanel === 'right'
                  ? 'bg-teal-600 text-white border-teal-500'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              Lager
            </button>
          </div>

          {/* Upload Custom Blueprint Image */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.svg,.png,.jpg,.jpeg"
            onChange={handleBlueprintUpload}
            className="hidden"
          />
          <IconActionButton action="import"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            title="Välj ritningsbild (PNG/JPG/SVG)"
          >
            <Upload className="w-3.5 h-3.5 text-teal-400" />
            <span>Ritningsbild</span>
          </IconActionButton>

          <CameraCaptureButton
            onCapture={(file) => {
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  setBlueprintImageUrl(reader.result);
                  setHasUnsavedChanges(true);
                  showToast('Ritningsfoto laddat som bakgrund');
                }
              };
              reader.readAsDataURL(file);
            }}
          />

          {blueprintImageUrl && (
            <IconActionButton action="reset"
              onClick={() => {
                setBlueprintImageUrl(undefined);
                setHasUnsavedChanges(true);
                showToast('Återställde till inbyggd CAD-planritning');
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs cursor-pointer"
              title="Byt tillbaka till vektoriserad CAD-ritning"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>CAD-vy</span>
            </IconActionButton>
          )}

          {/* Grid & Snap Toggles */}
          <IconActionButton action="preview"
            onClick={() => setShowCoordinateGrid(!showCoordinateGrid)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              showCoordinateGrid
                ? 'bg-teal-950/80 text-teal-300 border-teal-700'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
            title="Visa/dölj koordinatrutnät och linjaler"
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Koordinatnät</span>
          </IconActionButton>

          {/* Zoom Controls */}
          <div className="flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700 text-xs">
            <IconActionButton
              onClick={() => setZoomLevel((z) => Math.max(60, z - 15))}
              className="p-1.5 hover:bg-slate-700 rounded text-slate-300 cursor-pointer"
              title="Zooma ut"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </IconActionButton>
            <span className="px-2 font-mono text-[11px] font-bold text-slate-200">
              {zoomLevel}%
            </span>
            <IconActionButton
              onClick={() => setZoomLevel((z) => Math.min(200, z + 15))}
              className="p-1.5 hover:bg-slate-700 rounded text-slate-300 cursor-pointer"
              title="Zooma in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </IconActionButton>
          </div>

          {/* Save Button */}
          <IconActionButton action="save"
            onClick={handleSaveAll}
            disabled={isSaving}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              hasUnsavedChanges
                ? 'bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-md'
                : 'bg-teal-600 hover:bg-teal-500 text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {isSaving ? 'Sparar...' : hasUnsavedChanges ? 'Spara lager *' : 'Sparat'}
            </span>
          </IconActionButton>

          {onClose && (
            <IconActionButton action="close"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
              title="Stäng"
            >
              <X className="w-4 h-4" />
            </IconActionButton>
          )}
        </div>
      </div>

      {/* Toast Notification Banner */}
      {statusToast && (
        <div className="bg-teal-950/95 border-b border-teal-700 px-4 py-1.5 text-xs text-teal-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
            <span>{statusToast}</span>
          </div>
          <IconActionButton action="close"
            onClick={() => setStatusToast(null)}
            className="text-teal-400 hover:text-white text-[11px]"
          >
            Stäng
          </IconActionButton>
        </div>
      )}

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="relative flex-1 flex overflow-hidden">
        {/* LEFT SIDEBAR: Drawing Tools, Metadata Presets & Exact Coordinate Input */}
        <div
          className={`${
            mobilePanel === 'left'
              ? 'flex absolute inset-y-0 left-0 z-30 shadow-2xl'
              : 'hidden'
          } lg:static lg:flex lg:shadow-none w-68 max-w-[85vw] bg-slate-900 border-r border-slate-800 p-3 flex-col justify-between overflow-y-auto shrink-0 space-y-4`}
        >
          <div className="space-y-4">
            {/* 1. Drawing & Interaction Tools */}
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                1. Rit- & Koordinatverktyg
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => {
                    setActiveTool('symbol');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'symbol'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Komponent</span>
                </button>

                <button
                  onClick={() => {
                    setActiveTool('select');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'select'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                  <span>Välj / Flytta</span>
                </button>

                <button
                  onClick={() => {
                    setActiveTool('line');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'line'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span>Rita Linje</span>
                </button>

                <button
                  onClick={() => {
                    setActiveTool('marker');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'marker'
                      ? 'bg-pink-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Markör (Pin)</span>
                </button>

                <button
                  onClick={() => {
                    setActiveTool('freehand');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'freehand'
                      ? 'bg-pink-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Frihand / Rita</span>
                </button>

                <button
                  onClick={() => {
                    setActiveTool('text');
                    setLineStartPoint(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    activeTool === 'text'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Textnotis</span>
                </button>
              </div>

              {activeTool === 'line' && (
                <div className="mt-2 p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-800 text-[11px] text-emerald-200">
                  {lineStartPoint ? (
                    <div className="flex items-center justify-between">
                      <span>
                        Start: ({lineStartPoint.x}%, {lineStartPoint.y}%) — Klicka slutpunkt!
                      </span>
                      <IconActionButton action="clear"
                        onClick={() => setLineStartPoint(null)}
                        className="text-xs font-bold text-rose-400 underline ml-1 cursor-pointer"
                      >
                        Rensa
                      </IconActionButton>
                    </div>
                  ) : (
                    <span>Klicka på startkoordinat (X1, Y1) och sedan slutkoordinat (X2, Y2) på ritningen.</span>
                  )}
                </div>
              )}
            </div>

            {/* 2. Metadata Overlay Presets (Tag Readers, Switchers, Port Locations) */}
            {activeTool === 'symbol' && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  2. Välj Komponent (Metadata)
                </span>
                <div className="space-y-1">
                  {SYMBOL_PRESETS.map((preset) => {
                    const isSelected = selectedPreset.type === preset.type;
                    const layerInfo = layers.find((l) => l.id === preset.layer);
                    return (
                      <button
                        key={preset.type}
                        onClick={() => {
                          setSelectedPreset(preset);
                          setActiveLayerId(preset.layer);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-slate-800 text-white border-teal-500 font-bold shadow-xs'
                            : 'bg-slate-900/60 text-slate-300 border-slate-800/80 hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: layerInfo?.color || '#0d9488' }}
                          />
                          <span className="truncate">{preset.label}</span>
                        </div>
                        <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-slate-950 text-slate-300 border border-slate-800">
                          {preset.prefix}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. Direct Coordinate Placement Box */}
            <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-400 flex items-center gap-1">
                  <Crosshair className="w-3 h-3" />
                  <span>Exakt Koordinatplacering</span>
                </span>
                <label className="flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snapToGrid}
                    onChange={(e) => setSnapToGrid(e.target.checked)}
                    className="rounded border-slate-700"
                  />
                  <span>Snap 0.5%</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5 font-mono">
                    X-koordinat (0-100%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={manualX}
                    onChange={(e) => setManualX(e.target.value)}
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5 font-mono">
                    Y-koordinat (0-100%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={manualY}
                    onChange={(e) => setManualY(e.target.value)}
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                  />
                </div>
              </div>

              <button
                onClick={() => {
                  const x = Math.max(0, Math.min(100, parseFloat(manualX) || 50));
                  const y = Math.max(0, Math.min(100, parseFloat(manualY) || 50));
                  initiatePlacementAt(x, y, activeTool === 'text' ? 'text' : activeTool === 'marker' ? 'marker' : 'symbol');
                }}
                className="w-full py-1.5 rounded-lg bg-teal-600/20 hover:bg-teal-600/30 border border-teal-500/40 text-teal-300 text-xs font-bold transition-colors cursor-pointer"
              >
                Placera på (X: {manualX}%, Y: {manualY}%)
              </button>
            </div>
          </div>

          {/* Help tip */}
          <div className="p-2.5 rounded-xl bg-slate-800/50 border border-slate-800 text-[11px] text-slate-400 space-y-1">
            <p className="font-semibold text-slate-200">Tips för avskalade ritningar:</p>
            <p>• Klicka på <strong className="text-teal-300">Solo</strong> på ett lager till höger för att dölja allt annat.</p>
            <p>• Välj <strong className="text-teal-300">Välj / Flytta</strong> för att dra symboler till ny koordinat.</p>
          </div>
        </div>

        {/* CENTER: Coordinate-Based Interactive Blueprint Canvas */}
        <div className="flex-1 bg-slate-950 p-4 overflow-auto flex items-center justify-center relative select-none">
          <div
            className="relative shadow-2xl rounded-lg overflow-hidden border border-slate-800 transition-all duration-75"
            style={{
              width: `${(1000 * zoomLevel) / 100}px`,
              height: `${(650 * zoomLevel) / 100}px`,
              minWidth: `${(1000 * zoomLevel) / 100}px`,
              minHeight: `${(650 * zoomLevel) / 100}px`,
            }}
          >
            <svg
              ref={svgRef}
              viewBox="0 0 1000 650"
              className={`w-full h-full bg-slate-900 ${
                activeTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
              }`}
              onClick={handleSvgClick}
              onMouseDown={handleSvgMouseDown}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={handleSvgMouseUp}
            >
              <defs>
                <pattern
                  id="engine-minor-grid"
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 20 0 L 0 0 0 20"
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth="0.6"
                  />
                </pattern>
                <pattern
                  id="engine-major-grid"
                  width="100"
                  height="65"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="100" height="65" fill="url(#engine-minor-grid)" />
                  <path
                    d="M 100 0 L 0 0 0 65"
                    fill="none"
                    stroke="#334155"
                    strokeWidth="1"
                    strokeDasharray="2,2"
                  />
                </pattern>
                <marker
                  id="line-arrow"
                  viewBox="0 0 10 10"
                  refX="6"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
                </marker>
              </defs>

              {/* Coordinate Grid Background */}
              <rect
                width="1000"
                height="650"
                fill={showCoordinateGrid ? 'url(#engine-major-grid)' : '#0f172a'}
              />

              {/* BASE BLUEPRINT: Either Custom Uploaded Blueprint Image OR Architectural CAD Vector Plan */}
              {blueprintImageUrl ? (
                <image
                  href={blueprintImageUrl}
                  x="0"
                  y="0"
                  width="1000"
                  height="650"
                  preserveAspectRatio="none"
                  opacity={blueprintOpacity / 100}
                />
              ) : (
                <g opacity={blueprintOpacity / 100}>
                  {/* Outer Facility Walls */}
                  <rect
                    x="50"
                    y="50"
                    width="900"
                    height="550"
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="6"
                    rx="4"
                  />
                  {/* Horizontal Corridors */}
                  <line x1="50" y1="200" x2="950" y2="200" stroke="#64748b" strokeWidth="3" />
                  <line x1="50" y1="450" x2="950" y2="450" stroke="#64748b" strokeWidth="3" />

                  {/* Room Partitions Top */}
                  <line x1="220" y1="50" x2="220" y2="200" stroke="#64748b" strokeWidth="3" />
                  <line x1="390" y1="50" x2="390" y2="200" stroke="#64748b" strokeWidth="3" />
                  <line x1="560" y1="50" x2="560" y2="200" stroke="#64748b" strokeWidth="3" />
                  <line x1="730" y1="50" x2="730" y2="200" stroke="#64748b" strokeWidth="3" />

                  {/* Room Partitions Bottom */}
                  <line x1="350" y1="450" x2="350" y2="600" stroke="#64748b" strokeWidth="3" />
                  <line x1="650" y1="450" x2="650" y2="600" stroke="#64748b" strokeWidth="3" />
                  <line x1="800" y1="450" x2="800" y2="600" stroke="#64748b" strokeWidth="3" />

                  {/* Door Swings */}
                  <path
                    d="M 50 500 A 40 40 0 0 1 90 540"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3,3"
                  />
                  <line x1="50" y1="500" x2="50" y2="540" stroke="#38bdf8" strokeWidth="3" />
                  <path
                    d="M 130 200 A 30 30 0 0 1 160 170"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3,3"
                  />
                  <path
                    d="M 300 200 A 30 30 0 0 1 330 170"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3,3"
                  />
                  <path
                    d="M 470 200 A 30 30 0 0 1 500 170"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3,3"
                  />
                  <path
                    d="M 640 200 A 30 30 0 0 1 670 170"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3,3"
                  />

                  {/* Room Blueprint Titles */}
                  <g fill="#94a3b8" fontSize="11" fontFamily="monospace" fontWeight="bold">
                    <text x="70" y="80">RUM 201</text>
                    <text x="240" y="80">RUM 202</text>
                    <text x="410" y="80">MEDICINFÖRRÅD 203</text>
                    <text x="580" y="80">RUM 204</text>
                    <text x="750" y="80">RUM 205</text>
                    <text x="410" y="325" fontSize="13" fill="#64748b" letterSpacing="2">
                      KORRIDOR / VANDRINGSGÅNG PLAN 2
                    </text>
                    <text x="70" y="480">DAGRUM & KÖK (208)</text>
                    <text x="370" y="480">EXPEDITION & PERSONAL (210)</text>
                    <text x="665" y="480" fill="#38bdf8">K-RUM 212 (IT/SW)</text>
                    <text x="815" y="480" fill="#fbbf24">ELRUM 214 (EC-02)</text>
                    <text x="65" y="580" fill="#2dd4bf">ENTRÉ AVD 2B</text>
                  </g>
                </g>
              )}

              {/* Coordinate Axis Ticks (0% to 100% along top & left) */}
              {showCoordinateGrid && (
                <g fill="#64748b" fontSize="9" fontFamily="monospace" className="pointer-events-none">
                  {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((pct) => (
                    <React.Fragment key={pct}>
                      <text x={pct * 10 - 8} y="14">
                        {pct}%
                      </text>
                      <line
                        x1={pct * 10}
                        y1="0"
                        x2={pct * 10}
                        y2="6"
                        stroke="#475569"
                        strokeWidth="1"
                      />
                      <text x="4" y={pct * 6.5 + 3}>
                        {pct}%
                      </text>
                      <line
                        x1="0"
                        y1={pct * 6.5}
                        x2="6"
                        y2={pct * 6.5}
                        stroke="#475569"
                        strokeWidth="1"
                      />
                    </React.Fragment>
                  ))}
                </g>
              )}

              {/* RENDER ANNOTATIONS (LINES, FREEHAND, TEXT, SYMBOLS, MARKERS) */}
              {annotations.map((ann) => {
                if (!isLayerRendered(ann.layer)) return null;
                const layerOpacity = getLayerOpacity(ann.layer);
                const isSelected = selectedAnnotationId === ann.id;
                const cx = (ann.x * 1000) / 100;
                const cy = (ann.y * 650) / 100;

                // 1. Coordinate-based Line
                if (ann.type === 'line' && ann.x2 !== undefined && ann.y2 !== undefined) {
                  const x2 = (ann.x2 * 1000) / 100;
                  const y2 = (ann.y2 * 650) / 100;
                  const midX = (cx + x2) / 2;
                  const midY = (cy + y2) / 2;
                  return (
                    <g
                      key={ann.id}
                      opacity={layerOpacity}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedAnnotationId(ann.id);
                        setRightTab('inspector');
                      }}
                      className="cursor-pointer group"
                    >
                      <line
                        x1={cx}
                        y1={cy}
                        x2={x2}
                        y2={y2}
                        stroke={isSelected ? '#38bdf8' : ann.color || '#10b981'}
                        strokeWidth={isSelected ? '4' : '3'}
                        strokeDasharray="6,3"
                        markerEnd="url(#line-arrow)"
                      />
                      <circle cx={cx} cy={cy} r="4" fill={ann.color || '#10b981'} />
                      <circle cx={x2} cy={y2} r="4" fill={ann.color || '#10b981'} />
                      {ann.label && (
                        <g>
                          <rect
                            x={midX - 50}
                            y={midY - 11}
                            width="100"
                            height="18"
                            rx="4"
                            fill="#0f172a"
                            stroke={ann.color || '#10b981'}
                            strokeWidth="1"
                          />
                          <text
                            x={midX}
                            y={midY + 2}
                            textAnchor="middle"
                            fill="#ecfdf5"
                            fontSize="9"
                            fontFamily="monospace"
                            fontWeight="bold"
                          >
                            {ann.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                }

                // 2. Freehand / Cloud path
                if (
                  (ann.type === 'freehand' || ann.type === 'cloud') &&
                  ann.points &&
                  ann.points.length > 1
                ) {
                  const pathData = ann.points
                    .map(
                      (pt, idx) =>
                        `${idx === 0 ? 'M' : 'L'} ${(pt.x * 1000) / 100} ${(pt.y * 650) / 100}`
                    )
                    .join(' ');
                  return (
                    <g
                      key={ann.id}
                      opacity={layerOpacity}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedAnnotationId(ann.id);
                        setRightTab('inspector');
                      }}
                      className="cursor-pointer"
                    >
                      <path
                        d={pathData}
                        fill="none"
                        stroke={isSelected ? '#38bdf8' : ann.color || '#ec4899'}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  );
                }

                // 3. Text Callout
                if (ann.type === 'text') {
                  return (
                    <g
                      key={ann.id}
                      opacity={layerOpacity}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedAnnotationId(ann.id);
                        setRightTab('inspector');
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={cx - 6}
                        y={cy - 16}
                        width={(ann.label?.length || 8) * 6.5 + 16}
                        height="22"
                        rx="4"
                        fill="#0f172a"
                        stroke={isSelected ? '#38bdf8' : '#6366f1'}
                        strokeWidth="1.5"
                      />
                      <text
                        x={cx + 2}
                        y={cy - 2}
                        fill="#f8fafc"
                        fontSize="10"
                        fontWeight="bold"
                      >
                        {ann.label}
                      </text>
                    </g>
                  );
                }

                // 4. Coordinate Metadata Symbol or Marker Pin
                return (
                  <g
                    key={ann.id}
                    opacity={layerOpacity}
                    onMouseDown={(e) => {
                      if (activeTool === 'select' && !isLayerLocked(ann.layer)) {
                        e.stopPropagation();
                        setSelectedAnnotationId(ann.id);
                        setDraggingAnnotationId(ann.id);
                        setRightTab('inspector');
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnotationId(ann.id);
                      setRightTab('inspector');
                    }}
                    className="cursor-pointer group"
                  >
                    {/* Selection pulse ring */}
                    {isSelected && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r="20"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="2"
                        strokeDasharray="4,2"
                      />
                    )}

                    {/* Coordinate crosshair ticks on hover */}
                    <line
                      x1={cx - 16}
                      y1={cy}
                      x2={cx + 16}
                      y2={cy}
                      stroke="#ffffff"
                      strokeWidth="0.7"
                      opacity="0.4"
                    />
                    <line
                      x1={cx}
                      y1={cy - 16}
                      x2={cx}
                      y2={cy + 16}
                      stroke="#ffffff"
                      strokeWidth="0.7"
                      opacity="0.4"
                    />

                    {/* Main Symbol Node */}
                    <circle
                      cx={cx}
                      cy={cy}
                      r="13"
                      fill={ann.color || '#0d9488'}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />

                    {/* Glyph code inside circle */}
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9"
                      fontWeight="extrabold"
                      fontFamily="monospace"
                      className="pointer-events-none"
                    >
                      {renderSvgSymbolGlyph(ann.symbolType)}
                    </text>

                    {/* Label & Coordinate Pill Underneath */}
                    <rect
                      x={cx - 42}
                      y={cy + 15}
                      width="84"
                      height={ann.portLocation ? '24' : '15'}
                      rx="3"
                      fill="rgba(15, 23, 42, 0.92)"
                      stroke={isSelected ? '#38bdf8' : '#334155'}
                      strokeWidth="1"
                    />
                    <text
                      x={cx}
                      y={cy + 25}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="8.5"
                      fontWeight="bold"
                      fontFamily="monospace"
                      className="pointer-events-none"
                    >
                      {ann.label}
                    </text>
                    {ann.portLocation && (
                      <text
                        x={cx}
                        y={cy + 35}
                        textAnchor="middle"
                        fill="#38bdf8"
                        fontSize="7"
                        fontFamily="monospace"
                        className="pointer-events-none"
                      >
                        {ann.portLocation.slice(0, 18)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Active Line Preview */}
              {activeTool === 'line' && lineStartPoint && (
                <line
                  x1={(lineStartPoint.x * 1000) / 100}
                  y1={(lineStartPoint.y * 650) / 100}
                  x2={(cursorCoords.x * 1000) / 100}
                  y2={(cursorCoords.y * 650) / 100}
                  stroke="#10b981"
                  strokeWidth="2.5"
                  strokeDasharray="4,4"
                />
              )}

              {/* Active Freehand Preview */}
              {isDrawingFreehand && freehandPoints.length > 1 && (
                <path
                  d={freehandPoints
                    .map(
                      (p, i) =>
                        `${i === 0 ? 'M' : 'L'} ${(p.x * 1000) / 100} ${(p.y * 650) / 100}`
                    )
                    .join(' ')}
                  fill="none"
                  stroke="#ec4899"
                  strokeWidth="3"
                />
              )}
            </svg>
          </div>
        </div>

        {/* RIGHT SIDEBAR: Declutter Layer Manager, Metadata Inspector & Coordinate Table */}
        <div
          className={`${
            mobilePanel === 'right'
              ? 'flex absolute inset-y-0 right-0 z-30 shadow-2xl'
              : 'hidden'
          } lg:static lg:flex lg:shadow-none w-84 max-w-[90vw] bg-slate-900 border-l border-slate-800 flex-col justify-between shrink-0 overflow-hidden`}
        >
          {/* Tabs */}
          <div className="p-2 border-b border-slate-800 flex items-center gap-1 bg-slate-900">
            <button
              onClick={() => setRightTab('layers')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                rightTab === 'layers'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Lager ({layers.filter((l) => l.visible).length}/{layers.length})
            </button>
            <button
              onClick={() => setRightTab('inspector')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                rightTab === 'inspector'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Metadata {selectedAnnotation ? '•' : ''}
            </button>
            <button
              onClick={() => setRightTab('coordinates')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                rightTab === 'coordinates'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Koordinatlista ({annotations.length})
            </button>
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {/* TAB 1: DECLUTTER LAYER MANAGER */}
            {rightTab === 'layers' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Tänd / Släck Lager (Declutter)
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      onClick={() => toggleAllLayers(true)}
                      className="text-teal-400 hover:underline cursor-pointer font-semibold"
                    >
                      Alla på
                    </button>
                    <span className="text-slate-600">|</span>
                    <button
                      onClick={() => toggleAllLayers(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Alla av
                    </button>
                  </div>
                </div>

                {soloLayerId && (
                  <div className="p-2 rounded-lg bg-amber-950/70 border border-amber-700 text-[11px] text-amber-200 flex items-center justify-between">
                    <span>Solo-läge aktivt (endast 1 lager visas)</span>
                    <IconActionButton action="restore"
                      onClick={() => setSoloLayerId(null)}
                      className="px-2 py-0.5 rounded bg-amber-600 text-slate-950 font-bold cursor-pointer"
                    >
                      Återställ
                    </IconActionButton>
                  </div>
                )}

                {/* Layer Cards */}
                <div className="space-y-2">
                  {layers.map((layer) => {
                    const isRendered = isLayerRendered(layer.id);
                    const isSolo = soloLayerId === layer.id;

                    return (
                      <div
                        key={layer.id}
                        className={`p-2.5 rounded-xl border transition-all space-y-2 ${
                          isRendered
                            ? 'bg-slate-800/80 border-slate-700'
                            : 'bg-slate-900/40 border-slate-800/60 opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div
                            onClick={() => setActiveLayerId(layer.id)}
                            className="flex items-center gap-2 truncate cursor-pointer"
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: layer.color }}
                            />
                            <div className="truncate">
                              <p className="text-xs font-bold text-white truncate">
                                {layer.name}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {layer.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800">
                              {layer.itemCount}
                            </span>

                            {/* Solo / Isolate button */}
                            <button
                              onClick={() => toggleSoloLayer(layer.id)}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer transition-colors ${
                                isSolo
                                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                              }`}
                              title="Isolera detta lager (dölj alla andra lager tillfälligt)"
                            >
                              Solo
                            </button>

                            {/* Lock toggle */}
                            <IconActionButton
                              onClick={() => toggleLayerLock(layer.id)}
                              className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${
                                layer.locked ? 'text-amber-400' : 'text-slate-500'
                              }`}
                              title={layer.locked ? 'Lager låst' : 'Lås lager'}
                            >
                              {layer.locked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                            </IconActionButton>

                            {/* Visibility toggle */}
                            <IconActionButton action="preview"
                              onClick={() => toggleLayerVisibility(layer.id)}
                              className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${
                                isRendered ? 'text-teal-400' : 'text-slate-600'
                              }`}
                              title={isRendered ? 'Släck lager' : 'Tänd lager'}
                            >
                              {isRendered ? (
                                <Eye className="w-4 h-4" />
                              ) : (
                                <EyeOff className="w-4 h-4" />
                              )}
                            </IconActionButton>
                          </div>
                        </div>

                        {/* Layer Opacity Slider */}
                        {isRendered && (
                          <div className="flex items-center gap-2 pt-1 border-t border-slate-700/50 text-[10px] text-slate-400">
                            <span>Opacitet:</span>
                            <input
                              type="range"
                              min="25"
                              max="100"
                              value={layer.opacity ?? 100}
                              onChange={(e) =>
                                updateLayerOpacity(layer.id, Number(e.target.value))
                              }
                              className="flex-1 accent-teal-500 h-1 bg-slate-700 rounded-lg cursor-pointer"
                            />
                            <span className="font-mono w-8 text-right">
                              {layer.opacity ?? 100}%
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Blueprint Background Opacity */}
                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[11px] text-slate-300 font-semibold">
                    <span>Styrka på bakgrundsritning</span>
                    <span className="font-mono text-teal-400">{blueprintOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="100"
                    value={blueprintOpacity}
                    onChange={(e) => setBlueprintOpacity(Number(e.target.value))}
                    className="w-full accent-teal-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: METADATA & COORDINATE INSPECTOR */}
            {rightTab === 'inspector' && (
              <div className="space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300 block">
                  Komponent- & Koordinatinspektör
                </span>

                {selectedAnnotation ? (
                  <div className="p-3.5 rounded-xl bg-slate-800/90 border border-teal-500/60 space-y-3 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-700">
                          {selectedAnnotation.symbolType || selectedAnnotation.type}
                        </span>
                        <h4 className="text-sm font-bold text-white mt-1">
                          {selectedAnnotation.label}
                        </h4>
                      </div>
                      <PurgeOnly><IconActionButton action="delete"
                        onClick={() => handleDeleteAnnotation(selectedAnnotation.id)}
                        className="p-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-800 cursor-pointer"
                        title="Radera objekt"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconActionButton></PurgeOnly>
                    </div>

                    {/* Editable Coordinates (X, Y) */}
                    <div className="grid grid-cols-2 gap-2 bg-slate-900 p-2.5 rounded-lg border border-slate-700">
                      <div>
                        <label className="block text-[10px] text-slate-400 font-mono">
                          X-Koordinat (%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={selectedAnnotation.x}
                          onChange={(e) =>
                            handleUpdateSelected({
                              x: Math.max(0, Math.min(100, Number(e.target.value))),
                            })
                          }
                          className="w-full mt-0.5 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-teal-300 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 font-mono">
                          Y-Koordinat (%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={selectedAnnotation.y}
                          onChange={(e) =>
                            handleUpdateSelected({
                              y: Math.max(0, Math.min(100, Number(e.target.value))),
                            })
                          }
                          className="w-full mt-0.5 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-teal-300 font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Editable Metadata Fields */}
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-0.5">
                          Beteckning / ID
                        </label>
                        <input
                          type="text"
                          value={selectedAnnotation.label || ''}
                          onChange={(e) =>
                            handleUpdateSelected({ label: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-400 mb-0.5">
                          Port Location / Korskoppling (Switchport / Patchpanel)
                        </label>
                        <input
                          type="text"
                          placeholder="T.ex. SW-01 Gi1/0/14 eller Patch B Port 12"
                          value={selectedAnnotation.portLocation || ''}
                          onChange={(e) =>
                            handleUpdateSelected({ portLocation: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-sky-300 font-mono text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-0.5">
                            IP-adress / VLAN
                          </label>
                          <input
                            type="text"
                            placeholder="192.0.2.20"
                            value={selectedAnnotation.ipAddress || ''}
                            onChange={(e) =>
                              handleUpdateSelected({ ipAddress: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-0.5">
                            Lager
                          </label>
                          <select
                            value={selectedAnnotation.layer}
                            onChange={(e) =>
                              handleUpdateSelected({
                                layer: e.target.value as DrawingLayerType,
                              })
                            }
                            className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-white text-xs"
                          >
                            {layers.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-400 mb-0.5">
                          Fabrikat / Hårdvarumodell
                        </label>
                        <input
                          type="text"
                          value={selectedAnnotation.modelNumber || ''}
                          onChange={(e) =>
                            handleUpdateSelected({ modelNumber: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-400 mb-0.5">
                          Teknisk anvisning / Kommentar
                        </label>
                        <textarea
                          rows={2}
                          value={selectedAnnotation.notes || ''}
                          onChange={(e) =>
                            handleUpdateSelected({ notes: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-2 text-xs text-slate-400">
                    <MousePointer className="w-6 h-6 text-slate-500 mx-auto" />
                    <p className="font-semibold text-slate-300">
                      Ingen komponent markerad
                    </p>
                    <p>
                      Klicka på en taggläsare, IT-switch, porttelefon eller linje på ritningen för att redigera dess koordinater och port-metadata.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: COORDINATE REGISTRY TABLE */}
            {rightTab === 'coordinates' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Koordinat- & Portförteckning
                  </span>
                  <span className="text-[11px] font-mono text-teal-400">
                    {annotations.length} objekt
                  </span>
                </div>

                <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
                  {annotations.map((ann) => (
                    <div
                      key={ann.id}
                      onClick={() => {
                        setSelectedAnnotationId(ann.id);
                        setRightTab('inspector');
                      }}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-all flex items-center justify-between gap-2 ${
                        selectedAnnotationId === ann.id
                          ? 'bg-slate-800 border-teal-500'
                          : 'bg-slate-800/50 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <div className="truncate">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: ann.color || '#0d9488' }}
                          />
                          <span className="font-bold text-white font-mono">
                            {ann.label}
                          </span>
                        </div>
                        {ann.portLocation && (
                          <p className="text-[10px] text-sky-400 font-mono truncate mt-0.5">
                            Port: {ann.portLocation}
                          </p>
                        )}
                      </div>

                      <div className="text-right font-mono text-[10px] text-slate-400 shrink-0">
                        <div>
                          X:{ann.x}% Y:{ann.y}%
                        </div>
                        <div className="text-slate-500">
                          {(ann.x * 0.5).toFixed(1)}m, {(ann.y * 0.325).toFixed(1)}m
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Export Bar */}
          <div className="p-3 border-t border-slate-800 bg-slate-900">
            <IconActionButton action="export"
              onClick={handleExportCoordinatesJson}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              <span>Exportera JSON</span>
            </IconActionButton>
          </div>
        </div>
      </div>

      {/* MODAL: Metadata Overlay Configuration on Placement */}
      {pendingPlacement && typeof window !== 'undefined' && createPortal(
        <div className="ds-modal-backdrop z-[70]">
          <form
            onSubmit={handleConfirmPlacement}
            className="ds-modal-panel max-w-md overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--ds-border-soft)] pb-2.5">
              <div>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--ds-accent-soft)] text-[var(--ds-accent)] border border-[var(--ds-border)]">
                  Koordinat X: {pendingPlacement.x}% • Y: {pendingPlacement.y}%
                </span>
                <h4 className="text-sm font-bold text-[var(--ds-ink-strong)] mt-1">
                  {pendingPlacement.mode === 'symbol'
                    ? `Placera ${selectedPreset.label}`
                    : pendingPlacement.mode === 'marker'
                    ? 'Placera Koordinatmarkör'
                    : 'Placera Textnotering'}
                </h4>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setPendingPlacement(null)}
                className="ds-btn-secondary ds-icon-btn cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[var(--ds-muted)] font-semibold mb-1">
                    ID / Beteckning *
                  </label>
                  <input
                    type="text"
                    required
                    value={formLabel}
                    onChange={(e) => setFormLabel(e.target.value)}
                    placeholder="T.ex. TL-201, SW-02"
                    className="ds-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--ds-muted)] font-semibold mb-1">
                    IP-adress / VLAN
                  </label>
                  <input
                    type="text"
                    value={formIp}
                    onChange={(e) => setFormIp(e.target.value)}
                    placeholder="192.0.2.15"
                    className="ds-input font-mono"
                  />
                </div>
              </div>

              {pendingPlacement.mode !== 'text' && (
                <>
                  <div>
                    <label className="block text-[var(--ds-muted)] font-semibold mb-1">
                      Port-location / Korskopplingsport (Switch / Patchpanel / Central)
                    </label>
                    <input
                      type="text"
                      value={formPortLocation}
                      onChange={(e) => setFormPortLocation(e.target.value)}
                      placeholder="T.ex. SW-01 Port Gi1/0/12 eller DC-01 Port 2"
                      className="ds-input font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[var(--ds-muted)] font-semibold mb-1">
                      Fabrikat / Modell
                    </label>
                    <input
                      type="text"
                      value={formModel}
                      onChange={(e) => setFormModel(e.target.value)}
                      placeholder="T.ex. Cisco Catalyst 9300 / Vanderbilt V42"
                      className="ds-input"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-[var(--ds-muted)] font-semibold mb-1">
                  Notering / Montageanvisning
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Monteringshöjd 1100mm ÖG, dold kabeldragning i dörrkarm..."
                  className="ds-input"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[var(--ds-border-soft)]">
              <button
                type="submit"
                className="ds-btn-primary cursor-pointer"
              >
                Placera
              </button>
            </div>
          </form>
        </div>
        , window.document.body
      )}
    </div>
  );
};


