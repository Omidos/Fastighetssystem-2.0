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
  RoomSpace,
  CableRoute,
  StampType,
  MeasurementLine
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { 
  X, 
  Eye, 
  EyeOff, 
  Lock, 
  Unlock, 
  Plus, 
  Trash2, 
  Save, 
  ZoomIn, 
  ZoomOut, 
  Layers, 
  Tag, 
  PhoneCall, 
  Cpu, 
  Radio, 
  Zap, 
  ShieldCheck, 
  Bell, 
  Edit3, 
  MousePointer, 
  Download, 
  Server,
  Nfc,
  Flame,
  Droplets,
  Ruler,
  Stamp,
  Network,
  Home,
  Table,
  CheckSquare,
  Camera,
} from 'lucide-react';

interface DrawingMarkupViewerProps {
  document: ProjectDocument;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

// 10 Comprehensive Drawing Layers modeled after LEB, Visio & Bluebeam
const EXPANDED_LAYERS: DrawingLayerConfig[] = [
  { id: 'passersystem', name: 'Passersystem & Lås', description: 'Taggläsare, dörrcentraler, motorlås, CCTV', color: '#0d9488', visible: true, locked: false, itemCount: 0 },
  { id: 'tele_port', name: 'Tele, Port & Larm', description: 'Porttelefon, svarsapparater, trygghetslarm, RWC', color: '#6366f1', visible: true, locked: false, itemCount: 0 },
  { id: 'it_natverk', name: 'IT & Nätverk', description: 'IT-switchar, WiFi AP, 19" rack, RJ45 uttag', color: '#0284c7', visible: true, locked: false, itemCount: 0 },
  { id: 'el_kraft', name: 'El & Belysning', description: 'Elcentraler (EC), nödbelysning, UPS, närvaro', color: '#f59e0b', visible: true, locked: false, itemCount: 0 },
  { id: 'brand_sba', name: 'Brandskydd & SBA', description: 'Rökdetektorer, branddörrar EI60, släckare, utrymning', color: '#dc2626', visible: true, locked: false, itemCount: 0 },
  { id: 'vvs_medgas', name: 'VVS & Medicinska Gaser', description: 'Syrgas O2, medicinsk luft, spol- & sköljrum', color: '#06b6d4', visible: true, locked: false, itemCount: 0 },
  { id: 'rumszoner', name: 'Rumszoner (LEB Rumsbok)', description: 'Rumsnummer, golvarea m², verksamhetskategori', color: '#8b5cf6', visible: true, locked: false, itemCount: 0 },
  { id: 'kablar_strak', name: 'Kabelstråk (Visio)', description: 'Cat6A, svagström, kraft, kabelmätning', color: '#10b981', visible: true, locked: false, itemCount: 0 },
  { id: 'anteckningar', name: 'Text & Måttnoteringar', description: 'Måttlinjer, monteringshöjder och kommentarer', color: '#64748b', visible: true, locked: false, itemCount: 0 },
  { id: 'skisser', name: 'Stämplar & Revideringsmoln', description: 'Bluebeam stämplar, frihandsändringar', color: '#e11d48', visible: true, locked: false, itemCount: 0 },
];

// LEB Rumsdatabas för vård- och omsorgsavdelning Plan 2
const SEED_ROOMS: RoomSpace[] = [
  {
    id: 'room-201',
    roomNumber: '201',
    name: 'Verksamhetsrum',
    category: 'Vård & Boende',
    areaM2: 28.5,
    ceilingHeightM: 2.70,
    floorMaterial: 'Tarkett Optima Akustik (lågreflekterande)',
    wallColor: 'NCS S 1005-Y20R (Ljus varmbeige)',
    lightingType: 'Dygnsrytm LED DALI (2700K - 5000K)',
    ventilationFlowLs: 25,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Integrerat RWC med armstöd och larmknapp. Förberedd för taklyft 250 kg.',
    polygonCoords: [{ x: 50, y: 50 }, { x: 220, y: 50 }, { x: 220, y: 200 }, { x: 50, y: 200 }]
  },
  {
    id: 'room-202',
    roomNumber: '202',
    name: 'Verksamhetsrum',
    category: 'Vård & Boende',
    areaM2: 28.5,
    ceilingHeightM: 2.70,
    floorMaterial: 'Tarkett Optima Akustik',
    wallColor: 'NCS S 1005-Y20R',
    lightingType: 'Dygnsrytm LED DALI',
    ventilationFlowLs: 25,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Trygghetslarm och sensorlist vid säng.',
    polygonCoords: [{ x: 220, y: 50 }, { x: 390, y: 50 }, { x: 390, y: 200 }, { x: 220, y: 200 }]
  },
  {
    id: 'room-203',
    roomNumber: '203',
    name: 'Medicinförråd & Beredning',
    category: 'Teknik & Förråd',
    areaM2: 16.0,
    ceilingHeightM: 2.70,
    floorMaterial: 'Halkdämpad slät våtrumsmatta',
    wallColor: 'Vit tvättbar hygienfärg',
    lightingType: 'Bländfri arbetsbelysning 500 lux',
    ventilationFlowLs: 35,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Skyddsklass 2. Narkotikaklassat skåp med loggad taggbehörighet. Kylskåp med temperaturlarm.',
    polygonCoords: [{ x: 390, y: 50 }, { x: 560, y: 50 }, { x: 560, y: 200 }, { x: 390, y: 200 }]
  },
  {
    id: 'room-204',
    roomNumber: '204',
    name: 'Verksamhetsrum',
    category: 'Vård & Boende',
    areaM2: 28.5,
    ceilingHeightM: 2.70,
    floorMaterial: 'Tarkett Optima Akustik',
    wallColor: 'NCS S 1005-Y20R',
    lightingType: 'Dygnsrytm LED DALI',
    ventilationFlowLs: 25,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Taklyftsskena installerad och provbelastad 250 kg.',
    polygonCoords: [{ x: 560, y: 50 }, { x: 730, y: 50 }, { x: 730, y: 200 }, { x: 560, y: 200 }]
  },
  {
    id: 'room-205',
    roomNumber: '205',
    name: 'Verksamhetsrum',
    category: 'Vård & Boende',
    areaM2: 28.5,
    ceilingHeightM: 2.70,
    floorMaterial: 'Tarkett Optima Akustik',
    wallColor: 'NCS S 1005-Y20R',
    lightingType: 'Dygnsrytm LED DALI',
    ventilationFlowLs: 25,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Dörr med diskret larmslinga för nattövervakning.',
    polygonCoords: [{ x: 730, y: 50 }, { x: 950, y: 50 }, { x: 950, y: 200 }, { x: 730, y: 200 }]
  },
  {
    id: 'room-dagrum',
    roomNumber: '208',
    name: 'Gemensamt Dagrum & Boendekök',
    category: 'Gemensamt & Kök',
    areaM2: 75.0,
    ceilingHeightM: 2.80,
    floorMaterial: 'Ljudabsorberande träimitation Tarkett',
    wallColor: 'Salviagrön varm ton',
    lightingType: 'Dimbar pendelbelysning och allmänljus',
    ventilationFlowLs: 80,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Spis med tidsstyrd spisvakt. Handikappanpassad bänkhöjd och rullstolsnisch.',
    polygonCoords: [{ x: 50, y: 450 }, { x: 350, y: 450 }, { x: 350, y: 600 }, { x: 50, y: 600 }]
  },
  {
    id: 'room-exp',
    roomNumber: '210',
    name: 'Personalrum & Expedition',
    category: 'Personal & Adm',
    areaM2: 38.0,
    ceilingHeightM: 2.70,
    floorMaterial: 'Tarkett linoleum',
    wallColor: 'Ljusgrå varm ton',
    lightingType: 'LED panel 4000K',
    ventilationFlowLs: 40,
    accessibilityApproved: true,
    assignedUnit: 'Avd 2B Demens',
    notes: 'Larmdisplay för patientkallelse, DECT-laddningsstation, låsbara personalskåp.',
    polygonCoords: [{ x: 350, y: 450 }, { x: 650, y: 450 }, { x: 650, y: 600 }, { x: 350, y: 600 }]
  },
  {
    id: 'room-krum',
    roomNumber: 'K-212',
    name: 'Korskopplingsrum IT & Tele',
    category: 'Teknik & Förråd',
    areaM2: 12.0,
    ceilingHeightM: 3.00,
    floorMaterial: 'ESD-antistatisk ledande matta',
    wallColor: 'Vit betong',
    lightingType: 'Kapslad LED IP44',
    ventilationFlowLs: 30,
    accessibilityApproved: true,
    assignedUnit: 'Fastighetsdrift & IT',
    notes: 'Komfortkyla 19°C. 42U rack, UPS-matning, gasautomatisk släckning, brandklass EI60.',
    polygonCoords: [{ x: 650, y: 450 }, { x: 800, y: 450 }, { x: 800, y: 600 }, { x: 650, y: 600 }]
  },
  {
    id: 'room-elrum',
    roomNumber: 'EL-214',
    name: 'Elrum Undercentral EC-02',
    category: 'Teknik & Förråd',
    areaM2: 14.0,
    ceilingHeightM: 3.00,
    floorMaterial: 'Dammbunden betong',
    wallColor: 'Vit',
    lightingType: 'Nödbelysning och allmänljus',
    ventilationFlowLs: 25,
    accessibilityApproved: false,
    assignedUnit: 'Fastighetsdrift El',
    notes: 'Huvudströmbrytare, nödkraftsomkopplare, jordfelsbrytartest.',
    polygonCoords: [{ x: 800, y: 450 }, { x: 950, y: 450 }, { x: 950, y: 600 }, { x: 800, y: 600 }]
  }
];

// Seeded cable routes (Visio routing)
const SEED_CABLES: CableRoute[] = [
  {
    id: 'cable-1',
    label: 'Cat6A PoE: K-rum 212 -> WiFi AP-201',
    cableType: 'Nätverk Cat6A',
    points: [{ x: 72, y: 52 }, { x: 72, y: 35 }, { x: 52, y: 35 }, { x: 52, y: 55 }],
    lengthMeters: 38.5,
    color: '#0284c7'
  },
  {
    id: 'cable-2',
    label: 'Busskabel: K-rum 212 -> Dörrcentral DC-01 Entré',
    cableType: 'Svagström / Passer',
    points: [{ x: 72, y: 52 }, { x: 72, y: 35 }, { x: 24, y: 35 }, { x: 24, y: 84 }],
    lengthMeters: 54.0,
    color: '#0d9488'
  },
  {
    id: 'cable-3',
    label: 'Brandlarmkabel: EL-214 -> Rökdetektorer Korridor',
    cableType: 'Brandlarm',
    points: [{ x: 88, y: 48 }, { x: 88, y: 35 }, { x: 50, y: 35 }, { x: 20, y: 35 }],
    lengthMeters: 62.0,
    color: '#dc2626'
  }
];

export const DrawingMarkupViewer: React.FC<DrawingMarkupViewerProps> = ({
  document,
  isOpen,
  onClose,
  onSaved,
}) => {
  if (!isOpen) return null;

  // Annotations, layers and rooms
  const [annotations, setAnnotations] = useState<DrawingAnnotation[]>(document.annotations || []);
  const [layers, setLayers] = useState<DrawingLayerConfig[]>(EXPANDED_LAYERS);
  const [activeLayer, setActiveLayer] = useState<DrawingLayerType>('passersystem');
  const [rooms, setRooms] = useState<RoomSpace[]>(SEED_ROOMS);
  const [cables, setCables] = useState<CableRoute[]>(SEED_CABLES);
  const [selectedRoom, setSelectedRoom] = useState<RoomSpace | null>(null);

  // Tools & modes
  const [activeTool, setActiveTool] = useState<
    'select' | 'symbol' | 'text' | 'cloud' | 'cable' | 'ruler' | 'stamp' | 'room'
  >('symbol');
  const [selectedSymbol, setSelectedSymbol] = useState<InstallationSymbolType>('taggläsare');
  const [selectedStamp, setSelectedStamp] = useState<StampType>('GODKÄND');
  const [selectedCableType, setSelectedCableType] = useState<CableRoute['cableType']>('Nätverk Cat6A');
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Sidebar Tab: 'layers' | 'rooms' | 'bom' | 'cables' | 'stamps'
  const [sidebarTab, setSidebarTab] = useState<'layers' | 'rooms' | 'bom' | 'cables' | 'stamps'>('layers');
  const [mobilePanel, setMobilePanel] = useState<'none' | 'left' | 'right'>('none');

  // Zoom and pan
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [viewerNotice, setViewerNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Freehand drawing state
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPathPoints, setCurrentPathPoints] = useState<Array<{ x: number; y: number }>>([]);

  // Cable routing point builder
  const [isRoutingCable, setIsRoutingCable] = useState(false);
  const [cablePoints, setCablePoints] = useState<Array<{ x: number; y: number }>>([]);

  // Measurement line state
  const [measureStart, setMeasureStart] = useState<{ x: number; y: number } | null>(null);
  const [measurePreview, setMeasurePreview] = useState<MeasurementLine | null>(null);
  const [measurements, setMeasurements] = useState<MeasurementLine[]>([
    { id: 'm-1', x1: 50, y1: 325, x2: 950, y2: 325, lengthMeters: 45.0, label: 'Korridorslängd: 45.0 m' }
  ]);

  // Dialog modals
  const [isAddingSymbolModal, setIsAddingSymbolModal] = useState(false);
  const [pendingSymbolPos, setPendingSymbolPos] = useState<{ x: number; y: number } | null>(null);
  const [symbolLabelInput, setSymbolLabelInput] = useState('');
  const [symbolNotesInput, setSymbolNotesInput] = useState('');
  const [symbolModelInput, setSymbolModelInput] = useState('');
  const [symbolIpInput, setSymbolIpInput] = useState('');
  const [symbolNextInspection, setSymbolNextInspection] = useState('2027-03-15');

  const [isAddingTextModal, setIsAddingTextModal] = useState(false);
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [textLabelInput, setTextLabelInput] = useState('');
  const [textNotesInput, setTextNotesInput] = useState('');

  const svgRef = useRef<SVGSVGElement | null>(null);

  // Update layer item counts
  useEffect(() => {
    setLayers(prev => prev.map(l => {
      let count = annotations.filter(a => a.layer === l.id).length;
      if (l.id === 'rumszoner') count = rooms.length;
      if (l.id === 'kablar_strak') count = cables.length;
      return { ...l, itemCount: count };
    }));
  }, [annotations, rooms, cables]);

  // Load annotations from API on open
  useEffect(() => {
    const fetchFresh = async () => {
      try {
        const fresh = await api.getAnnotations(document.id);
        if (fresh && fresh.length > 0) {
          setAnnotations(fresh);
        } else if (document.annotations && document.annotations.length > 0) {
          setAnnotations(document.annotations);
        }
      } catch (err) {
        console.error('Error fetching annotations', err);
      }
    };
    fetchFresh();
  }, [document.id]);

  const toggleLayerVisibility = (layerId: DrawingLayerType) => {
    setLayers(prev => prev.map(l => l.id === layerId ? { ...l, visible: !l.visible } : l));
  };

  const toggleLayerLock = (layerId: DrawingLayerType) => {
    setLayers(prev => prev.map(l => l.id === layerId ? { ...l, locked: !l.locked } : l));
  };

  const currentLayerConfig = layers.find(l => l.id === activeLayer);
  const isCurrentLayerEditable = currentLayerConfig && currentLayerConfig.visible && !currentLayerConfig.locked;

  // Handle clicking on the canvas
  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;

    const rect = svgRef.current.getBoundingClientRect();
    const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 100);

