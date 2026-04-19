import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { WikiEntry, CharacterRuntimeState, RelationshipMatrix, MapState, MapLocation, MapTile } from '../types';
import { 
    HelpCircle, MapPin, Plus, Settings, X, Edit2, Trash2, 
    Home, Coffee, Trees, Building, Warehouse, Skull, Church, 
    School, Store, Ghost, Castle, Factory, Info, Landmark,
    Axe, Bed, Book, Briefcase, Car, ChefHat, GraduationCap,
    Hospital, Library, Microscope, Music, Pill, ShoppingBag,
    TowerControl, TrainFront, Utensils, Waves, Wine, Zap
} from 'lucide-react';

const ICON_MAP: Record<string, any> = {
    Home, Coffee, Trees, Building, Warehouse, Skull, Church, 
    School, Store, Ghost, Castle, Factory, Info, Landmark,
    Axe, Bed, Book, Briefcase, Car, ChefHat, GraduationCap,
    Hospital, Library, Microscope, Music, Pill, ShoppingBag,
    TowerControl, TrainFront, Utensils, Waves, Wine, Zap
};

interface WorldMapProps {
    sessionLocations: MapLocation[];
    inhabitants: WikiEntry[];
    states: Record<string, CharacterRuntimeState>;
    mapState?: MapState;
    onUpdateMapState: (state: MapState) => void;
    onSelectCharacter: (char: WikiEntry) => void;
}

