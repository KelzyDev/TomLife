
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import { SimulationSession, StoryNode, SimulationMode, NarrativeEvent, WikiEntry, DirectorMode, TokenUsage, ToneType, CanonStrictness, NarrativeStructure, SceneState, MODEL_OPTIONS, Consequence, AdaptedEntity, SceneHeader, HierarchyTier, CharacterRuntimeState } from '../types';
import { generateStorySegment, generateSimulationBriefing, adaptSingleEntity } from '../services/geminiService';
import { Loader2, RefreshCw, Edit3, ArrowRight, ArrowLeft, Globe, X, Crown, List, Terminal, GitFork, MapPin, Book, UserPlus, ChevronLeft, ChevronRight, GitBranch, MessageSquare, Users, Cpu, Check, Video, Zap, AlertTriangle, Clapperboard, HeartPulse, Activity, Trash2, Edit2, Save, Copy, Network, Sparkles, HelpCircle, CornerDownRight, Clock, Calendar, GitGraph, MessageSquareDashed, UserCog, Settings, History, Heart } from 'lucide-react';

const MenuButton = ({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) => (
    <button 
        onClick={onClick}
        className={`flex-1 flex flex-col items-center justify-center gap-1 transition-all py-1 ${active ? 'text-white' : 'text-white/60 hover:text-white'}`}
    >
        <div className={`p-2 rounded-full transition-all ${active ? 'bg-white/20' : ''}`}>
            {icon}
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest">{label}</span>
    </button>
);
import { TypewriterMarkdown } from './TypewriterMarkdown';
import { WikiImporter } from './WikiImporter';
import { BranchingMap } from './BranchingMap';
import { WorldMap } from './WorldMap';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

interface SimulationReaderProps {
  session: SimulationSession;
  onUpdateSession: (updates: Partial<SimulationSession>) => void;
  onExit: () => void;
  isGenerating: boolean;
  setIsGenerating: (val: boolean) => void;
  onForkSession: (messageIndex: number) => void;
  library: WikiEntry[];
  onAddToLibrary: (entry: WikiEntry) => void;
  onRemoveFromLibrary: (id: string) => void;
  onQuotaExhausted?: () => void;
  onAddToGenerationQueue?: (task: { sessionId: string, type: 'narrative' | 'world_meta' | 'wiki_import' | 'scene_genesis', prompt: string }) => void;
  isQueueProcessing?: boolean;
}

const SceneHeaderBlock = ({ header }: { header: SceneHeader }) => (
    <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-6 text-xs font-mono text-gray-700 mb-6 bg-gray-50 border-l-4 border-[#990000] p-3 shadow-sm rounded-r-md select-none font-bold">
        <div className="flex items-center gap-2 flex-1">
            <MapPin size={14} className="text-[#990000]" />
            <span className="uppercase tracking-widest">{header.location || "Unknown Location"}</span>
        </div>
        <div className="flex items-center gap-4 text-gray-500">
            <div className="flex items-center gap-1.5">
                <Calendar size={14} />
                <span>{header.date || "----"}</span>
            </div>
            <div className="flex items-center gap-1.5">
                <Clock size={14} />
                <span>{header.time || "--:--"}</span>
            </div>
        </div>
    </div>
);

export const SimulationReader: React.FC<SimulationReaderProps> = ({ 
    session, 
    onUpdateSession, 
    onExit, 
    isGenerating, 
    setIsGenerating, 
    onForkSession,
    library,
    onAddToLibrary,
    onRemoveFromLibrary,
    onQuotaExhausted,
    onAddToGenerationQueue,
    isQueueProcessing
}) => {
  const [input, setInput] = useState('');
  const [isMetaMode, setIsMetaMode] = useState(false);
  const [showWorldInfo, setShowWorldInfo] = useState(false);
  const [showStoryLog, setShowStoryLog] = useState(false);
  const [showAddLore, setShowAddLore] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [showIslandMap, setShowIslandMap] = useState(false);
  const [showDirectorsBoard, setShowDirectorsBoard] = useState(false);
  const [showBranchingMap, setShowBranchingMap] = useState(false);
  const [directorsBoardTab, setDirectorsBoardTab] = useState<'scene'|'timeline'|'hierarchy'>('scene');
  const [activeHierarchyTab, setActiveHierarchyTab] = useState<string>('Power');
  
  // Mobile Tab State
  const [mobileTab, setMobileTab] = useState<'story' | 'actions' | 'tools'>('story');

  const [viewingCharacter, setViewingCharacter] = useState<WikiEntry | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState('');
  
  const [expandedChoiceNodeId, setExpandedChoiceNodeId] = useState<string | null>(null);
  
  const [editingConsequenceId, setEditingConsequenceId] = useState<string | null>(null);
  const [editConsequenceText, setEditConsequenceText] = useState('');
  
  const [editingAdaptationId, setEditingAdaptationId] = useState<string | null>(null);
  const [editAdaptationValues, setEditAdaptationValues] = useState<AdaptedEntity | null>(null);
  const [aiAdaptPrompt, setAiAdaptPrompt] = useState('');
  const [isAiAdapting, setIsAiAdapting] = useState(false);

  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);

  const [animatedMessageIds, setAnimatedMessageIds] = useState<Set<string>>(new Set());
  
  const [generationError, setGenerationError] = useState<string | null>(null);
  
  const storyContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const worldInfoModalRef = useModalAccessibility(showWorldInfo, () => setShowWorldInfo(false));
  const storyLogModalRef = useModalAccessibility(showStoryLog, () => setShowStoryLog(false));
  const addLoreModalRef = useModalAccessibility(showAddLore, () => setShowAddLore(false));
  const rosterModalRef = useModalAccessibility(showRoster, () => setShowRoster(false));
  const directorsBoardRef = useModalAccessibility(showDirectorsBoard, () => setShowDirectorsBoard(false));
  const bioModalRef = useModalAccessibility(!!viewingCharacter, () => setViewingCharacter(null));
  const adaptationModalRef = useModalAccessibility(!!editingAdaptationId, () => setEditingAdaptationId(null));
  
  const characters = useMemo(() => session.wikiEntries.filter(e => e.category === 'Character'), [session.wikiEntries]);

  const currentHistory = useMemo(() => {
    const history: StoryNode[] = [];
    if (!session.messageTree || !session.currentLeafId) return history;

    let currId: string | null = session.currentLeafId;
    while (currId && session.messageTree[currId]) {
        history.unshift(session.messageTree[currId]);
        currId = session.messageTree[currId].parentId;
    }
    return history;
  }, [session.messageTree, session.currentLeafId]);

  // --- REAL-TIME SIMULATION ENGINE LOOP ---
  const lastTickRef = useRef<number>(Date.now());
  useEffect(() => {
     if (!session.mapState || session.mapState.isPaused) return;

     const TICK_INTERVAL_MS = 5000 / playbackSpeed;
     const IN_GAME_MINUTES_PER_TICK = 10;

     const intervalId = setInterval(() => {
         const now = Date.now();
         if (now - lastTickRef.current < TICK_INTERVAL_MS) return;
         lastTickRef.current = now;

         let { timeOfDay, day, locations } = session.mapState!;
         timeOfDay += IN_GAME_MINUTES_PER_TICK;
         if (timeOfDay >= 1440) {
             timeOfDay -= 1440;
             day += 1;
         }

         // Update character needs & arbitrary movement
         const updatedStates = { ...session.characterStates };
         let newEvents = [...(session.narrativeEvents || [])];
         let stateChanged = false;

         characters.forEach(char => {
             const cState = updatedStates[char.id] || { 
                 characterId: char.id, emotion: 'Neutral', mood: 'Calm', 
                 stress: 0, hunger: 0, fatigue: 0, socialNeed: 0, notes: '', locationId: undefined 
             };
             
             // Slowly drift needs
             cState.hunger = Math.min(100, Math.max(0, cState.hunger + (Math.random() * 2)));
             cState.fatigue = Math.min(100, Math.max(0, cState.fatigue + (Math.random() * 1.5)));
             cState.socialNeed = Math.min(100, Math.max(0, cState.socialNeed + (Math.random() * 2)));

             // Random chance to move around if there are locations
             if (locations.length > 0 && Math.random() < 0.1) {
                  const targetLoc = locations[Math.floor(Math.random() * locations.length)];
                  if (cState.locationId !== targetLoc.id) {
                      cState.locationId = targetLoc.id;
                      stateChanged = true;
                      
                      // Example minimal event logging (only 5% chance to avoid spam)
                      if (Math.random() < 0.05) {
                          const hrs = Math.floor(timeOfDay/60).toString().padStart(2,'0');
                          const mins = (timeOfDay%60).toString().padStart(2,'0');
                          newEvents.push({
                              id: crypto.randomUUID(),
                              inStoryTime: `Day ${day}, ${hrs}:${mins}`,
                              realTimestamp: Date.now(),
                              description: `${char.name} visited ${targetLoc.name}.`
                          });
                      }
                  }
             }
             
             updatedStates[char.id] = cState;
         });

         onUpdateSession({
             mapState: { ...session.mapState!, timeOfDay, day },
             characterStates: updatedStates,
             narrativeEvents: newEvents.slice(-50) // Keep last 50 only to save memory
         });

     }, TICK_INTERVAL_MS);

     return () => clearInterval(intervalId);
  }, [session.mapState, session.characterStates, characters, session.narrativeEvents, playbackSpeed]);

  useEffect(() => {
    if (currentHistory.length > 0) {
        const existingIds = new Set(currentHistory.map(n => n.id));
        setAnimatedMessageIds(existingIds);
    }

    if ((!session.messageTree || Object.keys(session.messageTree).length === 0) && !isGenerating) {
      handleStartBriefing();
    }
  }, []); 

  useEffect(() => {
    const container = storyContainerRef.current;
    if (!container) return;
    
    const isScrolledToBottom = container.scrollHeight - container.clientHeight <= container.scrollTop + 150;
    
    if (!isGenerating && isScrolledToBottom) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentHistory.length, isGenerating]);
  
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    setGenerationError(null);
    if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
    }
  };

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
    }
    setIsGenerating(false);
    setGenerationError(null);
  }

  const updateUsageStats = (newUsage?: TokenUsage) => {
    if (!newUsage) return;
    const currentStats = session.usageStats || { promptTokens: 0, responseTokens: 0, totalTokens: 0 };
    onUpdateSession({
        usageStats: {
            promptTokens: currentStats.promptTokens + newUsage.promptTokens,
            responseTokens: currentStats.responseTokens + newUsage.responseTokens,
            totalTokens: currentStats.totalTokens + newUsage.totalTokens
        }
    });
  };

  const handleStartBriefing = async () => {
    handleCancelGeneration();
    setGenerationError(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsGenerating(true);

    try {
        const response = await generateSimulationBriefing(session, controller.signal);
        
        updateUsageStats(response.usage);

        const newNode: StoryNode = {
            id: crypto.randomUUID(),
            parentId: null,
            childrenIds: [],
            role: 'model',
            content: response.content,
            timestamp: Date.now(),
            suggestions: response.suggestions,
            sceneHeader: response.sceneHeader
        };

        const initialEvents = (response.newKeyEvents || []).map(evt => ({
            id: crypto.randomUUID(),
            description: evt.description || "Story Begins",
            inStoryTime: evt.inStoryTime || "Start",
            realTimestamp: Date.now()
        })) as NarrativeEvent[];

        onUpdateSession({ 
          messageTree: { [newNode.id]: newNode },
          currentLeafId: newNode.id,
          lastModified: Date.now(),
          narrativeEvents: [...(session.narrativeEvents || []), ...initialEvents]
        });
    } catch(e: any) {
        if (e.name !== 'AbortError') {
            console.error(e);
            if (e.message && (e.message.includes('429') || e.message.includes('Resource has been exhausted'))) {
                if (onQuotaExhausted) onQuotaExhausted();
            } else {
                setGenerationError(e.message || "Failed to generate briefing.");
            }
        }
    } finally {
        setIsGenerating(false);
        abortControllerRef.current = null;
    }
  };

  const handleGenerate = async (prompt: string, parentNodeId: string | null = null, nodeType: 'narrative' | 'meta' = 'narrative') => {
    handleCancelGeneration();
    setGenerationError(null);
    setIsGenerating(true);
    
    const effectiveParentId = parentNodeId || session.currentLeafId;

    const userNode: StoryNode = {
        id: crypto.randomUUID(),
        parentId: effectiveParentId,
        childrenIds: [],
        role: 'user',
        content: prompt,
        timestamp: Date.now(),
        nodeType: nodeType
    };

    let updatedTree = { ...session.messageTree };
    updatedTree[userNode.id] = userNode;
    if (effectiveParentId && updatedTree[effectiveParentId]) {
        updatedTree[effectiveParentId] = {
            ...updatedTree[effectiveParentId],
            childrenIds: [...updatedTree[effectiveParentId].childrenIds, userNode.id]
        };
    }
    onUpdateSession({ messageTree: updatedTree, currentLeafId: userNode.id, lastModified: Date.now() });
    
    setAnimatedMessageIds(prev => new Set(prev).add(userNode.id));
    setInput('');
    setIsMetaMode(false);
    if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
    }

    if (onAddToGenerationQueue) {
        onAddToGenerationQueue({
            sessionId: session.id,
            type: 'narrative',
            prompt: prompt
        });
    }
  };

  const handleBranchSelect = (targetNodeId: string) => {
      onUpdateSession({ currentLeafId: targetNodeId });
      setShowDirectorsBoard(false);
      setShowBranchingMap(false);
      setGenerationError(null);
  };

  const startEditing = (node: StoryNode) => {
      setEditingNodeId(node.id);
      setEditInput(node.content);
  };

  const cancelEditing = () => {
      setEditingNodeId(null);
      setEditInput('');
  };

  const submitEdit = (originalNode: StoryNode) => {
      if (!editInput.trim() || editInput === originalNode.content) {
          cancelEditing();
          return;
      }
      
      if (originalNode.role === 'model') {
         const newNode: StoryNode = {
             ...originalNode,
             id: crypto.randomUUID(),
             content: editInput,
             childrenIds: [],
             timestamp: Date.now()
         };
         
         let updatedTree = { ...session.messageTree };
         updatedTree[newNode.id] = newNode;
         
         if (originalNode.parentId && updatedTree[originalNode.parentId]) {
             updatedTree[originalNode.parentId] = {
                 ...updatedTree[originalNode.parentId],
                 childrenIds: [...updatedTree[originalNode.parentId].childrenIds, newNode.id]
             };
         }
         
         onUpdateSession({ messageTree: updatedTree, currentLeafId: newNode.id });
      } else {
         handleGenerate(editInput, originalNode.parentId, originalNode.nodeType);
      }
      cancelEditing();
  };

  const handleRegenerate = (node: StoryNode) => {
      if (node.role !== 'model' || isGenerating) return;
      if (!node.parentId) {
          handleStartBriefing();
          return;
      }
      
      const parentNode = session.messageTree[node.parentId];
      
      const historyForAi: StoryNode[] = [];
      let currId: string | null = parentNode.id;
      while(currId && session.messageTree[currId]) {
          historyForAi.unshift(session.messageTree[currId]);
          currId = session.messageTree[currId].parentId;
      }

      handleCancelGeneration();
      setGenerationError(null);
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsGenerating(true);

      generateStorySegment(session, historyForAi, "", controller.signal)
        .then(response => {
             updateUsageStats(response.usage);

             const newAiNode: StoryNode = {
                 id: crypto.randomUUID(),
                 parentId: parentNode.id,
                 childrenIds: [],
                 role: 'model',
                 content: response.content,
                 suggestions: response.suggestions,
                 choices: response.choices,
                 sceneHeader: response.sceneHeader,
                 telltaleTags: response.telltaleTags,
                 timestamp: Date.now()
             };

             let updatedTree = { ...session.messageTree };
             updatedTree[newAiNode.id] = newAiNode;
             updatedTree[parentNode.id] = {
                 ...updatedTree[parentNode.id],
                 childrenIds: [...updatedTree[parentNode.id].childrenIds, newAiNode.id]
             };

             onUpdateSession({ 
                 messageTree: updatedTree, 
                 currentLeafId: newAiNode.id,
                 lastModified: Date.now() 
             });
        }).catch((e: any) => {
            if(e.name !== 'AbortError') {
                console.error("Regeneration failed", e);
                if (e.message && (e.message.includes('429') || e.message.includes('Resource has been exhausted'))) {
                    if (onQuotaExhausted) onQuotaExhausted();
                } else {
                    setGenerationError(e.message || "Regeneration failed.");
                }
            }
        }).finally(() => {
             setIsGenerating(false);
             abortControllerRef.current = null;
        });
  };
  
  const handleRetryLastAction = () => {
      if (currentLastNode?.role === 'user') {
          handleCancelGeneration();
          setGenerationError(null);
          const controller = new AbortController();
          abortControllerRef.current = controller;
          setIsGenerating(true);
          
          const historyForAi: StoryNode[] = [];
          let currId: string | null = currentLastNode.id;
          while(currId && session.messageTree[currId]) {
              historyForAi.unshift(session.messageTree[currId]);
              currId = session.messageTree[currId].parentId;
          }
          
          generateStorySegment(session, historyForAi, "", controller.signal)
            .then(response => {
                 updateUsageStats(response.usage);
                 const aiNode: StoryNode = {
                     id: crypto.randomUUID(),
                     parentId: currentLastNode.id,
                     childrenIds: [],
                     role: 'model',
                     content: response.content,
                     suggestions: response.suggestions,
                     choices: response.choices,
                     sceneHeader: response.sceneHeader,
                     telltaleTags: response.telltaleTags,
                     timestamp: Date.now()
                 };
                 let updatedTree = { ...session.messageTree };
                 updatedTree[aiNode.id] = aiNode;
                 updatedTree[currentLastNode.id] = { ...updatedTree[currentLastNode.id], childrenIds: [aiNode.id] };
                 onUpdateSession({ messageTree: updatedTree, currentLeafId: aiNode.id, lastModified: Date.now() });
            })
            .catch(e => {
                 if (e.name !== 'AbortError') {
                     if (e.message?.includes('429')) onQuotaExhausted?.();
                     else setGenerationError(e.message);
                 }
            })
            .finally(() => {
                setIsGenerating(false);
                abortControllerRef.current = null;
            });
      }
  }

  const handleImportMidStory = (entry: WikiEntry) => {
      const updatedEntries = [...session.wikiEntries, entry];
      onUpdateSession({ 
          wikiEntries: updatedEntries
      });
      setInput(`[META: The timeline acknowledges the sudden appearance of ${entry.name} (${entry.category}).]`);
      setShowAddLore(false);
  };

  const handleAnimationComplete = (id: string) => {
      setAnimatedMessageIds(prev => new Set(prev).add(id));
      const container = storyContainerRef.current;
      if (container) {
          const isScrolledToBottom = container.scrollHeight - container.clientHeight <= container.scrollTop + 150;
          if (isScrolledToBottom) {
              bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }
      }
  };
  
  const handleCopyText = (text: string) => {
      navigator.clipboard.writeText(text);
  };
  
  const handleUpdateConsequence = (id: string) => {
      if (!editConsequenceText.trim()) return;
      const updated = session.consequences.map(c => 
          c.id === id ? { ...c, description: editConsequenceText } : c
      );
      onUpdateSession({ consequences: updated });
      setEditingConsequenceId(null);
  };
  
  const handleDeleteConsequence = (id: string) => {
      const updated = session.consequences.filter(c => c.id !== id);
      onUpdateSession({ consequences: updated });
  };
  
  const handleSaveAdaptation = () => {
    if (!editingAdaptationId || !editAdaptationValues) return;
    
    const currentMeta = session.worldMeta || { timeline: [], hierarchy: {}, entityAdaptations: {} };
    const newAdaptations = { ...currentMeta.entityAdaptations };
    newAdaptations[editingAdaptationId] = editAdaptationValues;
    
    onUpdateSession({ worldMeta: { ...currentMeta, entityAdaptations: newAdaptations } });
    setEditingAdaptationId(null);
  };

  const handleAiAdapt = async () => {
    if (!editingAdaptationId) return;
    const entry = session.wikiEntries.find(e => e.id === editingAdaptationId);
    if (!entry) return;
    
    setIsAiAdapting(true);
    try {
        const adapted = await adaptSingleEntity(entry, session.config, aiAdaptPrompt);
        setEditAdaptationValues(adapted);
        setAiAdaptPrompt('');
    } catch (e: any) {
         console.error(e);
         alert("Adaptation failed.");
    } finally {
        setIsAiAdapting(false);
    }
  };

  const renderNav = (node: StoryNode) => {
      if (!node.parentId) return null;
      const parent = session.messageTree[node.parentId];
      const count = parent.childrenIds.length;
      if (count <= 1) return null;

      const index = parent.childrenIds.indexOf(node.id);
      
      return (
          <div className="flex items-center gap-2 text-xs font-bold text-gray-400 select-none">
              <button 
                onClick={() => {
                     const siblingId = parent.childrenIds[Math.max(0, index - 1)];
                     let tracerId = siblingId;
                     while (session.messageTree[tracerId] && session.messageTree[tracerId].childrenIds.length > 0) {
                        const childs = session.messageTree[tracerId].childrenIds;
                        tracerId = childs[childs.length - 1]; 
                     }
                     onUpdateSession({ currentLeafId: tracerId });
                     setGenerationError(null);
                }}
                disabled={index === 0}
                className="hover:text-gray-800 disabled:opacity-30 p-1"
                aria-label="Previous branch"
              >
                  <ChevronLeft size={14} />
              </button>
              <span>{index + 1} / {count}</span>
              <button 
                onClick={() => {
                     const siblingId = parent.childrenIds[Math.min(count - 1, index + 1)];
                     let tracerId = siblingId;
                     while (session.messageTree[tracerId] && session.messageTree[tracerId].childrenIds.length > 0) {
                        const childs = session.messageTree[tracerId].childrenIds;
                        tracerId = childs[childs.length - 1]; 
                     }
                     onUpdateSession({ currentLeafId: tracerId });
                     setGenerationError(null);
                }}
                disabled={index === count - 1}
                className="hover:text-gray-800 disabled:opacity-30 p-1"
                aria-label="Next branch"
              >
                  <ChevronRight size={14} />
              </button>
          </div>
      );
  };
  
  const currentLastNode = currentHistory.length > 0 ? currentHistory[currentHistory.length - 1] : null;

  return (
    <div className="flex h-screen w-full bg-[#f5f5f5] overflow-hidden font-ao3-sans selection:bg-[#990000] selection:text-white text-gray-900">
      {/* SIDEBAR: DRAMA FEED / NOTIFICATIONS */}
      <aside className="hidden xl:flex flex-col w-72 bg-white border-r border-gray-200 z-20 shadow-sm transition-all overflow-hidden">
          <div className="p-4 border-b border-gray-100 bg-gray-50 flex items-center justify-between shrink-0">
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest flex items-center gap-2">
                  <Activity size={14} className="text-[#990000]" /> Drama Feed
              </h3>
              <span className="text-[10px] bg-red-100 text-[#990000] px-1.5 py-0.5 font-bold animate-pulse">LIVE</span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {(session.narrativeEvents as NarrativeEvent[] ?? []).slice(-10).reverse().map((evt, idx) => (
                  <div key={idx} className="border-l-2 border-red-50 pl-3 py-1 bg-white">
                      <div className="text-[10px] font-bold text-gray-400 mb-0.5 flex items-center gap-1">
                          <Clock size={10} /> {evt.inStoryTime}
                      </div>
                      <p className="text-xs text-gray-700 leading-relaxed line-clamp-3">{evt.description}</p>
                  </div>
              ))}
              {(!session.narrativeEvents || session.narrativeEvents.length === 0) && (
                  <div className="h-full flex flex-col items-center justify-center opacity-40">
                      <MessageSquareDashed size={32} className="mb-2" />
                      <p className="text-xs italic text-center px-4">Searching for plot points...</p>
                  </div>
              )}
          </div>
          <div className="p-4 bg-gray-50 border-t border-gray-100 shrink-0">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase">
                        <Zap size={14} className="text-yellow-500" /> Usage
                    </div>
                    <span className="text-[10px] font-mono font-bold text-gray-400">{(session.usageStats?.totalTokens || 0).toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase">
                        <RefreshCw size={14} /> Playback
                    </div>
                    {session.mapState && (
                        <button 
                            onClick={() => onUpdateSession({ mapState: { ...session.mapState!, isPaused: !session.mapState?.isPaused } })}
                            className={`text-[10px] uppercase font-bold px-2 py-1 ${session.mapState?.isPaused ? 'bg-red-100 text-[#990000]' : 'bg-green-100 text-green-700'}`}
                        >
                            {session.mapState?.isPaused ? 'Paused' : 'Playing'}
                        </button>
                    )}
                </div>
                <div className="flex gap-1">
                    {[0.5, 1, 2].map(s => (
                        <button 
                            key={s} 
                            onClick={() => setPlaybackSpeed(s)}
                            className={`flex-1 text-[10px] font-bold py-1.5 border border-gray-200 hover:border-[#990000] transition-colors rounded-none ${playbackSpeed === s ? 'bg-[#990000] text-white border-[#990000]' : 'bg-white text-gray-400'}`}>
                            {s}x
                        </button>
                    ))}
                </div>
          </div>
      </aside>

      {/* CENTER: CORE HUB */}
      <main className="flex-1 flex flex-col relative overflow-hidden">
        {/* TOP HUD */}
        <header className="h-16 bg-white border-b border-gray-100 flex items-center justify-between px-6 z-30 shadow-sm shrink-0">
          <div className="flex items-center gap-6">
                <button onClick={onExit} className="text-gray-400 hover:text-[#990000] transition-colors">
                    <ArrowLeft size={24} />
                </button>
                <div>
                    <h2 className="font-ao3-serif text-lg font-bold text-gray-900 leading-tight">
                        {session.config.title || "Island Life"}
                    </h2>
                    <div className="flex items-center gap-3 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                        <span className="flex items-center gap-1"><MapPin size={10} className="text-[#990000]" /> {session.sceneState?.activeLocation || "The Island"}</span>
                        <span>{session.currentLeafId ? `Story Pt. ${Object.keys(session.messageTree).length}` : "Initializing..."}</span>
                    </div>
                </div>
           </div>

           <div className="flex items-center gap-8">
                <div className="hidden lg:flex items-center gap-4 border-x border-gray-100 px-6">
                    <div className="flex flex-col items-end">
                        <span className="text-[10px] text-gray-400 font-bold uppercase">Residents</span>
                        <span className="text-lg font-bold text-[#990000]">{characters.length}</span>
                    </div>
                </div>
                <div className="flex items-center gap-4">
                    <div className="flex flex-col items-end">
                        <span className="text-[10px] text-gray-400 font-bold uppercase">
                            {session.worldMeta?.timeline && session.worldMeta.timeline.length > 0 ? session.worldMeta.timeline[session.worldMeta.timeline.length-1]?.year : `Day ${session.mapState?.day || 1}`}
                        </span>
                        <div className="flex items-center gap-2">
                            <span className="text-lg font-bold text-gray-800 tracking-tighter tabular-nums text-gray-900">
                                {session.mapState ? `${Math.floor(session.mapState.timeOfDay / 60).toString().padStart(2, '0')}:${(session.mapState.timeOfDay % 60).toString().padStart(2, '0')}` : "08:00"}
                            </span>
                            <div className="w-6 h-6 rounded-full bg-yellow-400 flex items-center justify-center text-white"><Sparkles size={12} fill="currentColor" /></div>
                        </div>
                    </div>
                    {isQueueProcessing && <Loader2 className="animate-spin text-[#990000]" size={20} />}
                </div>
           </div>

        </header>

        <div className="flex-1 relative bg-[#e5e5e5] overflow-hidden">
             {/* THE ISLAND MAP BACKGROUND */}
             {(!showIslandMap && !showRoster) && (
                 <div className="absolute inset-0 z-0 opacity-10 pointer-events-none flex items-center justify-center">
                    <Globe size={400} className="text-[#990000]" />
                 </div>
             )}

             <div className="absolute inset-0 overflow-y-auto">
                 <div className="p-8 h-full pb-32">
                     <WorldMap 
                         sessionLocations={session.mapState?.locations || []}
                         mapState={session.mapState}
                         onUpdateMapState={(mapState) => onUpdateSession({ mapState })}
                         inhabitants={characters} 
                         states={session.characterStates} 
                         onSelectCharacter={(char) => {
                             setViewingCharacter(char);
                             setShowRoster(true);
                         }}
                     />
                 </div>
             </div>

             {/* INPUT OVERLAY */}
             {!showRoster && (
                <div className="absolute bottom-12 left-0 right-0 z-30 flex justify-center px-4">
                    <div className="max-w-3xl w-full bg-white shadow-2xl p-2 flex items-center gap-2 border border-gray-200">
                        <textarea 
                           ref={textareaRef}
                           placeholder={isMetaMode ? "Type in the unexpected event here..." : "Speak/Action..."}
                           className="flex-1 p-3 text-sm focus:ring-0 outline-none resize-none h-12 bg-transparent text-gray-900"
                           value={input}
                           onChange={e => setInput(e.target.value)}
                           onKeyDown={e => {
                               if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (input.trim() && !isGenerating) handleGenerate(input, null, isMetaMode ? 'meta' : 'narrative'); }
                           }}
                        />
                        <button 
                           onClick={() => setIsMetaMode(!isMetaMode)}
                           className={`p-2 transition-colors ${isMetaMode ? 'text-blue-600' : 'text-gray-300'}`}
                           title="Toggle Meta Instruction Mode"
                        >
                            <Cpu size={20} />
                        </button>
                        <button 
                           onClick={() => handleGenerate(input, null, isMetaMode ? 'meta' : 'narrative')}
                           disabled={isGenerating || !input.trim()}
                           className="bg-[#990000] text-white p-3 hover:bg-[#770000] disabled:opacity-50 h-11 w-11 flex items-center justify-center transition-transform active:scale-95"
                        >
                            {isGenerating ? <Loader2 className="animate-spin" /> : <ArrowRight />}
                        </button>
                        <button 
                           onClick={() => setShowDirectorsBoard(true)}
                           className="text-[#990000] hover:text-[#770000] p-2 hover:bg-red-50 rounded-full transition-colors ml-1"
                           title="Simulation Settings"
                        >
                            <Settings size={24} strokeWidth={1.5} />
                        </button>
                    </div>
                </div>
             )}
        </div>

        {/* Mobile Tools View */}
        {mobileTab === 'tools' && (
            <div className="md:hidden fixed top-[73px] bottom-[60px] w-full bg-gray-100 z-30 overflow-y-auto p-4">
                <div className="grid grid-cols-2 gap-4">
                    <button onClick={() => setShowAddLore(true)} className="bg-white p-4 border border-gray-300 shadow-sm flex flex-col items-center gap-2 rounded-none">
                        <UserPlus size={24} className="text-[#990000]"/>
                        <span className="font-bold text-gray-700 text-sm">Add Lore/Char</span>
                    </button>
                    <button onClick={() => setShowBranchingMap(true)} className="bg-white p-4 border border-gray-300 shadow-sm flex flex-col items-center gap-2 rounded-none">
                        <GitGraph size={24} className="text-[#990000]"/>
                        <span className="font-bold text-gray-700 text-sm">Branching Map</span>
                    </button>
                    <button onClick={() => setShowDirectorsBoard(true)} className="bg-white p-4 border border-gray-300 shadow-sm flex flex-col items-center gap-2 rounded-none">
                        <Clapperboard size={24} className="text-[#990000]"/>
                        <span className="font-bold text-gray-700 text-sm">Director Board</span>
                    </button>
                    <button onClick={() => setShowRoster(true)} className="bg-white p-4 border border-gray-300 shadow-sm flex flex-col items-center gap-2 rounded-none">
                        <Users size={24} className="text-[#990000]"/>
                        <span className="font-bold text-gray-700 text-sm">Roster</span>
                    </button>
                    <button onClick={() => setShowWorldInfo(true)} className="bg-white p-4 border border-gray-300 shadow-sm flex flex-col items-center gap-2 rounded-none">
                        <Globe size={24} className="text-[#990000]"/>
                        <span className="font-bold text-gray-700 text-sm">World Info</span>
                    </button>
                </div>
            </div>
        )}

        {/* Mobile Bottom Navigation */}
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-300 flex justify-around items-center h-[60px] z-50 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
            <button 
                onClick={() => setMobileTab('story')}
                className={`flex flex-col items-center justify-center w-full h-full ${mobileTab === 'story' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
            >
                <Book size={20} />
                <span className="text-[10px] font-bold uppercase mt-1">Story</span>
            </button>
            {session.config.simulationMode === SimulationMode.Director && (
                <button 
                    onClick={() => setMobileTab('actions')}
                    className={`flex flex-col items-center justify-center w-full h-full ${mobileTab === 'actions' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
                >
                    <MessageSquare size={20} />
                    <span className="text-[10px] font-bold uppercase mt-1">Actions</span>
                </button>
            )}
            <button 
                onClick={() => setMobileTab('tools')}
                className={`flex flex-col items-center justify-center w-full h-full ${mobileTab === 'tools' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
            >
                <Settings size={20} />
                <span className="text-[10px] font-bold uppercase mt-1">Tools</span>
            </button>
        </div>
      </main>
      
      {/* MODAL: ADD LORE */}
      {showAddLore && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
             <div ref={addLoreModalRef} className="bg-white max-w-5xl w-full h-[85vh] flex flex-col shadow-2xl rounded-none border border-gray-300">
                <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50">
                    <h3 className="font-ao3-serif font-bold text-lg text-[#990000]">Add Character / Lore Mid-Story</h3>
                    <button onClick={() => setShowAddLore(false)}><X size={24} className="text-gray-500 hover:text-[#990000]"/></button>
                </div>
                <div className="flex-1 overflow-y-auto bg-gray-100 p-0">
                    <WikiImporter 
                        model={session.config.model}
                        onImport={handleImportMidStory}
                        onUpdateEntry={(updated) => {
                             const newEntries = session.wikiEntries.map(e => e.id === updated.id ? updated : e);
                             onUpdateSession({ wikiEntries: newEntries });
                        }}
                        onRemoveEntry={(id) => {
                             const newEntries = session.wikiEntries.filter(e => e.id !== id);
                             onUpdateSession({ wikiEntries: newEntries });
                        }}
                        onClearAll={() => {}}
                        existingEntries={session.wikiEntries}
                        library={library}
                        onAddToLibrary={onAddToLibrary}
                        onRemoveFromLibrary={onRemoveFromLibrary}
                    />
                </div>
             </div>
        </div>
      )}

      {/* MODAL: ISLAND MAP */}
      {showIslandMap && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
             <div className="bg-white max-w-6xl w-full h-[85vh] flex flex-col shadow-2xl rounded-none border border-gray-300 overflow-hidden">
                <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50 shrink-0">
                    <h3 className="font-ao3-serif font-bold text-lg text-[#990000]">Tomodachi Island Map</h3>
                    <button onClick={() => setShowIslandMap(false)}><X size={24} className="text-gray-500 hover:text-[#990000]"/></button>
                </div>
                <div className="flex-1 overflow-hidden p-0">
                    <WorldMap 
                        sessionLocations={session.mapState?.locations || []}
                        mapState={session.mapState}
                        onUpdateMapState={(mapState) => onUpdateSession({ mapState })}
                        inhabitants={characters} 
                        states={session.characterStates} 
                        onSelectCharacter={(char) => {
                            setViewingCharacter(char);
                            setShowIslandMap(false);
                            setShowRoster(true);
                        }}
                    />
                </div>
             </div>
        </div>
      )}

      {/* MODAL: ROSTER */}
      {showRoster && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
             <div ref={rosterModalRef} className="bg-white max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl rounded-none border border-gray-300">
                <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50">
                    <h3 className="font-ao3-serif font-bold text-lg text-[#990000] flex items-center gap-2">
                        Character Roster & State
                        <button 
                            onClick={() => { setShowRoster(false); setShowAddLore(true); }}
                            className="bg-[#990000] text-white p-1 px-3 text-xs flex items-center gap-1 hover:bg-red-800 transition-colors ml-4"
                        >
                            <UserPlus size={14}/> Add Characters
                        </button>
                    </h3>
                    <button onClick={() => setShowRoster(false)}><X size={24} className="text-gray-500 hover:text-[#990000]"/></button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 bg-gray-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {characters.map(char => {
                        const state = session.characterStates[char.id] || { characterId: char.id, emotion: 'Neutral', mood: 'Normal', stress: 0, hunger: 0, fatigue: 0, socialNeed: 0, notes: '' } as CharacterRuntimeState;
                        return (
                            <div 
                                key={char.id} 
                                ref={viewingCharacter?.id === char.id ? (el) => el?.scrollIntoView({ behavior: 'smooth', block: 'center' }) : null}
                                className={`p-4 border shadow-sm transition-all ${viewingCharacter?.id === char.id ? 'bg-[#990000]/5 border-[#990000] scale-[1.02] z-10' : 'bg-white border-gray-300'}`}
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <div>
                                        <h4 className="font-bold text-[#990000]">{char.name}</h4>
                                        {char.alignment && (
                                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">
                                                Alignment: {char.alignment}
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-xs bg-gray-100 px-2 py-0.5 rounded-none border border-gray-200">{char.fandom}</span>
                                </div>
                                <div className="space-y-3 text-sm">
                                    <div className="flex gap-2">
                                         <div className="flex-1">
                                             <label className="block text-xs font-bold text-gray-500 uppercase">Emotion</label>
                                             <input 
                                                 type="text" 
                                                 value={state.emotion} 
                                                 onChange={(e) => {
                                                     const newStates = { ...session.characterStates, [char.id]: { ...state, emotion: e.target.value } as CharacterRuntimeState };
                                                     onUpdateSession({ characterStates: newStates });
                                                 }}
                                                 className="w-full border-b border-gray-300 focus:border-[#990000] outline-none bg-white text-gray-900"
                                             />
                                         </div>
                                         <div className="flex-1">
                                             <label className="block text-xs font-bold text-gray-500 uppercase">Mood</label>
                                             <input 
                                                 type="text" 
                                                 value={state.mood || 'Normal'} 
                                                 onChange={(e) => {
                                                     const newStates = { ...session.characterStates, [char.id]: { ...state, mood: e.target.value } as CharacterRuntimeState };
                                                     onUpdateSession({ characterStates: newStates });
                                                 }}
                                                 className="w-full border-b border-gray-300 focus:border-[#990000] outline-none bg-white text-gray-900"
                                             />
                                         </div>
                                    </div>
                                    
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase">Hunger ({state.hunger || 0}%)</label>
                                            <input 
                                                type="range" min="0" max="100" 
                                                value={state.hunger || 0} 
                                                onChange={(e) => {
                                                    const newStates = { ...session.characterStates, [char.id]: { ...state, hunger: parseInt(e.target.value) } };
                                                    onUpdateSession({ characterStates: newStates });
                                                }}
                                                className="w-full accent-orange-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase">Fatigue ({state.fatigue || 0}%)</label>
                                            <input 
                                                type="range" min="0" max="100" 
                                                value={state.fatigue || 0} 
                                                onChange={(e) => {
                                                    const newStates = { ...session.characterStates, [char.id]: { ...state, fatigue: parseInt(e.target.value) } };
                                                    onUpdateSession({ characterStates: newStates });
                                                }}
                                                className="w-full accent-yellow-600"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase">Social Need ({state.socialNeed || 0}%)</label>
                                            <input 
                                                type="range" min="0" max="100" 
                                                value={state.socialNeed || 0} 
                                                onChange={(e) => {
                                                    const newStates = { ...session.characterStates, [char.id]: { ...state, socialNeed: parseInt(e.target.value) } };
                                                    onUpdateSession({ characterStates: newStates });
                                                }}
                                                className="w-full accent-blue-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase">Stress ({state.stress || 0}%)</label>
                                            <input 
                                                type="range" min="0" max="100" 
                                                value={state.stress || 0} 
                                                onChange={(e) => {
                                                    const newStates = { ...session.characterStates, [char.id]: { ...state, stress: parseInt(e.target.value) } };
                                                    onUpdateSession({ characterStates: newStates });
                                                }}
                                                className="w-full accent-[#990000]"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-gray-500 uppercase">Notes / Status</label>
                                        <input 
                                            type="text" 
                                            value={state.notes} 
                                            onChange={(e) => {
                                                const newStates = { ...session.characterStates, [char.id]: { ...state, notes: e.target.value } };
                                                onUpdateSession({ characterStates: newStates });
                                            }}
                                            className="w-full border-b border-gray-300 focus:border-[#990000] outline-none bg-white text-gray-900"
                                        />
                                    </div>
                                    
                                    <div className="pt-2 border-t border-gray-200">
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-2 text-center">Relationship Synergy</label>
                                        <div className="space-y-2">
                                           {Object.keys(session.relationships[char.id] || {}).map(targetId => {
                                               const bond = session.relationships[char.id][targetId];
                                               const targetChar = characters.find(c => c.id === targetId);
                                               if (!targetChar || !bond) return null;
                                               return (
                                                   <div key={targetId} className="bg-gray-50 p-2 text-[10px] border border-gray-200">
                                                        <span className="font-bold">{targetChar.name}</span> ({bond.type})
                                                        <div className="flex gap-2 text-[9px] mt-1 text-gray-500 font-bold uppercase overflow-x-auto whitespace-nowrap">
                                                            <span title="Trust" className="text-blue-500">TRU: {bond.stats.trust}</span>
                                                            <span title="Affection" className="text-pink-500">AFF: {bond.stats.affection}</span>
                                                            <span title="Respect" className="text-purple-500">RES: {bond.stats.respect}</span>
                                                            <span title="Rivalry" className="text-red-500">RIV: {bond.stats.rivalry}</span>
                                                        </div>
                                                        <div className="mt-1 text-gray-600 truncate italic">"{bond.memory[0] || 'No memory recorded'}"</div>
                                                   </div>
                                               );
                                           })}
                                           {(!session.relationships[char.id] || Object.keys(session.relationships[char.id]).length === 0) && (
                                               <div className="text-xs text-gray-400 italic text-center">No bonds formed yet...</div>
                                           )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
             </div>
        </div>
      )}

      {/* MODAL: DIRECTORS BOARD */}
      {showDirectorsBoard && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
             <div ref={directorsBoardRef} className="bg-white max-w-5xl w-full h-[85vh] flex flex-col shadow-2xl rounded-none border border-gray-300">
                <div className="flex border-b border-gray-300 bg-gray-100">
                     <button onClick={() => setDirectorsBoardTab('scene')} className={`px-6 py-3 font-bold text-sm border-r border-gray-300 ${directorsBoardTab === 'scene' ? 'bg-white text-[#990000] border-t-4 border-t-[#990000]' : 'text-gray-500 hover:bg-gray-200'}`}>Scene Control</button>
                     <button onClick={() => setDirectorsBoardTab('timeline')} className={`px-6 py-3 font-bold text-sm border-r border-gray-300 ${directorsBoardTab === 'timeline' ? 'bg-white text-[#990000] border-t-4 border-t-[#990000]' : 'text-gray-500 hover:bg-gray-200'}`}>Timeline</button>
                     <button onClick={() => setDirectorsBoardTab('hierarchy')} className={`px-6 py-3 font-bold text-sm border-r border-gray-300 ${directorsBoardTab === 'hierarchy' ? 'bg-white text-[#990000] border-t-4 border-t-[#990000]' : 'text-gray-500 hover:bg-gray-200'}`}>Hierarchy</button>
                     <div className="flex-1 flex justify-end items-center pr-4">
                         <button onClick={() => setShowDirectorsBoard(false)}><X size={24} className="text-gray-500 hover:text-[#990000]"/></button>
                     </div>
                </div>
                
                <div className="flex-1 overflow-y-auto p-6 bg-white">
                    {directorsBoardTab === 'scene' && (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {/* Location & Context */}
                                <div className="p-4 border border-gray-300 bg-gray-50">
                                    <h4 className="font-bold text-gray-700 mb-4 flex items-center gap-2"><MapPin size={16}/> Scene Context</h4>
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Active Location</label>
                                            <input 
                                                type="text" 
                                                value={session.sceneState?.activeLocation || ''}
                                                onChange={(e) => onUpdateSession({ sceneState: { ...session.sceneState, activeLocation: e.target.value } })}
                                                className="w-full p-2 border border-gray-300 rounded-none focus:border-[#990000] outline-none bg-white text-gray-900"
                                            />
                                        </div>
                                        <div>
                                             <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Director Mode (Pacing)</label>
                                             <select 
                                                value={session.sceneState?.currentDirectorMode}
                                                onChange={(e) => onUpdateSession({ sceneState: { ...session.sceneState, currentDirectorMode: e.target.value as DirectorMode } })}
                                                className="w-full p-2 border border-gray-300 rounded-none focus:border-[#990000] outline-none bg-white text-gray-900"
                                             >
                                                 {Object.values(DirectorMode).map(m => <option key={m} value={m}>{m}</option>)}
                                             </select>
                                        </div>
                                    </div>
                                </div>
                                
                                {/* Active Characters */}
                                <div className="p-4 border border-gray-300 bg-gray-50">
                                     <h4 className="font-bold text-gray-700 mb-4 flex items-center gap-2"><Users size={16}/> Active Characters</h4>
                                     <div className="space-y-2 max-h-40 overflow-y-auto">
                                         {characters.map(char => (
                                             <label key={char.id} className="flex items-center gap-2 cursor-pointer hover:bg-gray-100 p-1">
                                                 <input 
                                                    type="checkbox" 
                                                    checked={session.sceneState?.activeCharacterIds.includes(char.id)}
                                                    onChange={(e) => {
                                                        const currentIds = session.sceneState?.activeCharacterIds || [];
                                                        let newIds;
                                                        if (e.target.checked) newIds = [...currentIds, char.id];
                                                        else newIds = currentIds.filter(id => id !== char.id);
                                                        onUpdateSession({ sceneState: { ...session.sceneState, activeCharacterIds: newIds } });
                                                    }}
                                                    className="accent-[#990000]"
                                                 />
                                                 <span className="text-sm text-gray-800">{char.name}</span>
                                             </label>
                                         ))}
                                     </div>
                                </div>
                            </div>
                            
                            {/* Consequences */}
                            <div className="p-4 border border-gray-300 bg-gray-50">
                                <h4 className="font-bold text-gray-700 mb-4 flex items-center gap-2"><Activity size={16}/> Active Consequences / Plot Flags</h4>
                                <div className="space-y-2">
                                    {session.consequences?.map(con => (
                                        <div key={con.id} className="flex items-center gap-2 bg-white border border-gray-200 p-2">
                                            <input 
                                                type="checkbox" 
                                                checked={con.active}
                                                onChange={(e) => {
                                                    const updated = session.consequences.map(c => c.id === con.id ? { ...c, active: e.target.checked } : c);
                                                    onUpdateSession({ consequences: updated });
                                                }}
                                                className="accent-[#990000]"
                                            />
                                            {editingConsequenceId === con.id ? (
                                                <div className="flex-1 flex gap-2">
                                                    <input 
                                                        type="text" 
                                                        value={editConsequenceText}
                                                        onChange={(e) => setEditConsequenceText(e.target.value)}
                                                        className="flex-1 border border-gray-300 p-1 text-sm bg-white text-gray-900"
                                                    />
                                                    <button onClick={() => handleUpdateConsequence(con.id)} className="text-green-600"><Save size={14}/></button>
                                                </div>
                                            ) : (
                                                <div className="flex-1">
                                                    <div className="font-bold text-sm">{con.name} <span className={`text-[10px] uppercase px-1 border ${con.severity === 'Critical' ? 'border-red-500 text-red-600' : 'border-gray-300 text-gray-500'}`}>{con.severity}</span></div>
                                                    <div className="text-xs text-gray-600">{con.description}</div>
                                                </div>
                                            )}
                                            <button onClick={() => { setEditingConsequenceId(con.id); setEditConsequenceText(con.description); }} className="text-gray-400 hover:text-gray-700"><Edit2 size={14}/></button>
                                            <button onClick={() => handleDeleteConsequence(con.id)} className="text-gray-400 hover:text-red-600"><Trash2 size={14}/></button>
                                        </div>
                                    ))}
                                    {session.consequences?.length === 0 && <p className="text-gray-400 italic text-sm">No active consequences.</p>}
                                </div>
                            </div>
                        </div>
                    )}
                    
                    {directorsBoardTab === 'timeline' && (
                         <div className="space-y-4">
                             {session.worldMeta?.timeline.map((evt, idx) => (
                                 <div key={idx} className="flex gap-4 p-2 hover:bg-gray-50 border-b border-gray-100 last:border-0">
                                     <div className="w-20 text-right text-sm font-bold text-gray-500">{evt.year}</div>
                                     <div className="flex-1 border-l-2 border-gray-200 pl-4">
                                         <p className="text-sm font-ao3-serif text-gray-800">{evt.description}</p>
                                         <span className="text-[10px] text-gray-400 uppercase">{evt.sourceFandom}</span>
                                     </div>
                                 </div>
                             ))}
                         </div>
                    )}
                    
                     {directorsBoardTab === 'hierarchy' && (
                         <div className="space-y-6">
                            {Object.entries(session.worldMeta?.hierarchy || {}).map(([category, tiers]) => (
                                <div key={category}>
                                    <h4 className="font-bold text-[#990000] border-b border-gray-200 mb-2">{category}</h4>
                                    <div className="space-y-2">
                                        {(tiers as HierarchyTier[]).map((tier, idx) => (
                                            <div key={idx} className="flex gap-4 text-sm">
                                                <div className="w-48 font-bold text-gray-600 bg-gray-50 p-2">{tier.tierName}</div>
                                                <div className="flex-1 p-2 flex flex-wrap gap-2">
                                                    {tier.entities.map((e, ei) => (
                                                        <span key={ei} className="border border-gray-300 px-2 py-0.5 bg-white text-gray-800 font-ao3-serif">{e.name}</span>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                         </div>
                    )}
                </div>
             </div>
        </div>
      )}

      {/* MODAL: BRANCHING MAP */}
      {showBranchingMap && (
          <BranchingMap 
              messageTree={session.messageTree} 
              currentLeafId={session.currentLeafId} 
              onNodeSelect={handleBranchSelect} 
              onClose={() => setShowBranchingMap(false)} 
          />
      )}

      {/* MODAL: WORLD INFO (NARRATIVE LOG) */}
      {showWorldInfo && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
             <div ref={worldInfoModalRef} className="bg-white max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl rounded-none border border-gray-300">
                <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50">
                    <h3 className="font-ao3-serif font-bold text-lg text-[#990000]">Simulation Metadata</h3>
                    <button onClick={() => setShowWorldInfo(false)}><X size={24} className="text-gray-500 hover:text-[#990000]"/></button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 bg-white space-y-6">
                    <div>
                         <h4 className="font-bold text-gray-800 border-b border-gray-200 mb-2">Narrative Config</h4>
                         <div className="grid grid-cols-2 gap-4 text-sm">
                             <div className="col-span-2"><span className="text-gray-500">Rules/Modifiers:</span> <span className="font-bold whitespace-pre-wrap block mt-1">{session.config.modifiers || 'None'}</span></div>
                         </div>
                    </div>
                    
                    <div>
                        <h4 className="font-bold text-gray-800 border-b border-gray-200 mb-2">Story Events (So far)</h4>
                        <div className="space-y-3 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-300 before:to-transparent">
                            {(session.narrativeEvents as NarrativeEvent[] | undefined)?.map((evt, idx) => (
                                <div key={idx} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                                    <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-slate-300 group-[.is-active]:bg-[#990000] text-slate-500 group-[.is-active]:text-emerald-50 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
                                        <Clock size={16} className="text-white"/>
                                    </div>
                                    <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-slate-200 shadow bg-white">
                                        <div className="flex items-center justify-between space-x-2 mb-1">
                                            <div className="font-bold text-slate-900 text-sm">{evt.inStoryTime}</div>
                                        </div>
                                        <div className="text-slate-500 text-sm">{evt.description}</div>
                                    </div>
                                </div>
                            ))}
                            {(!session.narrativeEvents || session.narrativeEvents.length === 0) && <p className="text-gray-400 italic text-sm pl-8">No events recorded yet.</p>}
                        </div>
                    </div>
                </div>
             </div>
          </div>
      )}
    </div>
  );
};
