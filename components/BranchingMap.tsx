
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { StoryNode } from '../types';
import { ZoomIn, ZoomOut, X, GitGraph, Navigation, Eye, CheckCircle2 } from 'lucide-react';

interface BranchingMapProps {
  messageTree: Record<string, StoryNode>;
  currentLeafId: string | null;
  onNodeSelect: (nodeId: string) => void;
  onClose: () => void;
}

interface LayoutNode {
  id: string;
  x: number;
  y: number;
  data: StoryNode;
  isActivePath: boolean;
  isCurrent: boolean;
}

interface LayoutLink {
  source: LayoutNode;
  target: LayoutNode;
  isActivePath: boolean;
}

const NODE_RADIUS = 6;
const X_SPACING = 120;
const Y_SPACING = 50;

export const BranchingMap: React.FC<BranchingMapProps> = ({ messageTree, currentLeafId, onNodeSelect, onClose }) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 50, y: 300 }); // Initial offset
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredNode, setHoveredNode] = useState<LayoutNode | null>(null);

  // --- LAYOUT ALGORITHM ---
  const { nodes, links, width, height } = useMemo(() => {
    const layoutNodes: Record<string, LayoutNode> = {};
    const layoutLinks: LayoutLink[] = [];
    
    // 1. Identify Roots
    const roots = (Object.values(messageTree) as StoryNode[]).filter(n => !n.parentId);
    
    // 2. Identify Active Path
    const activePathIds = new Set<string>();
    let curr = currentLeafId;
    while (curr && messageTree[curr]) {
        activePathIds.add(curr);
        curr = messageTree[curr].parentId;
    }

    // 3. Recursive Layout (Simple Layered)
    // We assign Y coordinates based on a "leaf counter" approach to prevent overlap
    let leafCounter = 0;

    const processNode = (nodeId: string, depth: number): number => {
        const node = messageTree[nodeId];
        if (!node) return leafCounter; // Should not happen

        // Process Children first to determine Y center
        const children = node.childrenIds || [];
        
        let yPos = 0;
        if (children.length === 0) {
            yPos = leafCounter * Y_SPACING;
            leafCounter++;
        } else {
            const childYPositions = children.map(cid => processNode(cid, depth + 1));
            const minChildY = Math.min(...childYPositions);
            const maxChildY = Math.max(...childYPositions);
            yPos = (minChildY + maxChildY) / 2;
        }

        layoutNodes[nodeId] = {
            id: nodeId,
            x: depth * X_SPACING,
            y: yPos,
            data: node,
            isActivePath: activePathIds.has(nodeId),
            isCurrent: nodeId === currentLeafId
        };
        
        return layoutNodes[nodeId].y;
    };

    roots.forEach(r => processNode(r.id, 0));

    // 4. Generate Links
    (Object.values(layoutNodes) as LayoutNode[]).forEach(node => {
        if (node.data.parentId && layoutNodes[node.data.parentId]) {
            const parent = layoutNodes[node.data.parentId];
            layoutLinks.push({
                source: parent,
                target: node,
                isActivePath: node.isActivePath
            });
        }
    });

    // Calculate bounds for initial centering (optional, using hardcoded pan for now)
    const maxX = Math.max(...Object.values(layoutNodes).map(n => n.x), 0);
    const maxY = Math.max(...Object.values(layoutNodes).map(n => n.y), 0);

    return { nodes: Object.values(layoutNodes), links: layoutLinks, width: maxX + 200, height: maxY + 200 };
  }, [messageTree, currentLeafId]);

  // Center the view on the current node on mount
  useEffect(() => {
      const currentNode = nodes.find(n => n.isCurrent);
      if (currentNode && containerRef.current) {
          const containerW = containerRef.current.clientWidth;
          const containerH = containerRef.current.clientHeight;
          setPan({
              x: -currentNode.x * zoom + containerW / 2,
              y: -currentNode.y * zoom + containerH / 2
          });
      }
  }, [nodes.length]); // Only run when nodes structure changes

  // Mouse Handlers for Panning
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
      e.preventDefault();
      const scaleAmount = -e.deltaY * 0.001;
      const newZoom = Math.min(Math.max(zoom + scaleAmount, 0.1), 3);
      setZoom(newZoom);
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-[60] flex flex-col backdrop-blur-sm animate-in fade-in duration-200">
        {/* Toolbar */}
        <div className="flex justify-between items-center p-4 bg-white border-b border-gray-300 shadow-md z-10">
            <div className="flex items-center gap-3">
                <div className="bg-[#990000] p-2 rounded-full text-white">
                    <GitGraph size={20} />
                </div>
                <div>
                    <h2 className="font-ao3-serif font-bold text-lg text-gray-900 leading-none">Timeline Map</h2>
                    <p className="text-xs text-gray-500 font-mono mt-1">Navigate alternate realities and branching paths.</p>
                </div>
            </div>
            
            <div className="flex items-center gap-4">
                 <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-full border border-gray-300">
                    <button onClick={() => setZoom(z => Math.max(0.2, z - 0.2))} className="p-2 hover:bg-white hover:text-[#990000] rounded-full transition-colors"><ZoomOut size={16}/></button>
                    <span className="text-xs font-mono w-12 text-center">{Math.round(zoom * 100)}%</span>
                    <button onClick={() => setZoom(z => Math.min(3, z + 0.2))} className="p-2 hover:bg-white hover:text-[#990000] rounded-full transition-colors"><ZoomIn size={16}/></button>
                 </div>
                 <button onClick={onClose} className="p-2 hover:bg-red-50 hover:text-red-600 rounded-full transition-colors border border-transparent hover:border-red-200">
                    <X size={24} />
                 </button>
            </div>
        </div>

        {/* Canvas */}
        <div 
            ref={containerRef}
            className="flex-1 overflow-hidden bg-gray-100 cursor-move relative"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onWheel={handleWheel}
        >
            <div className="absolute inset-0 pointer-events-none opacity-10" 
                style={{ 
                    backgroundImage: 'radial-gradient(circle, #000 1px, transparent 1px)', 
                    backgroundSize: '20px 20px',
                    transform: `translate(${pan.x % 20}px, ${pan.y % 20}px) scale(${zoom})`
                }} 
            />
            
            <svg style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, width: '100%', height: '100%', overflow: 'visible' }}>
                <g>
                    {/* Links */}
                    {links.map((link, i) => {
                        // Bezier Curve
                        const start = link.source;
                        const end = link.target;
                        const controlX = (start.x + end.x) / 2;
                        
                        return (
                            <path
                                key={`link-${i}`}
                                d={`M ${start.x} ${start.y} C ${controlX} ${start.y}, ${controlX} ${end.y}, ${end.x} ${end.y}`}
                                fill="none"
                                stroke={link.isActivePath ? "#990000" : "#cbd5e1"}
                                strokeWidth={link.isActivePath ? 2 : 1.5}
                                strokeDasharray={link.isActivePath ? "0" : "4 2"}
                                className="transition-colors duration-300"
                            />
                        );
                    })}

                    {/* Nodes */}
                    {nodes.map((node) => (
                        <g 
                            key={node.id} 
                            transform={`translate(${node.x},${node.y})`}
                            onMouseEnter={() => setHoveredNode(node)}
                            onMouseLeave={() => setHoveredNode(null)}
                            onClick={(e) => { e.stopPropagation(); onNodeSelect(node.id); }}
                            className="cursor-pointer group"
                        >
                            {/* Hit Area */}
                            <circle r={NODE_RADIUS * 3} fill="transparent" />
                            
                            {/* Visible Node */}
                            <circle 
                                r={node.isCurrent ? NODE_RADIUS * 1.5 : NODE_RADIUS} 
                                fill={node.isCurrent ? "#990000" : (node.data.role === 'user' ? "#fff" : (node.isActivePath ? "#990000" : "#94a3b8"))}
                                stroke={node.data.role === 'user' ? "#64748b" : (node.isActivePath ? "#990000" : "#cbd5e1")}
                                strokeWidth={2}
                                className={`transition-all duration-300 ${node.isCurrent ? "shadow-[0_0_15px_rgba(153,0,0,0.5)]" : ""}`}
                            />
                            
                            {/* Pulse effect for current node */}
                            {node.isCurrent && (
                                <circle r={NODE_RADIUS * 2.5} fill="none" stroke="#990000" strokeWidth={1} className="animate-ping opacity-75"/>
                            )}

                            {/* Label for significant nodes (e.g. user choices or chapter starts) */}
                            {node.data.role === 'user' && zoom > 0.6 && (
                                <text 
                                    y={20} 
                                    textAnchor="middle" 
                                    className="font-mono text-[8px] fill-gray-500 uppercase font-bold pointer-events-none select-none"
                                >
                                    USER
                                </text>
                            )}
                        </g>
                    ))}
                </g>
            </svg>

            {/* Hover Tooltip */}
            {hoveredNode && (
                <div 
                    className="absolute bg-white p-3 border border-gray-300 shadow-xl rounded-none pointer-events-none z-50 max-w-xs animate-in zoom-in-95 duration-75"
                    style={{ 
                        left: hoveredNode.x * zoom + pan.x + 15, 
                        top: hoveredNode.y * zoom + pan.y - 15 
                    }}
                >
                    <div className="flex justify-between items-start mb-1">
                        <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-none border ${hoveredNode.data.role === 'user' ? 'bg-gray-100 text-gray-600 border-gray-200' : 'bg-red-50 text-[#990000] border-red-200'}`}>
                            {hoveredNode.data.role}
                        </span>
                        <span className="text-[10px] text-gray-400 font-mono">
                            {new Date(hoveredNode.data.timestamp).toLocaleTimeString()}
                        </span>
                    </div>
                    <p className="text-xs text-gray-800 line-clamp-3 font-ao3-serif">
                        {hoveredNode.data.content}
                    </p>
                    {hoveredNode.isCurrent && (
                        <div className="mt-2 text-[10px] font-bold text-green-600 flex items-center gap-1">
                            <CheckCircle2 size={12}/> Current Location
                        </div>
                    )}
                    {!hoveredNode.isCurrent && (
                        <div className="mt-2 text-[10px] font-bold text-blue-600 flex items-center gap-1">
                            <Navigation size={12}/> Click to Travel Here
                        </div>
                    )}
                </div>
            )}
        </div>
        
        {/* Footer Info */}
        <div className="bg-white border-t border-gray-200 p-2 px-4 flex justify-between items-center text-xs text-gray-500 font-mono">
            <div>
                Total Nodes: {nodes.length} | Branch Depth: {Math.max(...nodes.map(n => n.x)) / X_SPACING}
            </div>
            <div className="flex gap-4">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#990000]"></span> Active Timeline</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-400"></span> Alternate Branch</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-white border border-slate-400"></span> User Choice</span>
            </div>
        </div>
    </div>
  );
};