export const WorldMap: React.FC<WorldMapProps> = ({
    sessionLocations,
    inhabitants,
    states,
    mapState,
    onUpdateMapState,
    onSelectCharacter
}) => {
    const [isCustomizing, setIsCustomizing] = useState(false);
    const [newLocName, setNewLocName] = useState('');
    const [newLocType, setNewLocType] = useState('Public');

    const defaultMapState: MapState = mapState || {
        locations: sessionLocations,
        grid: Array.from({ length: 10 }, (_, y) => 
            Array.from({ length: 10 }, (_, x) => ({
                id: `tile-${x}-${y}`,
                name: `Plot ${x}-${y}`,
                type: 'Grass',
                x, y
            }))
        ),
        timeOfDay: 480, 
        day: 1,
        speedMultiplier: 1,
        isPaused: true
    };

    const handleAddLocation = () => {
        if (!newLocName.trim()) return;
        const newLoc: MapLocation = {
            id: crypto.randomUUID(),
            name: newLocName,
            type: newLocType,
            x: Math.floor(Math.random() * 10),
            y: Math.floor(Math.random() * 10),
            icon: 'Building'
        };
        onUpdateMapState({
            ...defaultMapState,
            locations: [...defaultMapState.locations, newLoc]
        });
        setNewLocName('');
    };

    const handleRemoveLocation = (id: string) => {
        onUpdateMapState({
            ...defaultMapState,
            locations: defaultMapState.locations.filter(l => l.id !== id)
        });
    };

    const handleTogglePause = () => {
        onUpdateMapState({
            ...defaultMapState,
            isPaused: !defaultMapState.isPaused
        });
    };

    const getTileColor = (type: MapTile['type']) => {
        switch (type) {
            case 'Grass': return 'bg-emerald-100';
            case 'Sand': return 'bg-amber-100';
            case 'Road': return 'bg-gray-200';
            case 'Path': return 'bg-orange-50';
            case 'Floor': return 'bg-slate-200';
            case 'Water': return 'bg-blue-200';
            case 'Wall': return 'bg-gray-400';
            default: return 'bg-white';
        }
    };

    return (
        <div className="flex flex-col h-full bg-slate-50 border border-gray-200 shadow-sm overflow-hidden rounded-lg">
            {/* Header / Controls */}
            <div className="flex justify-between items-center p-3 bg-white border-b border-gray-200 z-10">
                <div className="flex items-center gap-2">
                    <MapPin size={18} className="text-[#990000]"/>
                    <h2 className="font-bold text-gray-800">Visual World</h2>
                    <span className="text-[10px] font-mono bg-gray-100 px-2 py-1 ml-2 text-gray-600 rounded-sm">
                        Day {defaultMapState.day} • {Math.floor(defaultMapState.timeOfDay / 60).toString().padStart(2, '0')}:{(defaultMapState.timeOfDay % 60).toString().padStart(2, '0')}
                    </span>
                    {defaultMapState.theme && <span className="text-[10px] text-gray-400 italic">"{defaultMapState.theme}"</span>}
                </div>
                <div className="flex items-center gap-2">
                    <button 
                        onClick={handleTogglePause}
                        className={`text-[10px] px-3 py-1 font-bold rounded-sm transition-all ` + (defaultMapState.isPaused ? "bg-red-50 text-red-600 hover:bg-red-100" : "bg-green-50 text-green-600 hover:bg-green-100")}
                    >
                        {defaultMapState.isPaused ? "PAUSED" : "LIVE"}
                    </button>
                    <button 
                        onClick={() => setIsCustomizing(!isCustomizing)}
                        className="p-1 px-3 bg-gray-50 hover:bg-gray-100 text-gray-500 text-[10px] font-bold border border-gray-200"
                    >
                        <Settings size={12}/>
                    </button>
                </div>
            </div>

            {/* Customization Drawer */}
            {isCustomizing && (
                <div className="p-4 bg-white border-b border-gray-200 shadow-inner flex flex-col gap-3 z-10 anim-fade-down">
                    <h3 className="font-bold text-xs text-gray-400 uppercase tracking-widest">Map Configuration</h3>
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            type="text"
                            value={newLocName}
                            onChange={(e) => setNewLocName(e.target.value)}
                            placeholder="Add point of interest..."
                            className="p-2 border border-gray-200 text-xs flex-1 outline-none bg-gray-50"
                        />
                        <select
                            value={newLocType}
                            onChange={(e) => setNewLocType(e.target.value)}
                            className="p-2 border border-gray-200 text-xs outline-none bg-gray-50"
                        >
                            <option value="Public">Public</option>
                            <option value="Commercial">Commercial</option>
                            <option value="Residential">Residential</option>
                            <option value="Work">Corporate</option>
                        </select>
                        <button 
                            onClick={handleAddLocation}
                            className="bg-[#990000] text-white p-2 px-4 text-xs font-bold hover:bg-red-800 transition-colors"
                        >
                            <Plus size={14}/>
                        </button>
                    </div>
                </div>
            )}

            {/* Grid Area */}
            <div className="flex-1 overflow-auto bg-slate-100 p-8 flex items-center justify-center min-h-[500px]">
                <div 
                    className="grid grid-cols-10 grid-rows-10 bg-white shadow-2xl relative"
                    style={{ 
                        width: '600px', 
                        height: '600px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(10, 1fr)',
                        gridTemplateRows: 'repeat(10, 1fr)'
                    }}
                >
                    {/* Render Tiles */}
                    {defaultMapState.grid.flat().map((tile) => (
                        <div 
                            key={tile.id}
                            title={tile.name}
                            className={`border border-black/5 flex flex-col items-center justify-center relative group ${getTileColor(tile.type)}`}
                        >
                            <span className="text-[6px] text-black/5 absolute top-0.5 left-0.5 font-mono">{tile.name}</span>
                        </div>
                    ))}

                    {/* Render Locations */}
                    {defaultMapState.locations.map(loc => {
                        const Icon = ICON_MAP[loc.icon || 'MapPin'] || MapPin;
                        const charsHere = inhabitants.filter(c => states[c.id]?.locationId === loc.id);

                        return (
                            <div 
                                key={loc.id} 
                                style={{ 
                                    gridColumnStart: loc.x + 1, 
                                    gridRowStart: loc.y + 1,
                                    gridColumnEnd: `span ${loc.width || 1}`,
                                    gridRowEnd: `span ${loc.height || 1}`
                                }}
                                className="z-10 group/loc"
                            >
                                <div className="w-full h-full flex flex-col items-center justify-center p-1 bg-white/40 backdrop-blur-sm border-2 border-transparent hover:border-[#990000]/30 transition-all cursor-pointer relative">
                                    <Icon size={32} className="text-[#990000]/80 mb-1" strokeWidth={1.5} />
                                    <span className="text-[10px] font-bold text-gray-800 truncate px-1 max-w-full bg-white/80 shadow-sm border border-black/5">{loc.name}</span>
                                    
                                    {isCustomizing && (
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleRemoveLocation(loc.id); }}
                                            className="absolute -top-2 -right-2 bg-red-600 text-white p-1 rounded-full opacity-0 group-hover/loc:opacity-100 shadow-xl"
                                        >
                                            <Trash2 size={8}/>
                                        </button>
                                    )}

                                    {/* HUD for characters here */}
                                    <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 flex -space-x-1">
                                        {charsHere.map(c => (
                                            <div 
                                                key={c.id}
                                                className="w-5 h-5 rounded-full border border-white bg-white shadow-sm overflow-hidden hover:z-20 hover:scale-125 transition-all cursor-help"
                                                onClick={(e) => { e.stopPropagation(); onSelectCharacter(c); }}
                                                title={`${c.name} is here`}
                                            >
                                                {c.appearance?.baseImage ? (
                                                    <img src={c.appearance.baseImage} className="w-full h-full object-cover" />
                                                ) : (
                                                    <div className="w-full h-full bg-slate-200 text-[8px] flex items-center justify-center font-bold">
                                                        {c.name.charAt(0)}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {/* Character Markers (Specifically for those not at a location but on a tile) */}
                    {inhabitants.filter(c => !states[c.id]?.locationId && states[c.id]?.currentTileId).map(c => {
                        const tileId = states[c.id].currentTileId;
                        const tile = defaultMapState.grid.flat().find(t => t.id === tileId);
                        if (!tile) return null;

                        return (
                            <motion.div 
                                key={`marker-${c.id}`}
                                layoutId={`char-${c.id}`}
                                style={{ 
                                    gridColumnStart: tile.x + 1, 
                                    gridRowStart: tile.y + 1,
                                }}
                                className="z-20 flex items-center justify-center pointer-events-none"
                            >
                                <button
                                    onClick={(e) => { e.stopPropagation(); onSelectCharacter(c); }}
                                    className="w-8 h-8 rounded-full border-2 border-[#990000] bg-white shadow-xl overflow-hidden hover:scale-110 transition-transform pointer-events-auto"
                                    title={`${c.name} is at ${tile.name}`}
                                >
                                    {c.appearance?.baseImage ? (
                                        <img src={c.appearance.baseImage} className="w-full h-full object-cover" />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center bg-gray-100 text-[10px] font-bold text-[#990000]">
                                            {c.name.charAt(0)}
                                        </div>
                                    )}
                                </button>
                            </motion.div>
                        );
                    })}
                </div>
            </div>

            {/* Footer / Info */}
            <div className="p-2 px-4 bg-white border-t border-gray-200 flex justify-between items-center text-[10px] text-gray-400">
                <div className="flex gap-4">
                    <span className="flex items-center gap-1"><Home size={10}/> Residential</span>
                    <span className="flex items-center gap-1"><Wine size={10}/> Leisure</span>
                    <span className="flex items-center gap-1"><Briefcase size={10}/> Commercial</span>
                </div>
                <div>{inhabitants.length} Active Inhabitants</div>
            </div>
        </div>
    );
};