    // 1. Symbol placement
    if (activeTool === 'symbol') {
      const count = annotations.filter(a => a.symbolType === selectedSymbol).length + 1;
      let defaultLabel = '';
      let defaultModel = '';
      const defaultIp = '';

      if (selectedSymbol === 'taggläsare') {
        defaultLabel = `TL-20${count}`;
        defaultModel = 'Vanderbilt V42 / Mifare DESFire';
      } else if (selectedSymbol === 'porttelefon') {
        defaultLabel = `PT-0${count}`;
        defaultModel = 'Aiphone IX-DV IP-kamera';

      } else if (selectedSymbol === 'it_switch') {
        defaultLabel = `SW-0${count} (48p PoE)`;
        defaultModel = 'Cisco Catalyst 9300-48P';

      } else if (selectedSymbol === 'wifi_ap') {
        defaultLabel = `AP-20${count}`;
        defaultModel = 'Cisco Catalyst 9120AX WiFi 6';

      } else if (selectedSymbol === 'trygghetslarm') {
        defaultLabel = `LARM-20${count}`;
        defaultModel = 'Tunstall CareCom Demenslarm';
      } else if (selectedSymbol === 'elcentral') {
        defaultLabel = `EC-0${count}`;
        defaultModel = 'Schneider Prisma Plus 400A';
      } else if (selectedSymbol === 'dorrcentral') {
        defaultLabel = `DC-0${count}`;
        defaultModel = 'Vanderbilt DC22';
      } else if (selectedSymbol === 'motorlas') {
        defaultLabel = `ML-0${count}`;
        defaultModel = 'Assa Abloy 810S-50 Motorlås';
      } else if (selectedSymbol === 'serverrack') {
        defaultLabel = `RACK-20${count}`;
        defaultModel = 'Totem 19" 42U Glasdörr';
      } else if (selectedSymbol === 'rokdetektor') {
        defaultLabel = `RD-20${count}`;
        defaultModel = 'Schneider Esmi Optisk Rökdetektor';
      } else if (selectedSymbol === 'branddorr_magnet') {
        defaultLabel = `MAG-20${count}`;
        defaultModel = 'Uppställningsmagnet EI60 24V';
      } else if (selectedSymbol === 'brandslackare') {
        defaultLabel = `SLÄCK-20${count}`;
        defaultModel = '6 kg Skumbrandsläckare 27A 233B';
      } else if (selectedSymbol === 'cctv_kamera') {
        defaultLabel = `CAM-0${count}`;
        defaultModel = 'Axis M30 Dome HD IR';

      } else if (selectedSymbol === 'syrgas_o2') {
        defaultLabel = `O2-20${count}`;
        defaultModel = 'AGA Medical Gas Snabbkoppling 4.5 bar';
      } else {
        defaultLabel = `${selectedSymbol.toUpperCase()}-${count}`;
      }

      setPendingSymbolPos({ x: xPct, y: yPct });
      setSymbolLabelInput(defaultLabel);
      setSymbolModelInput(defaultModel);
      setSymbolIpInput(defaultIp);
      setSymbolNotesInput('');
      setIsAddingSymbolModal(true);
    } 
    // 2. Text note placement
    else if (activeTool === 'text') {
      setPendingTextPos({ x: xPct, y: yPct });
      setTextLabelInput('');
      setTextNotesInput('');
      setIsAddingTextModal(true);
    }
    // 3. Stamp placement (Bluebeam Revu style)
    else if (activeTool === 'stamp') {
      const stampAnn: DrawingAnnotation = {
        id: `stamp-${Date.now()}`,
        documentId: document.id,
        layer: 'skisser',
        type: 'stamp',
        stampType: selectedStamp,
        stampSign: 'Karin Lindqvist (Lokalsamordnare)',
        label: selectedStamp,
        notes: `Granskat och signerat ${new Date().toLocaleDateString('sv-SE')}`,
        x: xPct,
        y: yPct,
        color: selectedStamp === 'GODKÄND' ? '#16a34a' : selectedStamp === 'FÖR KORREKTUR' ? '#d97706' : '#dc2626',
        createdAt: new Date().toISOString(),
        createdBy: 'Lokalsamordnare'
      };
      setAnnotations(prev => [...prev, stampAnn]);
      setHasUnsavedChanges(true);
    }
    // 4. Ruler / Measurement tool
    else if (activeTool === 'ruler') {
      if (!measureStart) {
        setMeasureStart({ x: xPct, y: yPct });
      } else {
        // Calculate length in meters: Scaled so that 1000px width = 50.0 meters (1:100 scale)
        const dx = (xPct - measureStart.x) * 0.5;
        const dy = (yPct - measureStart.y) * 0.325;
        const length = Math.round(Math.sqrt(dx * dx + dy * dy) * 10) / 10;

        const newM: MeasurementLine = {
          id: `m-${Date.now()}`,
          x1: measureStart.x * 10,
          y1: measureStart.y * 6.5,
          x2: xPct * 10,
          y2: yPct * 6.5,
          lengthMeters: length,
          label: `${length} m`
        };

        setMeasurements(prev => [...prev, newM]);
        setMeasureStart(null);
      }
    }
    // 5. Cable routing node click
    else if (activeTool === 'cable') {
      if (!isRoutingCable) {
        setIsRoutingCable(true);
        setCablePoints([{ x: xPct, y: yPct }]);
      } else {
        setCablePoints(prev => [...prev, { x: xPct, y: yPct }]);
      }
    }
  };

  // Confirm placing symbol
  const handleConfirmAddSymbol = () => {
    if (!pendingSymbolPos) return;

    // Automatic layer sorting
    let layer: DrawingLayerType = 'passersystem';
    if (['taggläsare', 'dorrcentral', 'motorlas', 'magnetkontakt', 'cctv_kamera'].includes(selectedSymbol)) layer = 'passersystem';
    else if (['it_switch', 'wifi_ap', 'serverrack', 'rj45_uttag'].includes(selectedSymbol)) layer = 'it_natverk';
    else if (['porttelefon', 'trygghetslarm', 'rwc_larm', 'patientkallelse'].includes(selectedSymbol)) layer = 'tele_port';
    else if (['elcentral', 'nodbelysning', 'narvarodetektor', 'ups_batteri'].includes(selectedSymbol)) layer = 'el_kraft';
    else if (['rokdetektor', 'branddorr_magnet', 'brandslackare', 'brandpost'].includes(selectedSymbol)) layer = 'brand_sba';
    else if (['syrgas_o2', 'spolrum'].includes(selectedSymbol)) layer = 'vvs_medgas';

    const color = layers.find(l => l.id === layer)?.color || '#0d9488';

    const newAnn: DrawingAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      documentId: document.id,
      layer,
      type: 'symbol',
      symbolType: selectedSymbol,
      label: symbolLabelInput.trim() || selectedSymbol.toUpperCase(),
      notes: symbolNotesInput.trim(),
      modelNumber: symbolModelInput.trim() || undefined,
      ipAddress: symbolIpInput.trim() || undefined,
      nextInspectionDate: symbolNextInspection || undefined,
      installedDate: new Date().toISOString().split('T')[0],
      x: pendingSymbolPos.x,
      y: pendingSymbolPos.y,
      color,
      createdAt: new Date().toISOString(),
      createdBy: 'Lokalsamordnare'
    };

    setAnnotations(prev => [...prev, newAnn]);
    setHasUnsavedChanges(true);
    setIsAddingSymbolModal(false);
    setPendingSymbolPos(null);
  };

  // Complete a Visio cable route
  const handleFinishCableRoute = () => {
    if (cablePoints.length < 2) {
      setIsRoutingCable(false);
      setCablePoints([]);
      return;
    }

    // Calculate cable length based on scale
    let totalLengthM = 0;
    for (let i = 0; i < cablePoints.length - 1; i++) {
      const p1 = cablePoints[i];
      const p2 = cablePoints[i + 1];
      const dx = (p2.x - p1.x) * 0.5;
      const dy = (p2.y - p1.y) * 0.325;
      totalLengthM += Math.sqrt(dx * dx + dy * dy);
    }
    totalLengthM = Math.round(totalLengthM * 10) / 10;

    const count = cables.length + 1;
    const newRoute: CableRoute = {
      id: `cable-${Date.now()}`,
      label: `${selectedCableType} Stråk #${count} (${totalLengthM} m)`,
      cableType: selectedCableType,
      points: cablePoints,
      lengthMeters: totalLengthM,
      color: selectedCableType === 'Nätverk Cat6A' ? '#0284c7' : selectedCableType === 'Svagström / Passer' ? '#0d9488' : '#dc2626'
    };

    setCables(prev => [...prev, newRoute]);
    setIsRoutingCable(false);
    setCablePoints([]);
    setHasUnsavedChanges(true);
  };

  // Save changes to backend
  const handleSaveToServer = async () => {
    setIsSaving(true);
    try {
      await api.saveAnnotations(document.id, annotations);
      setHasUnsavedChanges(false);
      setViewerNotice({
        kind: 'ok',
        text: 'Ritningslager, rumsbeskrivningar och installationsmarkeringar har sparats.',
      });
      if (onSaved) onSaved();
    } catch (err) {
      console.error(err);
      setViewerNotice({ kind: 'err', text: 'Kunde inte spara markeringar.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAnnotation = (id: string) => {
    setAnnotations(prev => prev.filter(a => a.id !== id));
    if (selectedAnnotationId === id) setSelectedAnnotationId(null);
    setHasUnsavedChanges(true);
  };

  // Selected annotation object
  const selectedAnnotation = annotations.find(a => a.id === selectedAnnotationId);

  // Summary counts for Bill of Materials (BOM)
  const installationSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    annotations.forEach(a => {
      if (a.symbolType) {
        counts[a.symbolType] = (counts[a.symbolType] || 0) + 1;
      }
    });
    return counts;
  }, [annotations]);

  // Convert points to SVG path
  const pointsToSvgPath = (points: Array<{ x: number; y: number }>) => {
    if (points.length === 0) return '';
    const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * 1000) / 100} ${(p.y * 650) / 100}`).join(' ');
    return d;
  };

  // Render symbol icon inside SVG/UI
  const renderSymbolIcon = (type?: InstallationSymbolType) => {
    switch (type) {
      case 'taggläsare': return <Nfc className="w-3.5 h-3.5 text-teal-400" />;
      case 'porttelefon': return <PhoneCall className="w-3.5 h-3.5 text-indigo-400" />;
      case 'it_switch': return <Cpu className="w-3.5 h-3.5 text-sky-400" />;
      case 'wifi_ap': return <Radio className="w-3.5 h-3.5 text-sky-400" />;
      case 'serverrack': return <Server className="w-3.5 h-3.5 text-sky-400" />;
      case 'dorrcentral': return <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />;
      case 'motorlas': return <Lock className="w-3.5 h-3.5 text-teal-400" />;
      case 'cctv_kamera': return <Camera className="w-3.5 h-3.5 text-teal-400" />;
      case 'trygghetslarm': return <Bell className="w-3.5 h-3.5 text-indigo-400" />;
      case 'elcentral': return <Zap className="w-3.5 h-3.5 text-amber-400" />;
      case 'rokdetektor': return <Flame className="w-3.5 h-3.5 text-rose-400" />;
      case 'branddorr_magnet': return <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />;
      case 'brandslackare': return <Flame className="w-3.5 h-3.5 text-rose-400" />;
      case 'syrgas_o2': return <Droplets className="w-3.5 h-3.5 text-cyan-400" />;
      default: return <Tag className="w-3.5 h-3.5 text-teal-400" />;
    }
  };

  return typeof window !== 'undefined' ? createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-1 sm:p-3">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col w-full h-[98vh] max-w-[99vw] overflow-hidden text-slate-100">
        
        {/* Top Control Bar with Project Title Block & Scale */}
        <div className="bg-slate-900 px-3 sm:px-4 py-2.5 border-b border-slate-800 flex items-start justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-teal-600/30 border border-teal-500/50 flex items-center justify-center text-teal-400 shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-white truncate max-w-md">{document.title}</h3>
                  {document.version && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-teal-300 border border-slate-700 font-bold">
                      {document.version}
                    </span>
                  )}
                  <span className="text-[10px] px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800 font-mono">
                    Skala 1:100 (A1/A3)
                  </span>
                </div>
              </div>
            </div>

            {/* Action buttons & Zoom */}
            <div className="flex flex-wrap items-center gap-2">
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

              {/* Zoom Controls */}
              <div className="flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700 text-xs">
                <IconActionButton
                  onClick={() => setZoomLevel(prev => Math.max(50, prev - 15))}
                  className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white cursor-pointer"
                  title="Zooma ut"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </IconActionButton>
                <span className="px-2 font-mono text-[11px] text-slate-300 font-semibold">{zoomLevel}%</span>
                <IconActionButton
                  onClick={() => setZoomLevel(prev => Math.min(200, prev + 15))}
                  className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white cursor-pointer"
                  title="Zooma in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </IconActionButton>
                <button
                  onClick={() => setZoomLevel(100)}
                  className="px-2 py-1 hover:bg-slate-700 rounded text-[11px] text-slate-400 hover:text-white cursor-pointer"
                >
                  100%
                </button>
              </div>

              {/* Save Button */}
              <IconActionButton action="save"
                onClick={handleSaveToServer}
                disabled={isSaving}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer ${
                  hasUnsavedChanges
                    ? 'bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold animate-pulse'
                    : 'bg-teal-600 hover:bg-teal-500 text-white'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Sparar...' : hasUnsavedChanges ? 'Spara ändringar *' : 'Sparad'}</span>
              </IconActionButton>
            </div>
          </div>

          {/* Pinned Close Button */}
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
            title="Stäng ritningsvy"
            aria-label="Stäng ritningsvy"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        {viewerNotice && (
          <div
            className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
              viewerNotice.kind === 'err'
                ? 'bg-rose-950/90 border-rose-700 text-rose-100'
                : 'bg-teal-950/90 border-teal-700 text-teal-100'
            }`}
          >
            <span>{viewerNotice.text}</span>
            <IconActionButton action="close"
              type="button"
              onClick={() => setViewerNotice(null)}
              className="underline font-semibold cursor-pointer shrink-0"
            >
              Stäng
            </IconActionButton>
          </div>
        )}

        {/* Main Workspace */}
        <div className="relative flex-1 flex overflow-hidden">
          
          {/* LEFT TOOLBAR: Mode & Stencils Palette */}
          <div
            className={`${
              mobilePanel === 'left'
                ? 'flex absolute inset-y-0 left-0 z-30 shadow-2xl'
                : 'hidden'
            } lg:static lg:flex lg:shadow-none w-64 max-w-[85vw] bg-slate-900 border-r border-slate-800 p-3 flex-col justify-between shrink-0 overflow-y-auto space-y-4`}
          >
            <div className="space-y-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                  1. Arbetsverktyg
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setActiveTool('symbol')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'symbol' ? 'bg-teal-600 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 text-teal-300" />
                    <span>Placera symbol</span>
                  </button>

                  <button
                    onClick={() => setActiveTool('room')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'room' ? 'bg-purple-600 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 text-purple-300" />
                    <span>Rumsbok (LEB)</span>
                  </button>

                  <button
                    onClick={() => setActiveTool('cable')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'cable' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Network className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Rita kabelstråk</span>
                  </button>

                  <button
                    onClick={() => setActiveTool('ruler')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'ruler' ? 'bg-amber-600 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Ruler className="w-3.5 h-3.5 text-amber-300" />
                    <span>Mät avstånd</span>
                  </button>

                  <button
                    onClick={() => setActiveTool('stamp')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'stamp' ? 'bg-rose-600 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Stamp className="w-3.5 h-3.5 text-rose-300" />
                    <span>Stämpel</span>
                  </button>

                  <button
                    onClick={() => setActiveTool('select')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      activeTool === 'select' ? 'bg-slate-700 text-white shadow-xs' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <MousePointer className="w-3.5 h-3.5 text-slate-300" />
                    <span>Pekare / Välj</span>
                  </button>
                </div>
              </div>

              {/* Cable routing mode controller */}
              {activeTool === 'cable' && (
                <div className="p-3 bg-emerald-950/60 rounded-xl border border-emerald-800/80 space-y-2 text-xs">
                  <span className="font-bold text-emerald-300 block">Kabeldragningsverktyg (Visio)</span>
                  <select
                    value={selectedCableType}
                    onChange={(e) => setSelectedCableType(e.target.value as any)}
                    className="w-full text-xs p-1.5 rounded bg-slate-900 border border-emerald-700 text-white"
                  >
                    <option value="Nätverk Cat6A">Nätverk Cat6A (Blå)</option>
                    <option value="Svagström / Passer">Svagström / Passer (Teal)</option>
                    <option value="Brandlarm">Brandlarmkabel (Röd)</option>
                    <option value="Kraft / 230V">Kraft 230V (Orange)</option>
                  </select>

                  <p className="text-[11px] text-slate-300">
                    Klicka längs korridorer på ritningen för att dra kabeln.
                  </p>

                  {isRoutingCable && (
                    <div className="pt-1 flex items-center justify-between">
                      <span className="text-[10px] text-emerald-400 font-mono font-bold">
                        {cablePoints.length} brytpunkter
                      </span>
                      <button
                        onClick={handleFinishCableRoute}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer shadow-xs"
                      >
                        Avsluta stråk
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Ruler mode controller */}
              {activeTool === 'ruler' && (
                <div className="p-3 bg-amber-950/60 rounded-xl border border-amber-800/80 space-y-2 text-xs">
                  <span className="font-bold text-amber-300 block">Skalstock & Mätning (1:100)</span>
                  <p className="text-[11px] text-slate-300">
                    Klicka på två punkter för att mäta exakt avstånd i meter på ritningen.
                  </p>
                  {measureStart ? (
                    <span className="text-[11px] font-bold text-amber-400 animate-pulse block">
                      Punkt 1 vald. Klicka på målpunkt...
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400">Klicka på startpunkt för mätning.</span>
                  )}
                </div>
              )}

              {/* Stamp mode selector */}
              {activeTool === 'stamp' && (
                <div className="p-3 bg-rose-950/60 rounded-xl border border-rose-800/80 space-y-2 text-xs">
                  <span className="font-bold text-rose-300 block">Granskningsstämpel (Bluebeam)</span>
                  <select
                    value={selectedStamp}
                    onChange={(e) => setSelectedStamp(e.target.value as any)}
                    className="w-full text-xs p-1.5 rounded bg-slate-900 border border-rose-700 text-white font-bold"
                  >
                    <option value="GODKÄND">GODKÄND FÖR BYGGNATION</option>
                    <option value="FÖR KORREKTUR">FÖR KORREKTUR / SAMORDNING</option>
                    <option value="REVIDERAD">REVIDERAD HANDLING</option>
                    <option value="SBA-GRANSKAD">SBA-GRANSKAD & GODKÄND</option>
                    <option value="VÅRDHYGIEN GODKÄND">VÅRDHYGIEN GODKÄND</option>
                  </select>
                  <p className="text-[11px] text-slate-300">
                    Klicka på ritningen där du vill placera stämpeln med datum och signatur.
                  </p>
                </div>
              )}

              {/* Symbol Palette */}
              {activeTool === 'symbol' && (
                <div className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    2. Symbolbibliotek (Svensk Standard)
                  </span>

                  <div className="space-y-1 text-xs">
                    {/* Passersystem */}
                    <div className="text-[10px] font-bold text-teal-400 pt-1">Passersystem & Lås</div>
                    <button
                      onClick={() => { setSelectedSymbol('taggläsare'); setActiveLayer('passersystem'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'taggläsare' ? 'bg-teal-600/40 text-teal-200 border border-teal-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Nfc className="w-3.5 h-3.5 text-teal-400" />
                        <span>Taggläsare (TL)</span>
                      </div>
                      <span className="text-[10px] font-mono text-teal-400">DESFire</span>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('dorrcentral'); setActiveLayer('passersystem'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'dorrcentral' ? 'bg-teal-600/40 text-teal-200 border border-teal-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
                        <span>Dörrcentral (DC)</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('motorlas'); setActiveLayer('passersystem'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'motorlas' ? 'bg-teal-600/40 text-teal-200 border border-teal-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-teal-400" />
                        <span>Motorlås (ML)</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('cctv_kamera'); setActiveLayer('passersystem'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'cctv_kamera' ? 'bg-teal-600/40 text-teal-200 border border-teal-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-teal-400" />
                        <span>Kamera / CCTV</span>
                      </div>
                    </button>

                    {/* Tele & Port */}
                    <div className="text-[10px] font-bold text-indigo-400 pt-2">Tele, Port & Larm</div>
                    <button
                      onClick={() => { setSelectedSymbol('porttelefon'); setActiveLayer('tele_port'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'porttelefon' ? 'bg-indigo-600/40 text-indigo-200 border border-indigo-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <PhoneCall className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Porttelefon (PT)</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('trygghetslarm'); setActiveLayer('tele_port'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'trygghetslarm' ? 'bg-indigo-600/40 text-indigo-200 border border-indigo-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Trygghetslarm / Demens</span>
                      </div>
                    </button>

                    {/* IT & Network */}
                    <div className="text-[10px] font-bold text-sky-400 pt-2">IT & Nätverk</div>
                    <button
                      onClick={() => { setSelectedSymbol('it_switch'); setActiveLayer('it_natverk'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'it_switch' ? 'bg-sky-600/40 text-sky-200 border border-sky-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-sky-400" />
                        <span>IT-switch (SW)</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('wifi_ap'); setActiveLayer('it_natverk'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'wifi_ap' ? 'bg-sky-600/40 text-sky-200 border border-sky-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 text-sky-400" />
                        <span>WiFi AP</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('serverrack'); setActiveLayer('it_natverk'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'serverrack' ? 'bg-sky-600/40 text-sky-200 border border-sky-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Server className="w-3.5 h-3.5 text-sky-400" />
                        <span>19" Serverrack</span>
                      </div>
                    </button>

                    {/* Brandskydd & SBA */}
                    <div className="text-[10px] font-bold text-rose-400 pt-2">Brandskydd & SBA</div>
                    <button
                      onClick={() => { setSelectedSymbol('rokdetektor'); setActiveLayer('brand_sba'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'rokdetektor' ? 'bg-rose-600/40 text-rose-200 border border-rose-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-rose-400" />
                        <span>Rökdetektor</span>
                      </div>
                    </button>

                    <button
                      onClick={() => { setSelectedSymbol('branddorr_magnet'); setActiveLayer('brand_sba'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'branddorr_magnet' ? 'bg-rose-600/40 text-rose-200 border border-rose-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />
                        <span>Dörrmagnet EI60</span>
                      </div>
                    </button>

                    {/* El & Kraft */}
                    <div className="text-[10px] font-bold text-amber-400 pt-2">El & Kraft</div>
                    <button
                      onClick={() => { setSelectedSymbol('elcentral'); setActiveLayer('el_kraft'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'elcentral' ? 'bg-amber-600/40 text-amber-200 border border-amber-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-400" />
                        <span>Elcentral (EC)</span>
                      </div>
                    </button>

                    {/* VVS & MedGas */}
                    <div className="text-[10px] font-bold text-cyan-400 pt-2">VVS & Medicinska Gaser</div>
                    <button
                      onClick={() => { setSelectedSymbol('syrgas_o2'); setActiveLayer('vvs_medgas'); }}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs cursor-pointer ${
                        selectedSymbol === 'syrgas_o2' ? 'bg-cyan-600/40 text-cyan-200 border border-cyan-500 font-bold' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Droplets className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Syrgasuttag (O2)</span>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Quick status footnote */}
            <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-[11px] text-slate-400 space-y-1">
              <span className="font-bold text-slate-200 block">Fastighetskoppling:</span>
              <p>• Klicka på rum för LEB rumsbeskrivning.</p>
              <p>• Symboler synkas till service & underhåll.</p>
            </div>
          </div>

          {/* CENTER: High-Res CAD Blueprint Canvas with Rooms, Cables & Symbols */}
          <div className="flex-1 bg-slate-950 p-4 overflow-auto flex items-center justify-center relative select-none">
            <div 
              className="relative shadow-2xl rounded-lg overflow-hidden border border-slate-800 transition-transform duration-100"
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
                className="w-full h-full bg-slate-900 cursor-crosshair"
                onClick={handleCanvasClick}
              >
                {/* Background CAD grid */}
                <defs>
                  <pattern id="cad-grid-2" width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#1e293b" strokeWidth="0.5" />
                  </pattern>
                  <pattern id="cad-major-grid-2" width="100" height="100" patternUnits="userSpaceOnUse">
                    <rect width="100" height="100" fill="url(#cad-grid-2)" />
                    <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#334155" strokeWidth="1" />
                  </pattern>
                </defs>
                <rect width="1000" height="650" fill="url(#cad-major-grid-2)" />

                {/* 1. ROOM POLYGONS (LEB Rumszoner layer) */}
                {layers.find(l => l.id === 'rumszoner')?.visible && rooms.map(room => {
                  const isSelected = selectedRoom?.id === room.id;
                  let fillColor = 'rgba(139, 92, 246, 0.08)';
                  if (room.category === 'Vård & Boende') fillColor = 'rgba(56, 189, 248, 0.12)';
                  else if (room.category === 'Gemensamt & Kök') fillColor = 'rgba(16, 185, 129, 0.12)';
                  else if (room.category === 'Teknik & Förråd') fillColor = 'rgba(245, 158, 11, 0.12)';
                  else if (room.category === 'Personal & Adm') fillColor = 'rgba(99, 102, 241, 0.12)';

                  const pts = room.polygonCoords.map(p => `${p.x},${p.y}`).join(' ');

                  return (
                    <g 
                      key={room.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedRoom(room);
                        setSidebarTab('rooms');
                      }}
                      className="cursor-pointer group"
                    >
                      <polygon
                        points={pts}
                        fill={isSelected ? 'rgba(45, 212, 191, 0.25)' : fillColor}
                        stroke={isSelected ? '#2dd4bf' : 'transparent'}
                        strokeWidth={isSelected ? '2' : '0'}
                        className="transition-colors hover:fill-teal-500/20"
                      />
                    </g>
                  );
                })}

                {/* Building Structure Walls */}
                <rect x="50" y="50" width="900" height="550" fill="none" stroke="#94a3b8" strokeWidth="6" rx="4" />
                <line x1="50" y1="200" x2="950" y2="200" stroke="#64748b" strokeWidth="3" />
                <line x1="50" y1="450" x2="950" y2="450" stroke="#64748b" strokeWidth="3" />

                {/* Vertical Room Partitions */}
                <line x1="220" y1="50" x2="220" y2="200" stroke="#64748b" strokeWidth="3" />
                <line x1="390" y1="50" x2="390" y2="200" stroke="#64748b" strokeWidth="3" />
                <line x1="560" y1="50" x2="560" y2="200" stroke="#64748b" strokeWidth="3" />
                <line x1="730" y1="50" x2="730" y2="200" stroke="#64748b" strokeWidth="3" />

                <line x1="350" y1="450" x2="350" y2="600" stroke="#64748b" strokeWidth="3" />
                <line x1="650" y1="450" x2="650" y2="600" stroke="#64748b" strokeWidth="3" />
                <line x1="800" y1="450" x2="800" y2="600" stroke="#64748b" strokeWidth="3" />

                {/* Door openings and swing arcs */}
                <path d="M 50 500 A 40 40 0 0 1 90 540" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3,3" />
                <line x1="50" y1="500" x2="50" y2="540" stroke="#38bdf8" strokeWidth="3" />
                <path d="M 130 200 A 30 30 0 0 1 160 170" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3,3" />
                <path d="M 300 200 A 30 30 0 0 1 330 170" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3,3" />
                <path d="M 470 200 A 30 30 0 0 1 500 170" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3,3" />
                <path d="M 640 200 A 30 30 0 0 1 670 170" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3,3" />

                {/* Room Labels & Dimensions */}
                <g fill="#94a3b8" fontSize="11" fontFamily="monospace" fontWeight="bold">
                  <text x="70" y="80">RUM 201</text>
                  <text x="70" y="95" fontSize="9" fill="#64748b">28.5 m² • Badrum RWC</text>

                  <text x="240" y="80">RUM 202</text>
                  <text x="240" y="95" fontSize="9" fill="#64748b">28.5 m² • Badrum RWC</text>

                  <text x="410" y="80">MEDICINFÖRRÅD 203</text>
                  <text x="410" y="95" fontSize="9" fill="#64748b">16.0 m² • Skyddsklass 2</text>

                  <text x="580" y="80">RUM 204</text>
                  <text x="580" y="95" fontSize="9" fill="#64748b">28.5 m² • Taklyft 250kg</text>

                  <text x="750" y="80">RUM 205</text>
                  <text x="750" y="95" fontSize="9" fill="#64748b">28.5 m² • Demensanpassat</text>

                  <text x="430" y="320" fontSize="14" fill="#cbd5e1" letterSpacing="3">VANDRINGSGÅNG / KORRIDOR</text>
                  <text x="430" y="340" fontSize="10" fill="#64748b">Bredd: 2.40 m • Akustikklass A</text>

                  <text x="70" y="480">GEMENSAMT DAGRUM & KÖK</text>
                  <text x="70" y="495" fontSize="9" fill="#64748b">75.0 m² • Sinnestimulerande</text>

                  <text x="370" y="480">PERSONALRUM & EXPEDITION</text>
                  <text x="370" y="495" fontSize="9" fill="#64748b">38.0 m² • Larmövervakning</text>

                  <text x="670" y="480">K-RUM 212</text>
                  <text x="670" y="495" fontSize="9" fill="#64748b">Korskoppling IT/Tele</text>

                  <text x="820" y="480">ELRUM 210</text>
                  <text x="820" y="495" fontSize="9" fill="#64748b">Elcentral & UPS</text>

                  <text x="60" y="580" fill="#38bdf8">HUVUDENTRÉ AVD 2B</text>
                </g>

                {/* 2. CABLE ROUTES (Visio Layer) */}
                {layers.find(l => l.id === 'kablar_strak')?.visible && cables.map(cable => (
                  <g key={cable.id} className="cursor-pointer">
                    <path
                      d={pointsToSvgPath(cable.points)}
                      fill="none"
                      stroke={cable.color}
                      strokeWidth="2.5"
                      strokeDasharray="4,2"
                    />
                    <text
                      x={(cable.points[1]?.x * 1000) / 100 || 500}
                      y={(cable.points[1]?.y * 650) / 100 - 6 || 300}
                      fill={cable.color}
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {cable.label}
                    </text>
                  </g>
                ))}

                {/* In progress cable line */}
                {isRoutingCable && cablePoints.length > 0 && (
                  <path
                    d={pointsToSvgPath(cablePoints)}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="3"
                    strokeDasharray="3,3"
                  />
                )}

                {/* 3. MEASUREMENT LINES (Ruler tool) */}
                {layers.find(l => l.id === 'anteckningar')?.visible && measurements.map(m => (
                  <g key={m.id}>
                    <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} stroke="#f59e0b" strokeWidth="2" strokeDasharray="3,2" />
                    <circle cx={m.x1} cy={m.y1} r="3" fill="#f59e0b" />
                    <circle cx={m.x2} cy={m.y2} r="3" fill="#f59e0b" />
                    <rect x={(m.x1 + m.x2) / 2 - 35} y={(m.y1 + m.y2) / 2 - 14} width="70" height="18" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="1" />
                    <text x={(m.x1 + m.x2) / 2} y={(m.y1 + m.y2) / 2 - 1} fill="#fbbf24" fontSize="9" fontWeight="bold" textAnchor="middle">
                      {m.label}
                    </text>
                  </g>
                ))}

                {/* 4. RENDER ANNOTATIONS BY VISIBLE LAYER */}
                {annotations.map(ann => {
                  const layerConfig = layers.find(l => l.id === ann.layer);
                  if (!layerConfig || !layerConfig.visible) return null;

                  const isSelected = selectedAnnotationId === ann.id;
                  const xPos = (ann.x * 1000) / 100;
                  const yPos = (ann.y * 650) / 100;

                  // Render Approval Stamps (Bluebeam style)
                  if (ann.type === 'stamp') {
                    const stampColor = ann.stampType === 'GODKÄND' ? '#16a34a' : ann.stampType === 'FÖR KORREKTUR' ? '#d97706' : '#dc2626';
                    return (
                      <g
                        key={ann.id}
                        onClick={(e) => { e.stopPropagation(); setSelectedAnnotationId(ann.id); }}
                        className="cursor-pointer group select-none"
                      >
                        <rect
                          x={xPos - 80}
                          y={yPos - 25}
                          width="160"
                          height="50"
                          rx="6"
                          fill="rgba(15, 23, 42, 0.9)"
                          stroke={stampColor}
                          strokeWidth="2.5"
                          strokeDasharray="4,2"
                        />
                        <text x={xPos} y={yPos - 6} fill={stampColor} fontSize="11" fontWeight="extrabold" textAnchor="middle" letterSpacing="1">
                          {ann.stampType}
                        </text>
                        <text x={xPos} y={yPos + 8} fill="#94a3b8" fontSize="8" textAnchor="middle">
                          {ann.stampSign}
                        </text>
                        <text x={xPos} y={yPos + 18} fill="#64748b" fontSize="7" textAnchor="middle" fontStyle="italic">
                          {ann.notes}
                        </text>
                      </g>
                    );
                  }

                  // Render Clouds / Freehand
                  if (ann.type === 'cloud' && ann.points && ann.points.length > 0) {
                    const scaledPoints = ann.points.map(p => ({ x: (p.x * 1000) / 100, y: (p.y * 650) / 100 }));
                    return (
                      <g 
                        key={ann.id} 
                        onClick={(e) => { e.stopPropagation(); setSelectedAnnotationId(ann.id); }}
                        className="cursor-pointer"
                      >
                        <path
                          d={pointsToSvgPath(scaledPoints)}
                          fill="rgba(225, 29, 72, 0.15)"
                          stroke="#e11d48"
                          strokeWidth="2.5"
                          strokeDasharray="6,4"
                        />
                        <text x={xPos} y={yPos} fill="#f43f5e" fontSize="10" fontWeight="bold" textAnchor="middle">
                          {ann.label}
                        </text>
                      </g>
                    );
                  }

                  // Render Text notes
                  if (ann.type === 'text') {
                    return (
                      <g
                        key={ann.id}
                        onClick={(e) => { e.stopPropagation(); setSelectedAnnotationId(ann.id); }}
                        className="cursor-pointer group"
                      >
                        <rect
                          x={xPos - 5}
                          y={yPos - 18}
                          width={(ann.label?.length || 10) * 7 + 16}
                          height="24"
                          rx="4"
                          fill="#1e293b"
                          stroke={isSelected ? '#38bdf8' : '#475569'}
                          strokeWidth="1.5"
                        />
                        <text x={xPos + 4} y={yPos - 2} fill="#f1f5f9" fontSize="10" fontWeight="bold">
                          {ann.label}
                        </text>
                      </g>
                    );
                  }

                  // Render Installation Symbols
                  return (
                    <g
                      key={ann.id}
                      onClick={(e) => { e.stopPropagation(); setSelectedAnnotationId(ann.id); }}
                      className="cursor-pointer group"
                    >
                      {/* Glow circle if selected */}
                      {isSelected && (
                        <circle
                          cx={xPos}
                          cy={yPos}
                          r="18"
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="2"
                          strokeDasharray="4,2"
                          className="animate-spin"
                        />
                      )}

                      {/* Main symbol badge circle */}
                      <circle
                        cx={xPos}
                        cy={yPos}
                        r="12"
                        fill={ann.color || '#0d9488'}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                        className="drop-shadow-md group-hover:scale-110 transition-transform"
                      />

                      {/* Text label underneath symbol */}
                      <text
                        x={xPos}
                        y={yPos + 22}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="9"
                        fontWeight="bold"
                        className="drop-shadow-sm font-mono pointer-events-none"
                      >
                        {ann.label}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Architect Title Block (Stämpelruta) in lower right corner */}
              <div className="absolute bottom-2 right-2 bg-slate-900/90 border border-slate-700/80 p-2.5 rounded-lg text-[10px] font-mono text-slate-300 w-64 shadow-lg backdrop-blur-xs space-y-0.5 pointer-events-none">
                <div className="text-[11px] font-bold text-teal-400">REGION VÅRDFASTIGHETER</div>
                <div className="text-white font-semibold">Äldreboende Eken - Boendeenhet 2B</div>
                <div className="text-slate-400">Handling: Plan 2 Relationshandling A-40.1</div>
                <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800">
                  <span>Skala: 1:100</span>
                  <span>Rev: {document.version}</span>
                  <span>Datum: 2026-03</span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT SIDEBAR: Multi-Tab Controller (Lager / LEB Rumsbok / BOM Apparatlista / Kabelstråk) */}
          <div
            className={`${
              mobilePanel === 'right'
                ? 'flex absolute inset-y-0 right-0 z-30 shadow-2xl'
                : 'hidden'
            } lg:static lg:flex lg:shadow-none w-84 max-w-[90vw] bg-slate-900 border-l border-slate-800 flex-col justify-between shrink-0 overflow-hidden`}
          >
            
            {/* Sidebar Tab Navigator */}
            <div className="p-2 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-1 text-xs">
              <button
                onClick={() => setSidebarTab('layers')}
                className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                  sidebarTab === 'layers' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                Lager ({layers.length})
              </button>
              <button
                onClick={() => setSidebarTab('rooms')}
                className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                  sidebarTab === 'rooms' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                Rumsbok ({rooms.length})
              </button>
              <button
                onClick={() => setSidebarTab('bom')}
                className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                  sidebarTab === 'bom' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                Apparater ({annotations.length})
              </button>
              <button
                onClick={() => setSidebarTab('cables')}
                className={`flex-1 py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                  sidebarTab === 'cables' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                Kablar ({cables.length})
              </button>
            </div>

            {/* Content area based on tab */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              
              {/* TAB 1: LAYERS CONTROLLER */}
              {sidebarTab === 'layers' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-teal-400" />
                      <span>Ritningslager</span>
                    </span>
                    <span className="text-[10px] text-slate-400">Släck/Tänd</span>
                  </div>

                  <div className="space-y-1.5">
                    {layers.map(layer => {
                      const isActive = activeLayer === layer.id;

                      return (
                        <div
                          key={layer.id}
                          onClick={() => setActiveLayer(layer.id)}
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            isActive ? 'bg-slate-800 border-teal-500 shadow-xs' : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: layer.color }} />
                            <div className="truncate">
                              <p className={`text-xs font-bold truncate ${isActive ? 'text-white' : 'text-slate-300'}`}>
                                {layer.name}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">{layer.description}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                              {layer.itemCount}
                            </span>
                            <IconActionButton
                              onClick={() => toggleLayerLock(layer.id)}
                              className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${layer.locked ? 'text-amber-400' : 'text-slate-500'}`}
                              title={layer.locked ? 'Låst' : 'Upplåst'}
                            >
                              {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                            </IconActionButton>
                            <IconActionButton action="preview"
                              onClick={() => toggleLayerVisibility(layer.id)}
                              className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${layer.visible ? 'text-teal-400' : 'text-slate-600'}`}
                              title={layer.visible ? 'Dölj lager' : 'Visa lager'}
                            >
                              {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </IconActionButton>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: LEB RUMSBOK (SPACE & ROOM MANAGEMENT) */}
              {sidebarTab === 'rooms' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Home className="w-4 h-4 text-purple-400" />
                      <span>LEB Rumsdatabas (Plan 2)</span>
                    </span>
                    <span className="text-[10px] text-purple-300 font-mono">
                      Totalt: {rooms.reduce((acc, r) => acc + r.areaM2, 0)} m²
                    </span>
                  </div>

                  {selectedRoom ? (
                    /* Detailed Room Data Sheet */
                    <div className="bg-slate-800 p-4 rounded-xl border border-teal-500 space-y-3 text-xs">
                      <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                        <div>
                          <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-teal-900 text-teal-300">
                            Rum {selectedRoom.roomNumber}
                          </span>
                          <h4 className="text-sm font-bold text-white mt-1">{selectedRoom.name}</h4>
                        </div>
                        <IconActionButton action="close" onClick={() => setSelectedRoom(null)} className="text-slate-400 hover:text-white p-1">
                          <X className="w-4 h-4" />
                        </IconActionButton>
                      </div>

                      <div className="space-y-1.5 text-slate-300 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Verksamhet:</span>
                          <span className="font-semibold text-white">{selectedRoom.assignedUnit}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Golvarea (LOA):</span>
                          <span className="font-bold text-teal-300">{selectedRoom.areaM2} m²</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Rumshöjd:</span>
                          <span>{selectedRoom.ceilingHeightM} m</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Golvmaterial:</span>
                          <span className="truncate max-w-[170px]" title={selectedRoom.floorMaterial}>{selectedRoom.floorMaterial}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Belysningskrav:</span>
                          <span className="truncate max-w-[170px]" title={selectedRoom.lightingType}>{selectedRoom.lightingType}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Luftflöde tilluft:</span>
                          <span className="font-mono">{selectedRoom.ventilationFlowLs} l/s</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Tillgänglighetsgodkänd:</span>
                          <span className="text-emerald-400 font-bold">{selectedRoom.accessibilityApproved ? 'Ja (Boverket)' : 'Ej krav'}</span>
                        </div>
                      </div>

                      {selectedRoom.notes && (
                        <div className="p-2 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-300 italic">
                          "{selectedRoom.notes}"
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Rooms list */
                    <div className="space-y-1.5 text-xs">
                      {rooms.map(room => (
                        <div
                          key={room.id}
                          onClick={() => setSelectedRoom(room)}
                          className="p-2.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 border border-slate-800 hover:border-purple-500 transition-all cursor-pointer flex items-center justify-between"
                        >
                          <div>
                            <span className="font-mono text-[10px] text-purple-400 font-bold mr-1.5">
                              #{room.roomNumber}
                            </span>
                            <span className="font-bold text-slate-200">{room.name}</span>
                            <p className="text-[10px] text-slate-400">{room.category} • {room.areaM2} m²</p>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 font-semibold">
                            {room.areaM2} m²
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: APPARATLISTA & ASSET MANAGEMENT */}
              {sidebarTab === 'bom' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Tag className="w-4 h-4 text-teal-400" />
                      <span>Apparat- & Driftkort (LEB)</span>
                    </span>
                    <span className="text-[10px] text-teal-300 font-mono">
                      {annotations.length} apparater
                    </span>
                  </div>

                  {selectedAnnotation ? (
                    <div className="p-3.5 rounded-xl bg-slate-800 border border-teal-500 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                        <div className="flex items-center gap-2">
                          {renderSymbolIcon(selectedAnnotation.symbolType)}
                          <span className="font-bold text-white uppercase">{selectedAnnotation.label}</span>
                        </div>
                        <IconActionButton action="close" onClick={() => setSelectedAnnotationId(null)} className="text-slate-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </IconActionButton>
                      </div>

                      <div className="space-y-1 text-[11px] text-slate-300">
                        {selectedAnnotation.modelNumber && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Fabrikat / Modell:</span>
                            <span className="font-semibold text-white">{selectedAnnotation.modelNumber}</span>
                          </div>
                        )}
                        {selectedAnnotation.ipAddress && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">IP-adress / VLAN:</span>
                            <span className="font-mono text-sky-400">{selectedAnnotation.ipAddress}</span>
                          </div>
                        )}
                        {selectedAnnotation.nextInspectionDate && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Nästa SBA/Service:</span>
                            <span className="font-bold text-amber-400">{selectedAnnotation.nextInspectionDate}</span>
                          </div>
                        )}
                        {selectedAnnotation.notes && (
                          <div className="p-2 rounded bg-slate-900 border border-slate-700 mt-1 italic text-slate-300">
                            "{selectedAnnotation.notes}"
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-700 flex justify-between">
                        <IconActionButton action="add"
                          onClick={async () => {
                            try {
                              await api.createTask({
                                projectId: document.projectId,
                                title: `Kontroll & service: ${selectedAnnotation.label}`,
                                description: `Skapad från ritning ${document.title} (${selectedAnnotation.modelNumber || selectedAnnotation.layer}).`,
                                assignedTo: 'Passagesamordnare',
                                priority: 'Medium',
                                status: 'Att göra',
                              });
                              setViewerNotice({
                                kind: 'ok',
                                text: `Uppgift i Kanban skapad för ${selectedAnnotation.label}.`,
                              });
                            } catch {
                              setViewerNotice({
                                kind: 'err',
                                text: `Kunde inte skapa uppgift för ${selectedAnnotation.label}.`,
                              });
                            }
                          }}
                          className="flex items-center gap-1 text-[11px] text-teal-400 hover:underline cursor-pointer"
                        >
                          <CheckSquare className="w-3.5 h-3.5" />
                          <span>Skapa underhållsärende</span>
                        </IconActionButton>
                        <PurgeOnly><IconActionButton action="delete"
                          onClick={() => handleDeleteAnnotation(selectedAnnotation.id)}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          title="Ta bort symbol"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconActionButton></PurgeOnly>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {annotations.map(ann => (
                        <div
                          key={ann.id}
                          onClick={() => setSelectedAnnotationId(ann.id)}
                          className="p-2.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 border border-slate-800 hover:border-teal-500 transition-all cursor-pointer flex items-center justify-between"
                        >
                          <div className="flex items-center gap-2">
                            {renderSymbolIcon(ann.symbolType)}
                            <div>
                              <p className="font-bold text-white">{ann.label}</p>
                              <p className="text-[10px] text-slate-400">{ann.modelNumber || ann.layer}</p>
                            </div>
                          </div>
                          {ann.ipAddress && (
                            <span className="text-[10px] font-mono text-sky-400">{ann.ipAddress}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: KABELSTRÅK (VISIO) */}
              {sidebarTab === 'cables' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Network className="w-4 h-4 text-emerald-400" />
                      <span>Ledningsdragning (Visio)</span>
                    </span>
                    <span className="text-[10px] text-emerald-300 font-mono">
                      {Math.round(cables.reduce((acc, c) => acc + c.lengthMeters, 0))} m totalt
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {cables.map(c => (
                      <div key={c.id} className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">{c.label}</span>
                          <span className="font-mono text-emerald-400 font-bold">{c.lengthMeters} m</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Typ: {c.cableType}</span>
                          <span>{c.points.length} brytpunkter</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sidebar Bottom Export Actions */}
            <div className="p-3 border-t border-slate-800 bg-slate-900 space-y-2 shrink-0">
              <IconActionButton action="export"
                onClick={() => {
                  const csvRows = [
                    'Rumsnr;Namn;Kategori;Area_m2;Takhöjd_m;Golv;Väggfärg;Avdelning;Notering',
                    ...rooms.map(
                      (r) =>
                        `${r.roomNumber};${r.name};${r.category};${r.areaM2};${r.ceilingHeightM};${r.floorMaterial};${r.wallColor};${r.assignedUnit};${(r.notes || '').replace(/;/g, ',')}`
                    ),
                  ];
                  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = window.document.createElement('a');
                  a.href = url;
                  a.download = `LEB-Rumsdatabas-${document.id}.csv`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  setViewerNotice({
                    kind: 'ok',
                    text: `LEB Rumsdatabas exporterad (${rooms.length} rum, ${rooms.reduce((acc, r) => acc + r.areaM2, 0)} m² LOA).`,
                  });
                }}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer border border-slate-700"
              >
                <Table className="w-3.5 h-3.5 text-purple-400" />
                <span>Exportera Rumsdatabas (LEB)</span>
              </IconActionButton>

              <IconActionButton action="export"
                onClick={() => {
                  const entries = Object.entries(installationSummary);
                  const csvRows = [
                    'Symboltyp;Antal',
                    ...entries.map(([k, v]) => `${k};${v}`),
                  ];
                  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = window.document.createElement('a');
                  a.href = url;
                  a.download = `Apparatlista-BOM-${document.id}.csv`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  setViewerNotice({
                    kind: 'ok',
                    text: `Apparatlista (BOM) exporterad (${entries.length} symboltyper).`,
                  });
                }}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer border border-slate-700"
              >
                <Download className="w-3.5 h-3.5 text-teal-400" />
                <span>Exportera Apparatlista (BOM)</span>
              </IconActionButton>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL: Place Symbol Designation & Asset Data */}
      {isAddingSymbolModal && typeof window !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-2xl text-white">
            <div className="flex items-center justify-between border-b border-slate-700 pb-2">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-teal-600/30 text-teal-400">
                  {renderSymbolIcon(selectedSymbol)}
                </span>
                <h4 className="text-sm font-bold capitalize">Placera {selectedSymbol}</h4>
              </div>
              <IconActionButton action="close" onClick={() => setIsAddingSymbolModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">ID / Beteckning *</label>
                  <input
                    type="text"
                    required
                    value={symbolLabelInput}
                    onChange={(e) => setSymbolLabelInput(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono"
                    placeholder="TL-201"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">IP-adress (om tillämpligt)</label>
                  <input
                    type="text"
                    value={symbolIpInput}
                    onChange={(e) => setSymbolIpInput(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono"
                    placeholder="192.0.2.20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Fabrikat / Modell (LEB Driftkort)</label>
                <input
                  type="text"
                  value={symbolModelInput}
                  onChange={(e) => setSymbolModelInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white"
                  placeholder="T.ex. Vanderbilt V42 / Cisco Catalyst 9300"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Teknisk notering / Montageanvisning</label>
                <textarea
                  rows={2}
                  value={symbolNotesInput}
                  onChange={(e) => setSymbolNotesInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white"
                  placeholder="Placering i undertak, matning från EC-02..."
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Nästa SBA/Tillsynsdatum</label>
                <input
                  type="date"
                  value={symbolNextInspection}
                  onChange={(e) => setSymbolNextInspection(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-700">
              <button
                onClick={handleConfirmAddSymbol}
                className="ds-btn-primary cursor-pointer"
              >
                Placera
              </button>
            </div>
          </div>
        </div>
        , window.document.body
      )}

      {/* MODAL: Place Text Note */}
      {isAddingTextModal && typeof window !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl text-white">
            <div className="flex items-center justify-between border-b border-slate-700 pb-2">
              <h4 className="text-sm font-bold flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-teal-400" />
                <span>Lägg till textanteckning</span>
              </h4>
              <IconActionButton action="close" onClick={() => setIsAddingTextModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">Textrubrik / Notis *</label>
                <input
                  type="text"
                  required
                  value={textLabelInput}
                  onChange={(e) => setTextLabelInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono"
                  placeholder="T.ex. Kanalisation i undertak"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Förtydligande</label>
                <textarea
                  rows={3}
                  value={textNotesInput}
                  onChange={(e) => setTextNotesInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                  placeholder="Skriv instruktion till entreprenör eller besiktningsman..."
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-700">
              <button
                onClick={() => {
                  if (!pendingTextPos || !textLabelInput.trim()) return;
                  const newAnn: DrawingAnnotation = {
                    id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                    documentId: document.id,
                    layer: 'anteckningar',
                    type: 'text',
                    label: textLabelInput.trim(),
                    notes: textNotesInput.trim(),
                    x: pendingTextPos.x,
                    y: pendingTextPos.y,
                    color: '#64748b',
                    createdAt: new Date().toISOString(),
                    createdBy: 'Lokalsamordnare'
                  };
                  setAnnotations(prev => [...prev, newAnn]);
                  setHasUnsavedChanges(true);
                  setIsAddingTextModal(false);
                  setPendingTextPos(null);
                }}
                className="ds-btn-primary cursor-pointer"
              >
                Spara
              </button>
            </div>
          </div>
        </div>
        , window.document.body
      )}
    </div>
    , window.document.body
  ) : null;
};
