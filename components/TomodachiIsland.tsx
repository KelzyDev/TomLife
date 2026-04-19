
import React from 'react';
import { motion } from 'framer-motion';
import { WikiEntry, CharacterRuntimeState, RelationshipMatrix } from '../types';
import { HelpCircle, Heart, Users, MapPin } from 'lucide-react';

interface TomodachiIslandProps {
    inhabitants: WikiEntry[];
    states: Record<string, CharacterRuntimeState>;
    relationships: RelationshipMatrix;
    onSelectCharacter: (char: WikiEntry) => void;
}

export const TomodachiIsland: React.FC<TomodachiIslandProps> = ({
    inhabitants,
    states,
    relationships,
    onSelectCharacter
}) => {
    // Simple grid layout for characters on the island
    // In a real Tomodachi game, they are in apartments, but we can make it a "social map"
    
    return (
        <div className="relative w-full h-[600px] bg-sky-100 overflow-hidden rounded-xl border border-sky-200 shadow-inner">
            {/* The Island Background (Stylized) */}
            <div className="absolute inset-0 flex items-center justify-center opacity-40 select-none pointer-events-none">
                <img 
                    src="https://picsum.photos/seed/island-resort/1200/800" 
                    alt="Island" 
                    className="w-full h-full object-cover blur-[2px]"
                    referrerPolicy="no-referrer"
                />
            </div>

            {/* Ocean Waves Effect */}
            <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-blue-400/50 to-transparent"></div>

            {/* Character Pawns */}
            <div className="absolute inset-0 p-12 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-8 overflow-y-auto">
                {inhabitants.map((char, index) => {
                    const state = states[char.id] || { mood: 'Normal', hunger: 0, fatigue: 0, socialNeed: 0 };
                    
                    return (
                        <motion.button
                            key={char.id}
                            whileHover={{ scale: 1.05, y: -5 }}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => onSelectCharacter(char)}
                            className="flex flex-col items-center group relative h-fit"
                        >
                            {/* The Pawn / Avatar */}
                            <div className="relative">
                                <div className="w-20 h-20 rounded-full border-4 border-white shadow-lg overflow-hidden bg-white mb-2 group-hover:border-[#990000] transition-colors">
                                    {char.appearance?.baseImage ? (
                                        <img src={char.appearance.baseImage} alt={char.name} className="w-full h-full object-cover" />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center bg-gray-100 text-gray-400">
                                            <HelpCircle size={32} />
                                        </div>
                                    )}
                                </div>

                                {/* Mood Icon / Badge */}
                                <div className="absolute -top-1 -right-1 bg-white rounded-full p-1 shadow-md border border-gray-100 flex items-center justify-center">
                                    <span className="text-[10px]" title={`Mood: ${state.mood}`}>
                                        {getMoodEmoji(state.mood)}
                                    </span>
                                </div>
                            </div>

                            {/* Info Label */}
                            <div className="text-center">
                                <div className="text-sm font-bold text-gray-800 drop-shadow-sm bg-white/80 px-2 py-0.5 rounded-full inline-block">
                                    {char.name}
                                </div>
                            </div>

                            {/* Quick Stats Bars (Visible on Hover) */}
                            <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 w-32 bg-white p-2 rounded-lg shadow-xl border border-gray-100 opacity-0 group-hover:opacity-100 transition-opacity z-10 pointer-events-none">
                                <div className="space-y-1">
                                    <StatBar label="Hunger" value={state.hunger} color="bg-orange-400" />
                                    <StatBar label="Energy" value={100 - state.fatigue} color="bg-yellow-400" />
                                    <StatBar label="Social" value={100 - state.socialNeed} color="bg-blue-400" />
                                </div>
                            </div>
                        </motion.button>
                    );
                })}
            </div>

            {/* Legend / Overlay */}
            <div className="absolute top-4 left-4 bg-white/90 backdrop-blur-sm p-3 border border-gray-200 shadow-sm rounded-lg">
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest flex items-center gap-2">
                    <MapPin size={12} className="text-[#990000]" />
                    Tomodachi Island Map
                </h3>
                <p className="text-[10px] text-gray-400 mt-1">
                    Click an inhabitant to view their bio and needs.
                </p>
            </div>
        </div>
    );
};

const StatBar = ({ label, value, color }: { label: string, value: number, color: string }) => (
    <div className="flex flex-col gap-0.5">
        <div className="flex justify-between text-[8px] font-bold text-gray-400 uppercase">
            <span>{label}</span>
            <span>{Math.round(value)}%</span>
        </div>
        <div className="w-full h-1 bg-gray-100 rounded-full overflow-hidden">
            <div className={`h-full ${color} transition-all duration-500`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }}></div>
        </div>
    </div>
);

const getMoodEmoji = (mood: string) => {
    const m = mood.toLowerCase();
    if (m.includes('happy') || m.includes('glad')) return '😊';
    if (m.includes('sad') || m.includes('depress')) return '😢';
    if (m.includes('angry') || m.includes('rage')) return '😡';
    if (m.includes('tired') || m.includes('sleep')) return '😴';
    if (m.includes('love') || m.includes('romance')) return '❤️';
    if (m.includes('sick') || m.includes('ill')) return '🤢';
    if (m.includes('anxious') || m.includes('nervous')) return '😰';
    if (m.includes('excited') || m.includes('hype')) return '🤩';
    return '😐';
};
