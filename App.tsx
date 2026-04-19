
import React, { useState, useEffect, useRef } from 'react';
import { AppState, SimulationSession, StoryNode, WikiEntry, DnDAlignment, WorldType, SimulationMode, SimulationType, RoleAssignment, NarrativePOV, NarrativeTense, WorldSeed, WorldMeta, WorldGenerationMode, HierarchyTier, NarrativeEvent, ToneType, CanonStrictness, GenerationTask, AdaptedEntity, ScenarioHook, SimulationConfig, HierarchyEntity, RoleplayType, DirectorMode, IntegrationMode, PowerScaling, SettingTemplate, GenerationResult, MapState } from './types';
import { WikiImporter } from './components/WikiImporter';
import { SimulationReader } from './components/SimulationReader';
import { HoldToDeleteButton } from './components/HoldToDeleteButton';
import { TagInput } from './components/TagInput';
import { QuotaExhaustedModal } from './components/QuotaExhaustedModal';
import { DisclaimerModal } from './components/DisclaimerModal';
import { generateStorySegment, generateWorldMeta, assistWorldLogic, adaptSingleEntity, generateScenarioHooks, generateWorldGenesis, extractTextFromMedia, generateMapLayout } from './services/geminiService';
import { Activity, Check, AlertTriangle, BookOpen, AlertCircle, Sparkles, PlusCircle, LayoutDashboard, Clock, Hammer, Globe, Eye, ArrowRight, ArrowLeft, List, Crown, Settings2, GitFork, MapPin, Download, Upload, Trash2, Save, Cpu, MessageSquare, Copy, Search, X, Loader2, Tag, Layers, Undo, Redo, Edit2, XCircle, Plus, Wand2, GripVertical, ChevronDown, User, Network, Trash, RefreshCw, Settings, Maximize2, Minimize2, Info, Users, FileText, Play, Box, HeartPulse } from 'lucide-react';
import { motion } from 'motion/react';
import { FirebaseSync } from './src/components/FirebaseSync';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { useModalAccessibility } from './hooks/useModalAccessibility';
// @ts-ignore
import mammoth from 'mammoth';
import { useStore } from './src/store/useStore';
import { INITIAL_DRAFT_CONFIG, DEFAULT_SYSTEM_ENTRIES, DRAFT_AUTOSAVE_KEY, DISCLAIMER_KEY } from './src/constants';


// ... (keep extractDeterministicMeta) ...
// DETERMINISTIC EXTRACTOR HELPER
const extractDeterministicMeta = (entries: WikiEntry[]): WorldMeta => {
    const timeline: any[] = [];
    const hierarchy: Record<string, HierarchyTier[]> = {
        'Power': [
             { tierName: 'S-Tier (Cosmic/Gods)', entities: [] },
             { tierName: 'A-Tier (Superhuman)', entities: [] },
             { tierName: 'B-Tier (Elite)', entities: [] },
             { tierName: 'C-Tier (Standard)', entities: [] },
             { tierName: 'F-Tier (Civilian)', entities: [] },
        ],
        'Political': [
            { tierName: 'Ruling Class', entities: [] },
            { tierName: 'Influential', entities: [] },
            { tierName: 'Common', entities: [] },
        ]
    };

    const powerKeywords = {
        S: ['god', 'deity', 'cosmic', 'immortal', 'omnipotent', 'primordial'],
        A: ['superhuman', 'hero', 'villain', 'magic', 'cyborg', 'advanced'],
        B: ['soldier', 'veteran', 'elite', 'knight', 'captain'],
        C: ['human', 'citizen', 'average'],
        F: ['child', 'pet', 'weak']
    };

    const addEntity = (tierKey: string, index: number, name: string) => {
        if (!hierarchy[tierKey]) return;
        hierarchy[tierKey][index].entities.push({ name, subtypes: [] });
    };

    entries.forEach(entry => {
        // 1. Timeline Extraction (Regex for Years)
        // Improved regex to catch more date formats
        const yearMatches = entry.content.matchAll(/(?:in|year|date|born|founded|circa|est\.|since)\s*[:\s]?\s*(\d{4}|ancient|prehistoric|\d{1,2}(?:st|nd|rd|th)?\s+century)/gi);
        for (const match of yearMatches) {
            const yearStr = match[1];
            // Simple dedupe check
            if (!timeline.some(t => t.year === yearStr && t.description.includes(entry.name))) {
                let era = 'Historical';
                const yearNum = parseInt(yearStr);
                if (!isNaN(yearNum)) {
                     if (yearNum > 2050) era = 'Future';
                     else if (yearNum > 1900) era = 'Modern';
                } else if (yearStr.toLowerCase().includes('ancient') || yearStr.toLowerCase().includes('prehistoric')) {
                     era = 'Ancient';
                }

                timeline.push({
                    era: era,
                    year: yearStr,
                    description: `Key event involving ${entry.name}.`,
                    sourceFandom: entry.fandom || 'General'
                });
            }
        }

        // 2. Hierarchy Placement (Keyword Guessing)
        if (entry.category === 'Character' || entry.category === 'Species') {
            const contentLower = entry.content.toLowerCase();
            let placed = false;
            
            // Try S
            if (powerKeywords.S.some(k => contentLower.includes(k))) {
                addEntity('Power', 0, entry.name);
                placed = true;
            } else if (powerKeywords.A.some(k => contentLower.includes(k))) {
                addEntity('Power', 1, entry.name);
                placed = true;
            } else if (powerKeywords.B.some(k => contentLower.includes(k))) {
                 addEntity('Power', 2, entry.name);
                 placed = true;
            }
            
            if (!placed) {
                // Default to C if character
                addEntity('Power', 3, entry.name);
            }
        }
        
        if (entry.category === 'Country' || entry.category === 'Facility') {
             addEntity('Political', 1, entry.name);
        }
    });

    return { timeline: timeline.sort((a,b) => (parseInt(a.year)||0) - (parseInt(b.year)||0)), hierarchy, entityAdaptations: {} };
};

const App: React.FC = () => {
  const { setAppState, ...state } = useStore();
  const setState = setAppState;

  
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [dashboardSearch, setDashboardSearch] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedImportSimId, setSelectedImportSimId] = useState<string | null>(null);
  
  // Disclaimer Modal State
  const [showDisclaimer, setShowDisclaimer] = useState(false);

  // Quota Modal State
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);
  
  // World Preview UI State
  const [activeHierarchyTab, setActiveHierarchyTab] = useState<string>('Power');
  const [previewTab, setPreviewTab] = useState<'timeline' | 'hierarchy' | 'integration'>('integration');
  const [generationMode, setGenerationMode] = useState<WorldGenerationMode>(WorldGenerationMode.MaintainAndFill);
  
  // Specific Modifiers
  const [timelineModifier, setTimelineModifier] = useState('');
  const [hierarchyModifier, setHierarchyModifier] = useState('');
  const [integrationModifier, setIntegrationModifier] = useState('');

  // AI Assistant State
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [aiAssistantPrompt, setAiAssistantPrompt] = useState('');
  const [isAiAssistantThinking, setIsAiAssistantThinking] = useState(false);

  // Manual Timeline Editing State
  const [isAddingEvent, setIsAddingEvent] = useState(false); // Only used for manual now
  const [newEventYear, setNewEventYear] = useState('');
  const [newEventDesc, setNewEventDesc] = useState('');
  const [editingTimelineIdx, setEditingTimelineIdx] = useState<number | null>(null);
  const [editTimelineDesc, setEditTimelineDesc] = useState('');
  
  // Integration Editing State
  const [viewingAdaptationId, setViewingAdaptationId] = useState<string | null>(null); // For the detailed menu
  const [editAdaptationValues, setEditAdaptationValues] = useState<AdaptedEntity | null>(null);
  const [aiAdaptPrompt, setAiAdaptPrompt] = useState('');
  const [isAiAdapting, setIsAiAdapting] = useState(false);
  
  // Drag and Drop State (Timeline/Entity)
  const [draggedTimelineIdx, setDraggedTimelineIdx] = useState<number | null>(null);
  const [draggedEntity, setDraggedEntity] = useState<{ name: string, sourceTierIdx: number } | null>(null);
  const [dragOverTierIdx, setDragOverTierIdx] = useState<number | null>(null); // For visual feedback
  
  // --- SINGLE FANDOM STATES ---
  const [scenarioHooks, setScenarioHooks] = useState<ScenarioHook[]>([]);
  const [isGeneratingHooks, setIsGeneratingHooks] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleCharId, setNewRoleCharId] = useState('');

  // --- ORIGINAL UNIVERSE STATES ---
  const [isGeneratingGenesis, setIsGeneratingGenesis] = useState(false);
  const [isImportingFile, setIsImportingFile] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const settingsFileInputRef = useRef<HTMLInputElement>(null);
  const dashboardImportRef = useRef<HTMLInputElement>(null);
  const setupImportRef = useRef<HTMLInputElement>(null);
  
  // Logic Preview Abort Controller
  const previewAbortRef = useRef<AbortController | null>(null);
  
  // Mobile Tab State
  const [mobileSetupTab, setMobileSetupTab] = useState<'config' | 'wiki' | 'preview'>('config');

  const importModalRef = useModalAccessibility(showImportModal, () => setShowImportModal(false));
  const integrationDetailRef = useModalAccessibility(!!viewingAdaptationId, () => setViewingAdaptationId(null));

  // ... (keep useEffects and existing handler logic) ...
  // --- PERSISTENT GENERATION WORKER ---
  useEffect(() => {
    const processQueue = async () => {
      const task = state.generationQueue.find(t => t.status === 'queued');
      if (!task || state.isGenerating) return;

      setState(prev => ({
        ...prev,
        isGenerating: true,
        generationQueue: prev.generationQueue.map(t => t.id === task.id ? { ...t, status: 'processing' } : t)
      }));

      try {
          if (task.type === 'narrative') {
              const session = state.simulations.find(s => s.id === task.sessionId);
              if (!session) throw new Error("Session not found");
              
              const history: StoryNode[] = [];
              let currId: string | null = session.currentLeafId;
              while(currId && session.messageTree[currId]) {
                  history.unshift(session.messageTree[currId]);
                  currId = session.messageTree[currId].parentId;
              }

              const taskAbortController = new AbortController();
              const response = await generateStorySegment(session, history, "", taskAbortController.signal);
              
              const aiNode: StoryNode = {
                  id: crypto.randomUUID(),
                  parentId: session.currentLeafId,
                  childrenIds: [],
                  role: 'model',
                  content: response.content,
                  suggestions: response.suggestions,
                  choices: response.choices,
                  sceneHeader: response.sceneHeader,
                  telltaleTags: response.telltaleTags,
                  timestamp: Date.now()
              };

              const newEvents = (response.newKeyEvents || []).map(evt => ({
                  id: crypto.randomUUID(),
                  description: evt.description || "Unknown Event",
                  inStoryTime: evt.inStoryTime || "Unknown Time",
                  realTimestamp: Date.now()
              })) as NarrativeEvent[];

              let updatedCharStates = { ...session.characterStates };
              if (response.updatedCharacterStates) {
                  response.updatedCharacterStates.forEach(st => {
                      updatedCharStates[st.characterId] = { ...updatedCharStates[st.characterId], ...st };
                  });
              }

              let updatedRelationships = { ...(session.relationships || {}) };
              if (response.updatedRelationships) {
                  Object.keys(response.updatedRelationships).forEach(id1 => {
                      if (!updatedRelationships[id1]) updatedRelationships[id1] = {};
                      Object.keys(response.updatedRelationships![id1]).forEach(id2 => {
                           updatedRelationships[id1][id2] = { ...updatedRelationships[id1][id2], ...response.updatedRelationships![id1][id2] };
                      });
                  });
              }

              let updatedConsequences = [ ...(session.consequences || []) ];
              if (response.newConsequences) {
                  response.newConsequences.forEach(c => {
                      const existingIdx = updatedConsequences.findIndex(ex => ex.id === c.id || ex.name === c.name);
                      if (existingIdx !== -1) {
                           updatedConsequences[existingIdx] = { ...updatedConsequences[existingIdx], ...c };
                      } else {
                           if (!c.id) c.id = crypto.randomUUID();
                           updatedConsequences.push(c);
                      }
                  });
              }

              const updatedTree = { ...session.messageTree };
              updatedTree[aiNode.id] = aiNode;
              if (session.currentLeafId && updatedTree[session.currentLeafId]) {
                  updatedTree[session.currentLeafId].childrenIds.push(aiNode.id);
              }

              setState(prev => ({
                  ...prev,
                  isGenerating: false,
                  generationQueue: prev.generationQueue.map(t => t.id === task.id ? { ...t, status: 'completed' } : t),
                  simulations: prev.simulations.map(s => s.id === session.id ? {
                      ...s,
                      messageTree: updatedTree,
                      currentLeafId: aiNode.id,
                      lastModified: Date.now(),
                      narrativeEvents: [...(s.narrativeEvents || []), ...newEvents],
                      characterStates: updatedCharStates,
                      relationships: updatedRelationships,
                      consequences: updatedConsequences
                  } : s)
              }));
          }
          // Add other task types if needed
      } catch (err: any) {
          console.error("Queue Task Failed", err);
          setState(prev => ({
            ...prev,
            isGenerating: false,
            generationQueue: prev.generationQueue.map(t => t.id === task.id ? { ...t, status: 'failed', retries: t.retries + 1 } : t)
          }));
      }
    };

    const interval = setInterval(processQueue, 3000);
    return () => clearInterval(interval);
  }, [state.generationQueue, state.isGenerating, state.simulations]);

  const handleHandleAddToGenerationQueue = (task: { sessionId: string, type: 'narrative' | 'world_meta' | 'wiki_import' | 'scene_genesis', prompt: string }) => {
      const newTask = {
          ...task,
          id: crypto.randomUUID(),
          status: 'queued' as const,
          createdAt: Date.now(),
          retries: 0
      };
      setState(prev => ({ ...prev, generationQueue: [...prev.generationQueue, newTask] }));
  };

  const getCurrentWorldMeta = () => {
      if (state.draftWorldMetaIndex >= 0 && state.draftWorldMetaIndex < state.draftWorldMetaHistory.length) {
          return state.draftWorldMetaHistory[state.draftWorldMetaIndex];
      }
      return undefined;
  };

  useEffect(() => {
      if (state.view === 'setup' && state.draftWorldMetaHistory.length === 0 && state.draftWikiEntries.length > DEFAULT_SYSTEM_ENTRIES.length) {
           const deterministic = extractDeterministicMeta(state.draftWikiEntries);
           setState(prev => ({
               ...prev,
               draftWorldMetaHistory: [deterministic],
               draftWorldMetaIndex: 0
           }));
      }
  }, [state.draftWikiEntries, state.view]);

  // Persistence handled by zustand store


  const updateDraftConfig = (key: keyof SimulationConfig, value: any) => {
    setState(prev => ({
      ...prev,
      draftConfig: { ...prev.draftConfig, [key]: value },
    }));
  };

  const pushWikiEntriesHistory = (newEntries: WikiEntry[]) => {
      setState(prev => {
          const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
          newHistory.push(newEntries);
          if (newHistory.length > 20) newHistory.shift();
          return {
              ...prev,
              draftWikiEntries: newEntries,
              draftWikiEntriesHistory: newHistory,
              draftWikiEntriesIndex: newHistory.length - 1
          };
      });
  };

  const handleWikiHistoryNav = (direction: 'prev' | 'next') => {
      setState(prev => {
          const newIndex = direction === 'prev' ? Math.max(0, prev.draftWikiEntriesIndex - 1) : Math.min(prev.draftWikiEntriesHistory.length - 1, prev.draftWikiEntriesIndex + 1);
          return { 
              ...prev, 
              draftWikiEntriesIndex: newIndex,
              draftWikiEntries: prev.draftWikiEntriesHistory[newIndex] || prev.draftWikiEntries
          };
      });
  };

  // ... (keep existing handlers like handleUpdateEntry, handleRemoveEntry, handleReorderEntry etc.) ...
  const handleUpdateEntry = (updated: WikiEntry) => {
    setState(prev => {
        const newEntries = prev.draftWikiEntries.map(e => e.id === updated.id ? updated : e);
        const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
        newHistory.push(newEntries);
        if (newHistory.length > 20) newHistory.shift();
        return {
            ...prev,
            draftWikiEntries: newEntries,
            draftWikiEntriesHistory: newHistory,
            draftWikiEntriesIndex: newHistory.length - 1
        };
    });
  };

  const handleRemoveEntry = (id: string) => {
    setState(prev => {
        const newEntries = prev.draftWikiEntries.filter(e => e.id !== id);
        const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
        newHistory.push(newEntries);
        if (newHistory.length > 20) newHistory.shift();
        return {
            ...prev,
            draftWikiEntries: newEntries,
            draftWikiEntriesHistory: newHistory,
            draftWikiEntriesIndex: newHistory.length - 1
        };
    });
  };
  
  const handleReorderEntry = (draggedId: string, targetId: string) => {
      setState(prev => {
          const entries = [...prev.draftWikiEntries];
          const draggedIdx = entries.findIndex(e => e.id === draggedId);
          const targetIdx = entries.findIndex(e => e.id === targetId);
          if (draggedIdx === -1 || targetIdx === -1) return prev;
          const [removed] = entries.splice(draggedIdx, 1);
          entries.splice(targetIdx, 0, removed);
          
          const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
          newHistory.push(entries);
          if (newHistory.length > 20) newHistory.shift();
          return { 
              ...prev, 
              draftWikiEntries: entries,
              draftWikiEntriesHistory: newHistory,
              draftWikiEntriesIndex: newHistory.length - 1
          };
      });
  };

  const handleClearAllEntries = () => {
      setState(prev => {
          const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
          newHistory.push([]);
          if (newHistory.length > 20) newHistory.shift();
          return { 
              ...prev, 
              draftWikiEntries: [],
              draftWikiEntriesHistory: newHistory,
              draftWikiEntriesIndex: newHistory.length - 1
          };
      });
  };

  const handleRestoreDefaults = () => {
      setState(prev => {
          const existingIds = new Set(prev.draftWikiEntries.map(e => e.id));
          const missingDefaults = DEFAULT_SYSTEM_ENTRIES.filter(e => !existingIds.has(e.id));
          const newEntries = [...prev.draftWikiEntries, ...missingDefaults];
          
          const newHistory = prev.draftWikiEntriesHistory.slice(0, prev.draftWikiEntriesIndex + 1);
          newHistory.push(newEntries);
          if (newHistory.length > 20) newHistory.shift();
          return { 
              ...prev, 
              draftWikiEntries: newEntries,
              draftWikiEntriesHistory: newHistory,
              draftWikiEntriesIndex: newHistory.length - 1
          };
      });
  };

  const handleAddToLibrary = (entry: WikiEntry) => {
    setState(prev => {
        if (prev.library.some(e => e.id === entry.id)) return prev;
        return { ...prev, library: [...prev.library, entry] };
    });
  };

  const handleRemoveFromLibrary = (id: string) => {
      setState(prev => ({ ...prev, library: prev.library.filter(e => e.id !== id) }));
  };
  
  const handleAcceptDisclaimer = () => {
      localStorage.setItem(DISCLAIMER_KEY, 'true');
      setShowDisclaimer(false);
  };

  // ... (keep preview handlers like cancelPreviewGeneration, handlePreviewWorld, handleClearSection etc.) ...
  const cancelPreviewGeneration = () => {
      if (previewAbortRef.current) {
          previewAbortRef.current.abort();
          previewAbortRef.current = null;
      }
      setState(prev => ({ 
          ...prev, 
          isGenerating: false,
          view: prev.view === 'building_world' ? 'setup' : prev.view
      }));
      setLoadingProgress(0);
  };

  const handlePreviewWorld = async (targetSection?: 'timeline' | 'hierarchy' | 'integration') => {
    if (!state.draftConfig.title || state.draftWikiEntries.length <= 1) {
        alert("Please set a Title and add at least one Wiki Entry/Lore to preview.");
        return;
    }
    cancelPreviewGeneration();
    setState(prev => ({ ...prev, isGenerating: true }));
    setLoadingProgress(0);
    const controller = new AbortController();
    previewAbortRef.current = controller;
    const contextMeta = getCurrentWorldMeta();
    let appliedModifier = '';
    if (targetSection === 'timeline') appliedModifier = timelineModifier;
    else if (targetSection === 'hierarchy') appliedModifier = hierarchyModifier;
    else if (targetSection === 'integration') appliedModifier = integrationModifier;
    else appliedModifier = [timelineModifier, hierarchyModifier, integrationModifier].filter(m => m).join('\n');

    try {
        const worldMeta = await generateWorldMeta(
            state.draftConfig, 
            state.draftWikiEntries, 
            controller.signal,
            (p) => setLoadingProgress(p),
            contextMeta,
            appliedModifier,
            generationMode,
            targetSection
        );
        const validatedMeta: WorldMeta = {
            timeline: Array.isArray(worldMeta.timeline) ? worldMeta.timeline : [],
            hierarchy: (worldMeta.hierarchy && typeof worldMeta.hierarchy === 'object') ? worldMeta.hierarchy : {},
            entityAdaptations: worldMeta.entityAdaptations || {}
        };
        if (targetSection && contextMeta) {
             if (targetSection === 'timeline') {
                 validatedMeta.hierarchy = contextMeta.hierarchy;
                 validatedMeta.entityAdaptations = contextMeta.entityAdaptations;
             } else if (targetSection === 'hierarchy') {
                 validatedMeta.timeline = contextMeta.timeline;
                 validatedMeta.entityAdaptations = contextMeta.entityAdaptations;
             } else if (targetSection === 'integration') {
                 validatedMeta.timeline = contextMeta.timeline;
                 validatedMeta.hierarchy = contextMeta.hierarchy;
             }
        }
        setState(prev => {
            const newHistory = [...prev.draftWorldMetaHistory.slice(0, prev.draftWorldMetaIndex + 1), validatedMeta];
            return {
                ...prev,
                draftWorldMetaHistory: newHistory,
                draftWorldMetaIndex: newHistory.length - 1,
                isGenerating: false
            };
        });
        const keys = Object.keys(validatedMeta.hierarchy);
        setActiveHierarchyTab(keys.length > 0 ? keys[0] : 'Power');
        if (targetSection === 'timeline') setTimelineModifier('');
        else if (targetSection === 'hierarchy') setHierarchyModifier('');
        else if (targetSection === 'integration') setIntegrationModifier('');
        else {
            setTimelineModifier('');
            setHierarchyModifier('');
            setIntegrationModifier('');
        }
    } catch (e: any) {
        if (e.name !== 'AbortError') {
            if (e.message && (e.message.includes('429') || e.message.includes('Resource has been exhausted'))) {
               setShowQuotaModal(true);
            } else {
               console.error(e);
               alert("Failed to enhance world preview. Please check your connection and try again.");
            }
        }
        setState(prev => ({ ...prev, isGenerating: false }));
    } finally {
        previewAbortRef.current = null;
        setLoadingProgress(0);
    }
  };

  const handleClearSection = (section: 'timeline' | 'hierarchy' | 'integration') => {
      const current = getCurrentWorldMeta();
      if (!current) return;
      const updates: Partial<WorldMeta> = {};
      if (section === 'timeline') {
          updates.timeline = [];
      } else if (section === 'hierarchy') {
          const cleanedHierarchy = { ...current.hierarchy };
          Object.keys(cleanedHierarchy).forEach(k => {
              if(cleanedHierarchy[k]) {
                  cleanedHierarchy[k] = cleanedHierarchy[k].map(t => ({ ...t, entities: [] }));
              }
          });
          updates.hierarchy = cleanedHierarchy;
      } else if (section === 'integration') {
          updates.entityAdaptations = {};
      }
      updateWorldMeta({ ...current, ...updates });
  };
  
  const handleClearSingleAdaptation = (entryId: string) => {
       const current = getCurrentWorldMeta();
       if (!current) return;
       const newAdaptations = { ...current.entityAdaptations };
       if (newAdaptations[entryId]) {
           delete newAdaptations[entryId];
           updateWorldMeta({ ...current, entityAdaptations: newAdaptations });
       }
  };

  const handleWorldHistoryNav = (direction: 'prev' | 'next') => {
      setState(prev => {
          const newIndex = direction === 'prev' ? Math.max(0, prev.draftWorldMetaIndex - 1) : Math.min(prev.draftWorldMetaHistory.length - 1, prev.draftWorldMetaIndex + 1);
          return { ...prev, draftWorldMetaIndex: newIndex };
      });
  };
  
  const updateWorldMeta = (newMeta: WorldMeta) => {
       setState(prev => {
           const newHistory = prev.draftWorldMetaHistory.slice(0, prev.draftWorldMetaIndex + 1);
           newHistory.push(newMeta);
           if (newHistory.length > 20) newHistory.shift();
           return {
               ...prev,
               draftWorldMetaHistory: newHistory,
               draftWorldMetaIndex: newHistory.length - 1
           };
      });
  };

  const handleSaveAdaptation = () => {
      if (!viewingAdaptationId || !editAdaptationValues) return;
      const current = getCurrentWorldMeta();
      if (!current) return;
      const newAdaptations = { ...current.entityAdaptations };
      newAdaptations[viewingAdaptationId] = editAdaptationValues;
      updateWorldMeta({ ...current, entityAdaptations: newAdaptations });
  };
  
  const handleAiAdapt = async () => {
      if (!viewingAdaptationId) return;
      const entry = state.draftWikiEntries.find(e => e.id === viewingAdaptationId);
      if (!entry) return;
      setIsAiAdapting(true);
      try {
          const adapted = await adaptSingleEntity(entry, state.draftConfig, aiAdaptPrompt);
          setEditAdaptationValues(adapted);
          setAiAdaptPrompt('');
      } catch (e: any) {
           console.error(e);
           alert("Adaptation failed.");
      } finally {
          setIsAiAdapting(false);
      }
  };

  const handleMoveEntity = (entityName: string, targetTierIdx: number) => {
      const current = getCurrentWorldMeta();
      if (!current) return;
      const newHierarchy = JSON.parse(JSON.stringify(current.hierarchy));
      const tiers = newHierarchy[activeHierarchyTab];
      if (!tiers) return;
      let entityObj: HierarchyEntity = { name: entityName, subtypes: [] };
      tiers.forEach((tier: any) => {
          const idx = tier.entities.findIndex((e: any) => e.name === entityName);
          if (idx !== -1) {
              entityObj = tier.entities[idx];
              tier.entities.splice(idx, 1);
          }
      });
      if (tiers[targetTierIdx]) {
        tiers[targetTierIdx].entities.push(entityObj);
      }
      updateWorldMeta({ ...current, hierarchy: newHierarchy });
  };
  
  const handleDeleteTierEntity = (tierIdx: number, entityIdx: number) => {
       const current = getCurrentWorldMeta();
       if (!current) return;
       const newHierarchy = JSON.parse(JSON.stringify(current.hierarchy));
       const tiers = newHierarchy[activeHierarchyTab];
       if (!tiers) return;
       tiers[tierIdx].entities.splice(entityIdx, 1);
       updateWorldMeta({ ...current, hierarchy: newHierarchy });
  };

  // ... (drag handlers) ...
  const onDragStartEntity = (e: React.DragEvent, name: string, tierIdx: number) => {
      setDraggedEntity({ name, sourceTierIdx: tierIdx });
      e.dataTransfer.effectAllowed = 'move';
  };

  const onDropEntityOnTier = (e: React.DragEvent, targetTierIdx: number) => {
      e.preventDefault();
      setDragOverTierIdx(null);
      if (draggedEntity) {
          handleMoveEntity(draggedEntity.name, targetTierIdx);
          setDraggedEntity(null);
      }
  };

  const onDragStartTimeline = (e: React.DragEvent, index: number) => {
      setDraggedTimelineIdx(index);
      e.dataTransfer.effectAllowed = 'move';
  };

  const onDropTimeline = (e: React.DragEvent, targetIndex: number) => {
      e.preventDefault();
      setDragOverTierIdx(null);
      if (draggedTimelineIdx === null) return;
      if (draggedTimelineIdx === targetIndex) {
          setDraggedTimelineIdx(null);
          return;
      }
      const current = getCurrentWorldMeta();
      if (!current) {
          setDraggedTimelineIdx(null);
          return;
      }
      const newTimeline = [...current.timeline];
      const [removed] = newTimeline.splice(draggedTimelineIdx, 1);
      newTimeline.splice(targetIndex, 0, removed);
      updateWorldMeta({ ...current, timeline: newTimeline });
      setDraggedTimelineIdx(null);
  };

  // ... (handlers like handleAddTimelineEvent, handleAiAssist, handleAutoEnhance, etc.) ...
  const handleAddTimelineEvent = () => {
      if (!newEventDesc.trim()) return;
      const current = getCurrentWorldMeta();
      if (!current) return;
      const newEvent = {
          era: parseInt(newEventYear) > 2000 ? 'Modern' : 'Historical',
          year: newEventYear,
          description: newEventDesc,
          sourceFandom: 'Manual'
      };
      const newTimeline = [...current.timeline, newEvent];
      updateWorldMeta({ ...current, timeline: newTimeline });
      setNewEventYear('');
      setNewEventDesc('');
      setIsAddingEvent(false);
  };
  
  const handleAiAssist = async () => {
      if (!aiAssistantPrompt.trim()) return;
      const current = getCurrentWorldMeta();
      if (!current) return;
      setIsAiAssistantThinking(true);
      const controller = new AbortController();
      try {
          let targetData: any = null;
          if (previewTab === 'timeline') targetData = current.timeline;
          else if (previewTab === 'hierarchy') targetData = current.hierarchy;
          else if (previewTab === 'integration') targetData = current.entityAdaptations;
          const result = await assistWorldLogic(
              previewTab,
              aiAssistantPrompt,
              targetData,
              state.draftConfig,
              state.draftWikiEntries,
              controller.signal
          );
          if (!result) {
              alert("AI operation returned no result.");
              return;
          }
          const newMeta = { ...current };
          if (previewTab === 'timeline') {
              newMeta.timeline = Array.isArray(result) ? result : current.timeline;
              newMeta.timeline.sort((a,b) => (parseInt(a.year)||0) - (parseInt(b.year)||0));
          } else if (previewTab === 'hierarchy') {
              newMeta.hierarchy = (result && typeof result === 'object') ? result : current.hierarchy;
          } else if (previewTab === 'integration') {
              newMeta.entityAdaptations = result;
          }
          updateWorldMeta(newMeta);
          setAiAssistantPrompt('');
      } catch (e: any) {
          console.error(e);
          if (e.message && (e.message.includes('429') || e.message.includes('Resource has been exhausted'))) {
               setShowQuotaModal(true);
          } else {
               alert("AI Assistant failed.");
          }
      } finally {
          setIsAiAssistantThinking(false);
      }
  };
  
  const handleAutoEnhance = async (section: 'timeline' | 'hierarchy' | 'integration') => {
      const current = getCurrentWorldMeta();
      if (!current) return;
      const prompt = `
        Review the current ${section} data.
        1. **FILL GAPS**: The input list may contain items marked "Pending". You MUST generate unique logic for these based on the Wiki Entries.
        2. **ENHANCE**: Improve descriptions to match the overall setting.
        3. **CONSISTENCY**: Ensure it aligns with World Rules: "${state.draftConfig.modifiers || 'None'}".
        4. ${section === 'timeline' ? "Ensure dates flow logically and cover key events." : ""}
        5. ${section === 'hierarchy' ? "Ensure power tiers are balanced logically." : ""}
        6. ${section === 'integration' ? "Ensure every entity has a defined Role, Status, and immersive Description." : ""}
      `;
      setIsAiAssistantThinking(true);
      const controller = new AbortController();
      previewAbortRef.current = controller;
      try {
           let targetData: any = null;
          if (section === 'timeline') targetData = current.timeline;
          else if (section === 'hierarchy') targetData = current.hierarchy;
          else if (section === 'integration') targetData = current.entityAdaptations;
          const result = await assistWorldLogic(
              section,
              prompt,
              targetData,
              state.draftConfig,
              state.draftWikiEntries,
              controller.signal
          );
          if (result) {
              const newMeta = { ...current };
               if (section === 'timeline') {
                  newMeta.timeline = Array.isArray(result) ? result : current.timeline;
                  newMeta.timeline.sort((a,b) => (parseInt(a.year)||0) - (parseInt(b.year)||0));
              } else if (section === 'hierarchy') {
                  newMeta.hierarchy = (result && typeof result === 'object') ? result : current.hierarchy;
              } else if (section === 'integration') {
                  newMeta.entityAdaptations = result;
              }
              updateWorldMeta(newMeta);
          }
      } catch (e) {
          console.error("Auto Enhance Failed", e);
          alert("Auto-Enhance failed.");
      } finally {
          setIsAiAssistantThinking(false);
          previewAbortRef.current = null;
      }
  };

  const handleEditTimelineEvent = () => {
      if (editingTimelineIdx === null || !editTimelineDesc.trim()) return;
      const current = getCurrentWorldMeta();
      if (!current) return;
      const newTimeline = [...current.timeline];
      newTimeline[editingTimelineIdx] = { ...newTimeline[editingTimelineIdx], description: editTimelineDesc };
      updateWorldMeta({ ...current, timeline: newTimeline });
      setEditingTimelineIdx(null);
  };
  
  const handleDeleteTimelineEvent = (idx: number) => {
       const current = getCurrentWorldMeta();
       if (!current) return;
       const newTimeline = current.timeline.filter((_, i) => i !== idx);
       updateWorldMeta({ ...current, timeline: newTimeline });
  };
  
  const handleAddRole = () => {
      if (!newRoleName.trim() || !newRoleCharId) return;
      const currentRoles = state.draftConfig.roleAssignments || [];
      const newRole: RoleAssignment = {
          roleName: newRoleName,
          role: newRoleName,
          characterId: newRoleCharId
      };
      updateDraftConfig('roleAssignments', [...currentRoles, newRole]);
      setNewRoleName('');
      setNewRoleCharId('');
  };

  const handleRemoveRole = (idx: number) => {
      const currentRoles = state.draftConfig.roleAssignments || [];
      updateDraftConfig('roleAssignments', currentRoles.filter((_, i) => i !== idx));
  };
  
  const resetDraft = () => {
      localStorage.removeItem(DRAFT_AUTOSAVE_KEY);
      cancelPreviewGeneration();
      return {
          draftConfig: { ...INITIAL_DRAFT_CONFIG, model: state.defaultModel },
          draftWikiEntries: [...DEFAULT_SYSTEM_ENTRIES],
          draftWorldMetaHistory: [],
          draftWorldMetaIndex: -1,
          draftSessionId: null
      };
  };

  const handleSaveDraft = () => {
      const currentMeta = getCurrentWorldMeta();
      const draftData = {
          config: state.draftConfig,
          wikiEntries: state.draftWikiEntries,
          worldMeta: currentMeta,
          lastModified: Date.now()
      };
      let newSimulations = [...state.simulations];
      if (state.draftSessionId) {
          newSimulations = newSimulations.map(sim => 
              sim.id === state.draftSessionId ? { ...sim, ...draftData } : sim
          );
      } else {
          const newDraft: SimulationSession = {
              id: crypto.randomUUID(),
              messageTree: {},
              currentLeafId: null,
              ...draftData,
              status: 'draft',
              characterStates: {},
              relationships: {},
              consequences: [],
              sceneState: { activeLocation: "Draft", activeCharacterIds: [], currentDirectorMode: DirectorMode.Balanced }
          };
          newSimulations = [newDraft, ...newSimulations];
      }
      setState(prev => ({ ...prev, simulations: newSimulations, view: 'save_files', ...resetDraft() }));
  };

  const handleCreateSimulation = async () => {
    if (!state.draftConfig.title) { alert("Please define a Title."); return; }
    
    // Switch to building world state for visual feedback
    setState(prev => ({ ...prev, view: 'building_world', isGenerating: true }));
    setLoadingProgress(10);
    const controller = new AbortController();
    previewAbortRef.current = controller;
    
    try {
        let worldMeta = getCurrentWorldMeta();
        if (!worldMeta) {
             worldMeta = extractDeterministicMeta(state.draftWikiEntries);
        }

        // Procedural Map Generation
        let mapState: MapState = {
            locations: [],
            grid: [],
            timeOfDay: 480,
            day: 1,
            speedMultiplier: 1,
            isPaused: true,
            theme: state.draftConfig.mapPrompt
        };

        try {
            const mapResult = await generateMapLayout({
                title: state.draftConfig.title,
                setting: state.draftConfig.setting,
                mapPrompt: state.draftConfig.mapPrompt
            }, controller.signal);
            mapState.grid = mapResult.grid;
            mapState.locations = mapResult.locations;
            mapState.theme = mapResult.theme;
        } catch (mapErr: any) {
            if (mapErr.name === 'AbortError') throw mapErr;
            console.error("Map Generation failed, using fallback grid:", mapErr);
            // Fallback grid if AI fails
            mapState.grid = Array.from({ length: 10 }, (_, y) => 
                Array.from({ length: 10 }, (_, x) => ({
                    id: `tile-${x}-${y}`,
                    name: `Plot ${x}-${y}`,
                    type: 'Grass',
                    x, y
                }))
            );
        }

        const sessionData = {
            config: state.draftConfig,
            wikiEntries: state.draftWikiEntries,
            worldMeta,
            mapState,
            lastModified: Date.now(),
            status: 'active' as const,
            messageTree: {},
            currentLeafId: null,
            narrativeEvents: [],
            characterStates: {},
            relationships: {},
            consequences: [],
            sceneState: { activeLocation: "Start", activeCharacterIds: [], currentDirectorMode: DirectorMode.Balanced }
        };
        
        let sessionId = state.draftSessionId;
        let newSimulations = [...state.simulations];
        if (sessionId) {
            newSimulations = newSimulations.map(sim => sim.id === sessionId ? { ...sim, ...sessionData } : sim);
        } else {
            sessionId = crypto.randomUUID();
            newSimulations = [{ id: sessionId, relationships: {}, ...sessionData }, ...newSimulations];
        }

        if (!worldMeta) await new Promise(r => setTimeout(r, 500));
        
        setState(prev => ({
          ...prev,
          simulations: newSimulations,
          currentSessionId: sessionId,
          view: 'simulation',
          isGenerating: false,
          ...resetDraft()
        }));
    } catch (err: any) {
        if (err.name === 'AbortError') return;
        console.error("Simulation initialization failed:", err);
        alert("Failed to create simulation. Check console for details.");
        setState(prev => ({ ...prev, view: 'setup', isGenerating: false }));
    }
  };

  const handleOpenSimulation = (id: string) => {
    setState(prev => ({ ...prev, currentSessionId: id, view: 'simulation' }));
  };

  const handleEditDraft = (session: SimulationSession) => {
      const history = session.worldMeta ? [session.worldMeta] : [];
      setState(prev => ({
          ...prev,
          view: 'setup',
          draftConfig: session.config,
          draftWikiEntries: session.wikiEntries,
          draftSessionId: session.id,
          draftWorldMetaHistory: history,
          draftWorldMetaIndex: history.length > 0 ? 0 : -1,
      }));
  };

  const handleUpdateCurrentSession = (updates: Partial<SimulationSession>) => {
    setState(prev => ({
      ...prev,
      simulations: prev.simulations.map(sim => sim.id === prev.currentSessionId ? { ...sim, ...updates, lastModified: Date.now() } : sim)
    }));
  };

  const handleForkSession = (messageIndex: number) => {
    const currentSession = state.simulations.find(s => s.id === state.currentSessionId);
    if (!currentSession) return;
    const history: StoryNode[] = [];
    if (currentSession.messageTree && currentSession.currentLeafId) {
        let currId: string | null = currentSession.currentLeafId;
        while (currId && currentSession.messageTree[currId]) {
            history.unshift(currentSession.messageTree[currId]);
            currId = currentSession.messageTree[currId].parentId;
        }
    }
    const slicedHistory = history.slice(0, messageIndex + 1);
    const newTree: Record<string, StoryNode> = {};
    let lastId: string | null = null;
    slicedHistory.forEach(node => {
        const newNodeId = crypto.randomUUID();
        newTree[newNodeId] = { ...node, id: newNodeId, parentId: lastId, childrenIds: [] };
        if (lastId) newTree[lastId].childrenIds.push(newNodeId);
        lastId = newNodeId;
    });
    const newSession: SimulationSession = {
        ...currentSession,
        id: crypto.randomUUID(),
        lastModified: Date.now(),
        messageTree: newTree,
        currentLeafId: lastId,
        config: { ...currentSession.config, title: `${currentSession.config.title} (Fork)` },
        status: 'active'
    };
    setState(prev => ({ ...prev, simulations: [newSession, ...prev.simulations], currentSessionId: newSession.id, view: 'simulation' }));
  };

  const handleImportFandomDetected = (fandom: string) => {
    // No-op. Fandoms are not explicitly tracked in setup anymore.
  };

  // ... (keep cleaning/import/export utilities) ...
  const cleanFileContent = (content: string) => {
    let cleaned = content.replace(/^--- START OF FILE .* ---\s*/gm, '');
    cleaned = cleaned.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '');
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
    return cleaned.trim();
  };

  const handleImportSettingsFromFile = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
          try {
              const rawText = evt.target?.result as string;
              const cleanedText = cleanFileContent(rawText);
              const session = JSON.parse(cleanedText) as SimulationSession;
              if (!session.config || !session.wikiEntries) {
                  throw new Error("Invalid simulation file. Missing 'config' or 'wikiEntries'.");
              }
              const newConfig = { ...INITIAL_DRAFT_CONFIG, ...session.config, model: state.defaultModel };
              let newHistory = state.draftWorldMetaHistory;
              let newIndex = state.draftWorldMetaIndex;
              if (session.worldMeta) {
                  let importedMeta = session.worldMeta;
                  if (Array.isArray(importedMeta.hierarchy)) {
                      importedMeta.hierarchy = { 'Power': importedMeta.hierarchy };
                  }
                  newHistory = [...newHistory, importedMeta];
                  newIndex = newHistory.length - 1;
              }
              setState(prev => ({
                  ...prev,
                  draftConfig: newConfig,
                  draftWikiEntries: session.wikiEntries,
                  draftWorldMetaHistory: newHistory,
                  draftWorldMetaIndex: newIndex
              }));
              setShowImportModal(false);
              alert("Settings and World Logic imported successfully.");
          } catch (err) {
              alert(`Failed to import settings. ${err instanceof Error ? err.message : "Invalid format"}. Make sure the file is a valid JSON simulation export.`);
          }
      };
      reader.readAsText(file);
      e.target.value = '';
  };
  
  const handleApplySelectedImport = () => {
      if (!selectedImportSimId) return;
      const session = state.simulations.find(s => s.id === selectedImportSimId);
      if (!session) return;
      const newConfig = { ...INITIAL_DRAFT_CONFIG, ...session.config, model: state.defaultModel };
      let newHistory = state.draftWorldMetaHistory;
      let newIndex = state.draftWorldMetaIndex;
      if (session.worldMeta) {
          let importedMeta = session.worldMeta;
          if (Array.isArray(importedMeta.hierarchy)) {
              importedMeta.hierarchy = { 'Power': importedMeta.hierarchy };
          }
          newHistory = [...newHistory, importedMeta];
          newIndex = newHistory.length - 1;
      }
      setState(prev => ({
          ...prev,
          draftConfig: newConfig,
          draftWikiEntries: session.wikiEntries,
          draftWorldMetaHistory: newHistory,
          draftWorldMetaIndex: newIndex
      }));
      setShowImportModal(false);
      setSelectedImportSimId(null);
  };

  const handleExportSession = (session: SimulationSession) => {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(session, null, 2));
      const downloadAnchorNode = document.createElement('a');
      downloadAnchorNode.setAttribute("href", dataStr);
      downloadAnchorNode.setAttribute("download", `${session.config.title || "simulation"}_export.json`);
      document.body.appendChild(downloadAnchorNode);
      downloadAnchorNode.click();
      downloadAnchorNode.remove();
  };

  const handleDashboardImportClick = () => { dashboardImportRef.current?.click(); };

  const handleDashboardImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
          try {
              const rawText = evt.target?.result as string;
              const cleanedText = cleanFileContent(rawText);
              const session = JSON.parse(cleanedText);
              if (!session.config || !session.id) throw new Error("Invalid simulation file");
              const migratedConfig = { ...INITIAL_DRAFT_CONFIG, ...session.config };
              const newSession = { 
                  ...session, 
                  id: crypto.randomUUID(), 
                  lastModified: Date.now(), 
                  status: session.status || 'active', 
                  config: migratedConfig,
                  characterStates: session.characterStates || {},
                  consequences: session.consequences || [],
                  sceneState: session.sceneState || { activeLocation: "Imported", activeCharacterIds: [], currentDirectorMode: DirectorMode.Balanced }
              };
              if (newSession.messages && !newSession.messageTree) {
                   const tree: Record<string, StoryNode> = {};
                    let lastId: string | null = null;
                    newSession.messages.forEach((msg: any) => {
                        const nodeId = msg.id || crypto.randomUUID();
                        tree[nodeId] = { ...msg, id: nodeId, parentId: lastId, childrenIds: [] };
                        if (lastId && tree[lastId]) tree[lastId].childrenIds.push(nodeId);
                        lastId = nodeId;
                    });
                    newSession.messageTree = tree; newSession.currentLeafId = lastId; delete newSession.messages;
              }
              setState(prev => ({ ...prev, simulations: [newSession, ...prev.simulations] }));
              alert("Simulation imported successfully!");
          } catch (err) { alert("Failed to import simulation. Invalid file format."); }
      };
      reader.readAsText(file); 
      e.target.value = '';
  };
  
  const handleSetupImportClick = () => { setupImportRef.current?.click(); };

  const handleDeleteSimulation = (id: string) => {
    setState(prev => ({
        ...prev,
        simulations: prev.simulations.filter(s => s.id !== id),
        currentSessionId: prev.currentSessionId === id ? null : prev.currentSessionId
    }));
  };
  
  const handleQuotaExhausted = () => {
      setShowQuotaModal(true);
  };

  const currentSession = state.simulations.find(s => s.id === state.currentSessionId);
  const activeWorldMeta = getCurrentWorldMeta();

  if (state.view === 'building_world') {
     return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-white font-ao3-sans">
            <Loader2 className="animate-spin text-[#990000] mb-4" size={48} />
            <h2 className="font-ao3-serif text-2xl font-bold text-gray-800">Constructing World Logic...</h2>
            <p className="text-gray-500 mt-2">Integrating logic and generating history.</p>
            {loadingProgress > 0 && (
                <div className="w-64 h-2 bg-gray-200 mt-4 overflow-hidden rounded-none">
                    <div className="h-full bg-[#990000] transition-all duration-300" style={{ width: `${loadingProgress}%` }}></div>
                </div>
            )}
            <button onClick={cancelPreviewGeneration} className="mt-8 text-sm font-bold text-gray-400 hover:text-gray-600 rounded-none border border-gray-300 px-4 py-2 hover:bg-gray-100">Cancel</button>
        </div>
     );
  }

  // ... (Keep render logic, modify Original Universe block) ...
  return (
      <div className="min-h-screen bg-gray-100 text-gray-900 font-ao3-sans">
        <QuotaExhaustedModal 
            isOpen={showQuotaModal} 
            onClose={() => setShowQuotaModal(false)}
            onExport={() => state.currentSessionId && handleExportSession(state.simulations.find(s => s.id === state.currentSessionId)!)}
            onReturnToDashboard={() => setState(prev => ({ ...prev, view: 'title' }))}
        />
        {showDisclaimer && (
            <DisclaimerModal onClose={handleAcceptDisclaimer} />
        )}
        
        {showImportModal && (
            <div ref={importModalRef} className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                <div className="bg-white p-6 shadow-xl max-w-md w-full rounded-none border border-gray-300">
                    <h3 className="font-ao3-serif font-bold text-lg mb-4 text-[#990000] border-b border-gray-200 pb-2">Import Simulation</h3>
                    <div className="space-y-4">
                        <button onClick={handleDashboardImportClick} className="w-full p-4 border-2 border-dashed border-gray-300 hover:border-[#990000] hover:bg-red-50 flex flex-col items-center rounded-none transition-colors">
                            <Upload className="mb-2 text-gray-500"/>
                            <span className="font-bold text-gray-700">Upload JSON File</span>
                            <input type="file" ref={dashboardImportRef} onChange={handleDashboardImportFile} className="hidden" accept=".json" />
                        </button>
                        
                        {state.simulations.length > 0 && (
                            <div>
                                <div className="text-sm font-bold text-gray-500 mb-2 uppercase">Or Clone Existing</div>
                                <select 
                                    className="w-full p-2 border border-gray-300 bg-white rounded-none focus:border-[#990000] outline-none"
                                    onChange={(e) => setSelectedImportSimId(e.target.value)}
                                    value={selectedImportSimId || ''}
                                >
                                    <option value="">Select a simulation...</option>
                                    {state.simulations.map(s => (
                                        <option key={s.id} value={s.id}>{s.config.title}</option>
                                    ))}
                                </select>
                                <button 
                                    onClick={handleApplySelectedImport}
                                    disabled={!selectedImportSimId}
                                    className="w-full mt-2 bg-gray-800 text-white font-bold py-2 hover:bg-gray-700 disabled:opacity-50 rounded-none"
                                >
                                    Clone Settings
                                </button>
                            </div>
                        )}
                        <button onClick={() => setShowImportModal(false)} className="w-full text-gray-500 hover:text-gray-800 text-sm font-bold mt-2 rounded-none">Cancel</button>
                    </div>
                </div>
            </div>
        )}

        {state.view === 'title' && (
            <div className="fixed inset-0 bg-[#f5f5f5] flex flex-col items-center justify-center z-40 overflow-hidden">
                {/* Animated Background Placeholder */}
                <div className="absolute inset-0 opacity-20 pointer-events-none overflow-hidden">
                    <div className="absolute top-[10%] left-[20%] animate-bounce duration-[3000ms]"><Users size={120} className="text-[#990000]" /></div>
                    <div className="absolute bottom-[20%] right-[15%] animate-pulse"><Globe size={180} className="text-[#990000]" /></div>
                    <div className="absolute top-[40%] right-[30%] animate-bounce duration-[4500ms]"><HeartPulse size={80} className="text-[#990000]" /></div>
                </div>

                <div className="relative z-10 flex flex-col items-center max-w-lg w-full px-6 text-center">
                    <motion.div 
                        initial={{ opacity: 0, y: -20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.8 }}
                    >
                        <h1 className="font-ao3-serif text-5xl md:text-6xl font-bold text-[#990000] mb-2 tracking-tight">Tomodachi Life</h1>
                        <p className="font-ao3-sans italic text-gray-600 mb-12 text-sm tracking-widest uppercase">Living the Dream – AI Edition</p>
                    </motion.div>

                    <div className="flex flex-col gap-4 w-64">
                        <button 
                            onClick={() => {
                                const lastSim = state.simulations[0];
                                if (lastSim) handleOpenSimulation(lastSim.id);
                                else setState(prev => ({ ...prev, view: 'setup', ...resetDraft() }));
                            }}
                            className="bg-[#990000] text-white py-3 px-8 font-bold text-lg hover:bg-[#770000] transition-colors shadow-lg hover:shadow-xl rounded-none flex items-center justify-center gap-2"
                        >
                            <Play size={20} fill="currentColor" /> Continue
                        </button>
                        <button 
                            onClick={() => setState(prev => ({ ...prev, view: 'setup', ...resetDraft() }))}
                            className="bg-white text-gray-800 py-3 px-8 font-bold border-2 border-gray-200 hover:border-[#990000] hover:text-[#990000] transition-all shadow-md rounded-none"
                        >
                            New World
                        </button>
                        <button 
                            onClick={() => setState(prev => ({ ...prev, view: 'save_files' }))}
                            className="bg-white text-gray-800 py-3 px-8 font-bold border-2 border-gray-200 hover:border-[#990000] hover:text-[#990000] transition-all shadow-md rounded-none"
                        >
                            Load World
                        </button>
                        <button 
                            onClick={() => {/* Open Settings Dialog */}}
                            className="text-gray-400 hover:text-gray-600 font-bold text-sm mt-4 uppercase tracking-widest"
                        >
                            Settings
                        </button>
                    </div>
                </div>

                <div className="absolute bottom-8 text-[10px] text-gray-400 font-bold uppercase tracking-[0.2em]">
                    Developed by the Community & Archive of Our Sims
                </div>
            </div>
        )}

        {state.view === 'save_files' && (
            <div className="min-h-screen bg-gray-50 p-4 md:p-12 font-ao3-sans">
                <div className="max-w-6xl mx-auto">
                    <header className="flex items-center justify-between mb-12 border-b border-gray-200 pb-8">
                        <div>
                            <h2 className="font-ao3-serif text-4xl font-bold text-gray-900 mb-2">Save Files</h2>
                            <p className="text-gray-500 text-sm uppercase tracking-widest font-bold">Manage your parallel universes</p>
                        </div>
                        <div className="flex items-center gap-4">
                            <button 
                                onClick={() => setState(prev => ({ ...prev, view: 'setup', ...resetDraft() }))}
                                className="bg-white text-gray-800 py-2 px-6 font-bold border-2 border-gray-200 hover:border-[#990000] hover:text-[#990000] transition-all shadow-md rounded-none uppercase tracking-widest text-sm"
                            >
                                New Save
                            </button>
                            <button 
                                onClick={() => setState(prev => ({ ...prev, view: 'title' }))}
                                className="flex items-center gap-2 text-gray-400 hover:text-[#990000] font-bold uppercase tracking-widest transition-colors"
                            >
                                <ArrowLeft size={18} /> Back to Menu
                            </button>
                        </div>
                    </header>

                    {state.simulations.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-24 bg-white border-2 border-dashed border-gray-200 text-gray-400">
                            <Box size={48} className="mb-4 opacity-50" />
                            <p className="font-bold uppercase tracking-widest text-sm text-center">No universes found.<br/>Start a new world to begin.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                            {state.simulations.map(sim => (
                                <motion.div 
                                    key={sim.id}
                                    whileHover={{ y: -4 }}
                                    className="bg-white border-2 border-gray-100 hover:border-[#990000] transition-all p-6 group cursor-pointer shadow-sm relative"
                                    onClick={() => handleOpenSimulation(sim.id)}
                                >
                                    <div className="absolute top-4 right-4 text-[10px] font-bold text-gray-300 uppercase tracking-widest group-hover:text-[#990000]">
                                        {new Date(sim.lastModified).toLocaleDateString()}
                                    </div>
                                    <div className="w-12 h-1 bg-[#990000] mb-6" />
                                    <h3 className="font-ao3-serif text-2xl font-bold text-gray-900 mb-4 truncate pr-12">{sim.config.title || "Untitled Universe"}</h3>
                                    <div className="space-y-2 mb-8 text-xs text-gray-500 font-medium">
                                        <div className="flex items-center gap-2">
                                            <MapPin size={12} className="text-[#990000]/60" /> {sim.config.setting}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Users size={12} className="text-[#990000]/60" /> {sim.wikiEntries.filter(e => e.category === 'Character').length} Residents
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between border-t border-gray-100 pt-6">
                                        <div className="flex items-center gap-2">
                                            <button 
                                                onClick={(e) => { e.stopPropagation(); handleEditDraft(sim); }}
                                                className="p-2 text-gray-400 hover:text-blue-600 transition-colors"
                                                title="Edit Setup"
                                            >
                                                <Settings size={16} />
                                            </button>
                                            <button 
                                                onClick={(e) => { e.stopPropagation(); handleExportSession(sim); }}
                                                className="p-2 text-gray-400 hover:text-green-600 transition-colors"
                                                title="Export"
                                            >
                                                <Download size={16} />
                                            </button>
                                        </div>
                                        <HoldToDeleteButton 
                                            onDelete={() => handleDeleteSimulation(sim.id)}
                                            className="p-2 text-gray-300 hover:text-red-600 transition-colors"
                                        />
                                    </div>
                                </motion.div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        )}



        {state.view === 'setup' && (
            <div className="flex flex-col h-screen font-ao3-sans">
                <header className="bg-[#990000] border-b border-[#770000] p-4 flex items-center justify-between shadow-md z-10 text-white">
                    <div className="flex items-center gap-4">
                        <button onClick={() => setState(prev => ({ ...prev, view: 'title' }))} className="text-white/80 hover:text-white transition-colors cursor-pointer"><ArrowLeft size={24}/></button>
                        <h1 className="font-ao3-serif text-xl font-bold">
                            {state.draftSessionId ? "Edit Simulation" : "New Simulation"}
                        </h1>
                    </div>
                    <div className="flex items-center gap-3">
                         <button onClick={handleSetupImportClick} className="hidden md:flex items-center gap-2 text-white/90 font-bold text-sm px-4 py-2 hover:bg-[#770000] border border-white/20 hover:border-white/50 rounded-none transition-colors" title="Import Settings from JSON">
                            <Upload size={16}/> Import
                            <input type="file" ref={setupImportRef} onChange={handleImportSettingsFromFile} className="hidden" accept=".json" />
                        </button>
                         <button onClick={handleSaveDraft} className="hidden md:flex items-center gap-2 text-white/90 font-bold text-sm px-4 py-2 hover:bg-[#770000] border border-white/20 hover:border-white/50 rounded-none transition-colors">
                            <Save size={16}/> Draft
                        </button>
                        <button 
                            onClick={handleCreateSimulation} 
                            disabled={!state.draftConfig.title}
                            className="bg-white text-[#990000] px-6 py-2 font-bold hover:bg-gray-100 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed rounded-none shadow-sm transition-colors"
                        >
                            <Sparkles size={18} /> {state.draftSessionId ? "Update" : "Start"}
                        </button>
                    </div>
                </header>

                <div className="flex-1 overflow-hidden flex flex-col md:flex-row bg-gray-100 relative">
                    {/* Mobile Navigation Bar */}
                    <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-300 flex justify-around items-center h-[60px] z-50 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
                        <button 
                            onClick={() => setMobileSetupTab('config')}
                            className={`flex flex-col items-center justify-center w-full h-full ${mobileSetupTab === 'config' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
                        >
                            <Settings2 size={20} />
                            <span className="text-[10px] font-bold uppercase mt-1">Config</span>
                        </button>
                        <button 
                            onClick={() => setMobileSetupTab('wiki')}
                            className={`flex flex-col items-center justify-center w-full h-full ${mobileSetupTab === 'wiki' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
                        >
                            <BookOpen size={20} />
                            <span className="text-[10px] font-bold uppercase mt-1">Wiki / Lore</span>
                        </button>
                        <button 
                            onClick={() => setMobileSetupTab('preview')}
                            className={`flex flex-col items-center justify-center w-full h-full ${mobileSetupTab === 'preview' ? 'text-[#990000] bg-red-50' : 'text-gray-500'}`}
                        >
                            <Eye size={20} />
                            <span className="text-[10px] font-bold uppercase mt-1">Preview</span>
                        </button>
                    </div>

                    <div className={`w-full md:w-1/2 lg:w-5/12 overflow-y-auto p-6 border-r border-gray-300 bg-white ${mobileSetupTab !== 'config' ? 'hidden md:block' : 'block pb-24 md:pb-6'}`}>
                        <div className="space-y-6 max-w-2xl mx-auto">
                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1">Title</label>
                                <input 
                                    type="text" 
                                    value={state.draftConfig.title} 
                                    onChange={(e) => updateDraftConfig('title', e.target.value)}
                                    placeholder="Enter Universe Title..."
                                    className="w-full p-2 border border-gray-300 font-ao3-serif text-lg bg-white focus:border-[#990000] outline-none rounded-none shadow-inner"
                                />
                            </div>

                            <div className="p-4 bg-gray-50 border border-gray-300 rounded-none">
                                <h3 className="font-bold text-[#990000] mb-3 flex items-center gap-2 border-b border-gray-300 pb-2"> <Settings2 size={16} /> Advanced Logic </h3>
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Setting Template (Scale/Rules)</label>
                                        <div className="flex flex-wrap gap-2">
                                            {Object.values(SettingTemplate).map(st => (
                                                <button 
                                                    key={st}
                                                    onClick={() => updateDraftConfig('setting', st)}
                                                    className={`px-3 py-1 text-[10px] font-bold uppercase transition-all border ${state.draftConfig.setting === st ? 'bg-[#990000] text-white border-[#990000]' : 'bg-white text-gray-500 border-gray-300 hover:border-[#990000] hover:text-[#990000]'}`}
                                                >
                                                    {st.replace(/_/g, ' ')}
                                                </button>
                                            ))}
                                        </div>
                                        <p className="text-[10px] text-gray-500 mt-1 uppercase font-bold tracking-tighter">
                                            {state.draftConfig.setting === SettingTemplate.Island ? "SOCIAL EXPERIMENT: High focus on relationships, happiness, and daily needs." : "Standard simulation rules apply."}
                                        </p>
                                    </div>
                                    {state.draftConfig.simulationMode === SimulationMode.Actor && (
                                        <div className="bg-red-50 border border-red-200 p-3 mb-2 rounded-none">
                                            <label className="block text-xs font-bold text-red-800 uppercase mb-1 flex items-center gap-1">
                                                <User size={12}/> Playing As (Main Character)
                                            </label>
                                            <select 
                                                value={state.draftConfig.activeCharacterId || ''}
                                                onChange={(e) => updateDraftConfig('activeCharacterId', e.target.value)}
                                                className="w-full p-2 border border-red-200 text-sm bg-white rounded-none focus:border-[#990000] outline-none shadow-inner text-gray-900"
                                            >
                                                <option value="">None / Observer</option>
                                                {state.draftWikiEntries.filter(e => e.category === 'Character').map(c => (
                                                    <option key={c.id} value={c.id}>{c.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Grid System / World Generation Prompt</label>
                                        <textarea 
                                            value={state.draftConfig.mapPrompt || ''}
                                            onChange={(e) => updateDraftConfig('mapPrompt', e.target.value)}
                                            placeholder="e.g. A sprawling cyberpunk city-sector with rainy alleys and neon signs. Or a small fantasy village on a cliffside."
                                            className="w-full p-2 border border-gray-300 h-20 bg-white text-gray-900 focus:border-[#990000] outline-none text-[10px] rounded-none shadow-sm"
                                        />
                                        <p className="text-[10px] text-gray-400 mt-1 italic italic">
                                            This prompt will be used to procedurally generate the visual grid and points of interest.
                                        </p>
                                    </div>
                                    <div className="flex items-center justify-between border-t border-gray-200 pt-3 mt-3">
                                        <span className="text-xs font-bold text-gray-600 uppercase">Input Mode</span>
                                        <div className="flex items-center bg-gray-200 rounded-none overflow-hidden">
                                            <button 
                                                onClick={() => updateDraftConfig('simulationMode', SimulationMode.Director)}
                                                className={`px-3 py-1 text-xs font-bold ${state.draftConfig.simulationMode === SimulationMode.Director ? 'bg-[#990000] text-white' : 'text-gray-600'}`}
                                            >
                                                Director
                                            </button>
                                            <button 
                                                onClick={() => updateDraftConfig('simulationMode', SimulationMode.Actor)}
                                                className={`px-3 py-1 text-xs font-bold ${state.draftConfig.simulationMode === SimulationMode.Actor ? 'bg-[#990000] text-white' : 'text-gray-600'}`}
                                            >
                                                Actor
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1">World Rules / Modifiers</label>
                                <textarea 
                                    value={state.draftConfig.modifiers}
                                    onChange={(e) => updateDraftConfig('modifiers', e.target.value)}
                                    placeholder="e.g. There is no magic here. Everyone is a teenager. It is always raining."
                                    className="w-full p-2 border border-gray-300 h-24 bg-white text-gray-900 focus:border-[#990000] outline-none text-sm rounded-none shadow-inner"
                                />
                            </div>
                        </div>
                    </div>

                    <div className={`w-full md:w-1/2 lg:w-7/12 flex flex-col bg-gray-50 ${mobileSetupTab === 'config' ? 'hidden md:flex' : 'flex h-[calc(100vh-60px)]'}`}>
                        {/* ... (rest of render logic for WikiImporter and Preview) ... */}
                        <div className={`flex-1 overflow-y-auto p-6 pb-24 md:pb-6 ${mobileSetupTab === 'preview' ? 'hidden md:block' : 'block'}`}>
                           <WikiImporter 
                                model={state.draftConfig.model}
                                onImport={(entry) => pushWikiEntriesHistory([...state.draftWikiEntries, entry])}
                                onUpdateEntry={handleUpdateEntry}
                                onRemoveEntry={handleRemoveEntry}
                                onClearAll={handleClearAllEntries}
                                onReorder={handleReorderEntry}
                                onRestoreDefaults={handleRestoreDefaults}
                                onFandomDetected={handleImportFandomDetected}
                                onUndo={() => handleWikiHistoryNav('prev')}
                                onRedo={() => handleWikiHistoryNav('next')}
                                canUndo={state.draftWikiEntriesIndex > 0}
                                canRedo={state.draftWikiEntriesIndex < state.draftWikiEntriesHistory.length - 1}
                                existingEntries={state.draftWikiEntries}
                                library={state.library}
                                onAddToLibrary={handleAddToLibrary}
                                onRemoveFromLibrary={handleRemoveFromLibrary}
                           />
                           <div className={`mt-8 border-t border-gray-300 pt-6 ${mobileSetupTab === 'wiki' ? 'hidden md:block' : 'block'}`}>
                                <div className="p-12 border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-center bg-white/50">
                                    <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4 text-[#990000]/30">
                                        <MapPin size={32} />
                                    </div>
                                    <h3 className="font-ao3-serif text-2xl font-bold text-gray-800 mb-2">Simulation Map Preview</h3>
                                    <p className="text-sm text-gray-500 max-w-sm">
                                        The visual simulation map will be procedurally generated when you launch the world. 
                                        Characters will roam the grid points and visit the points of interest.
                                    </p>
                                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                                        <span className="px-3 py-1 bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-100 uppercase">10x10 Grid</span>
                                        <span className="px-3 py-1 bg-blue-50 text-blue-700 text-[10px] font-bold border border-blue-100 uppercase">Tiled Physics</span>
                                        <span className="px-3 py-1 bg-[#990000]/5 text-[#990000] text-[10px] font-bold border border-[#990000]/10 uppercase">AI Generated Layouts</span>
                                    </div>
                                </div>
                           </div>
                        </div>
                    </div>
                </div>
            </div>
        )}

        {state.view === 'simulation' && currentSession && (
            <SimulationReader 
                session={currentSession}
                onUpdateSession={handleUpdateCurrentSession}
                onExit={() => setState(prev => ({ ...prev, view: 'save_files' }))}
                isGenerating={state.isGenerating}
                setIsGenerating={(val) => setState(prev => ({ ...prev, isGenerating: val }))}
                onForkSession={handleForkSession}
                library={state.library}
                onAddToLibrary={handleAddToLibrary}
                onRemoveFromLibrary={handleRemoveFromLibrary}
                onQuotaExhausted={handleQuotaExhausted}
                onAddToGenerationQueue={handleHandleAddToGenerationQueue}
                isQueueProcessing={state.generationQueue.some(t => t.sessionId === state.currentSessionId && t.status === 'processing')}
            />
        )}
        
        {viewingAdaptationId && (
            <div ref={integrationDetailRef} className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                <div className="bg-white max-w-lg w-full rounded-none shadow-2xl border border-gray-400">
                    <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50">
                        <h3 className="font-bold text-[#990000] font-ao3-serif text-lg">
                            Adaptation: {state.draftWikiEntries.find(e => e.id === viewingAdaptationId)?.name}
                        </h3>
                        <button onClick={() => setViewingAdaptationId(null)}><X size={20} className="text-gray-500 hover:text-[#990000]"/></button>
                    </div>
                    <div className="p-6 space-y-4">
                        <div className="bg-blue-50 p-3 border border-blue-100 flex gap-2 rounded-none mb-4 items-start">
                             <textarea 
                                value={aiAdaptPrompt}
                                onChange={e => setAiAdaptPrompt(e.target.value)}
                                placeholder="Instructions (e.g. 'Make them a villain')"
                                className="flex-1 text-sm p-2 border border-blue-200 bg-white text-gray-900 outline-none rounded-none resize-none"
                                rows={2}
                                onKeyDown={e => { if(e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAiAdapt(); } }}
                             />
                             <button 
                                onClick={handleAiAdapt}
                                disabled={isAiAdapting}
                                className="bg-blue-700 text-white px-3 font-bold text-xs hover:bg-blue-800 disabled:opacity-50 rounded-none flex items-center gap-1 h-full py-2"
                             >
                                 {isAiAdapting ? <Loader2 size={12} className="animate-spin"/> : <Sparkles size={12}/>} Auto
                             </button>
                        </div>
                        {(() => {
                            const entry = state.draftWikiEntries.find(e => e.id === viewingAdaptationId);
                            const existing = activeWorldMeta?.entityAdaptations?.[viewingAdaptationId!] || {
                                id: viewingAdaptationId!,
                                name: entry?.name || 'Unknown',
                                entryId: viewingAdaptationId!,
                                adaptedName: entry?.name || '',
                                role: '',
                                status: '',
                                whereabouts: '',
                                description: ''
                            };
                            if (!editAdaptationValues || editAdaptationValues.entryId !== viewingAdaptationId) {
                                setEditAdaptationValues(existing);
                                return null;
                            }
                            return (
                                <div className="space-y-3">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Adapted Name</label>
                                        <textarea 
                                            value={editAdaptationValues.adaptedName}
                                            onChange={e => setEditAdaptationValues({...editAdaptationValues!, adaptedName: e.target.value})}
                                            className="w-full p-2 border border-gray-300 bg-white text-gray-900 rounded-none focus:border-[#990000] outline-none text-sm font-bold resize-y"
                                            rows={1}
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Role / Job</label>
                                            <textarea 
                                                value={editAdaptationValues.role}
                                                onChange={e => setEditAdaptationValues({...editAdaptationValues!, role: e.target.value})}
                                                className="w-full p-2 border border-gray-300 bg-white text-gray-900 rounded-none focus:border-[#990000] outline-none text-sm resize-y"
                                                rows={1}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Status</label>
                                            <textarea 
                                                value={editAdaptationValues.status}
                                                onChange={e => setEditAdaptationValues({...editAdaptationValues!, status: e.target.value})}
                                                className="w-full p-2 border border-gray-300 bg-white text-gray-900 rounded-none focus:border-[#990000] outline-none text-sm resize-y"
                                                rows={1}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Whereabouts</label>
                                        <textarea 
                                            value={editAdaptationValues.whereabouts}
                                            onChange={e => setEditAdaptationValues({...editAdaptationValues!, whereabouts: e.target.value})}
                                            className="w-full p-2 border border-gray-300 bg-white text-gray-900 rounded-none focus:border-[#990000] outline-none text-sm resize-y"
                                            rows={1}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Integration Description</label>
                                        <textarea 
                                            value={editAdaptationValues.description}
                                            onChange={e => setEditAdaptationValues({...editAdaptationValues!, description: e.target.value})}
                                            className="w-full p-2 border border-gray-300 bg-white text-gray-900 rounded-none focus:border-[#990000] outline-none text-sm h-32 resize-y"
                                            placeholder="How do they fit into this world?"
                                        />
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                    <div className="p-4 bg-gray-50 border-t border-gray-300 flex justify-end gap-2">
                        <button onClick={() => setViewingAdaptationId(null)} className="px-4 py-2 text-sm font-bold text-gray-600 hover:bg-gray-200 rounded-none">Cancel</button>
                        <button onClick={() => { handleSaveAdaptation(); setViewingAdaptationId(null); }} className="px-4 py-2 text-sm font-bold bg-[#990000] text-white hover:bg-[#770000] rounded-none shadow-sm">Save Changes</button>
                    </div>
                </div>
            </div>
        )}

        {showQueueModal && (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
                <div className="bg-white max-w-2xl w-full rounded-none shadow-2xl border border-gray-400 overflow-hidden flex flex-col max-h-[80vh]">
                    <div className="p-4 border-b border-[#990000] flex justify-between items-center bg-gray-50">
                        <div className="flex items-center gap-2">
                            <Activity size={20} className="text-[#990000]" />
                            <h3 className="font-bold text-[#990000] font-ao3-serif text-lg">Generation Queue Manager</h3>
                        </div>
                        <button onClick={() => setShowQueueModal(false)}><X size={20} className="text-gray-500 hover:text-[#990000]"/></button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
                        {state.generationQueue.length === 0 ? (
                            <div className="text-center py-10 text-gray-400 italic">No tasks in queue</div>
                        ) : (
                            state.generationQueue.slice().reverse().map(task => (
                                <div key={task.id} className="bg-white border border-gray-200 p-4 shadow-sm flex items-center justify-between transition-all">
                                    <div className="flex items-center gap-4 flex-1 min-w-0">
                                        <div className={`p-2 rounded-full flex-shrink-0 ${
                                            task.status === 'processing' ? 'bg-blue-50 text-blue-600' :
                                            task.status === 'completed' ? 'bg-green-50 text-green-600' :
                                            task.status === 'failed' ? 'bg-red-50 text-red-600' :
                                            'bg-gray-50 text-gray-400'
                                        }`}>
                                            {task.status === 'processing' ? <Loader2 size={18} className="animate-spin" /> : 
                                             task.status === 'completed' ? <Check size={18} /> :
                                             task.status === 'failed' ? <AlertTriangle size={18} /> :
                                             <Clock size={18} />}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-sm font-bold text-gray-800 uppercase tracking-tighter">{task.type.replace('_', ' ')}</div>
                                            <div className="text-xs text-gray-500 truncate max-w-md">{task.prompt}</div>
                                            <div className="text-[10px] text-gray-400 mt-1 uppercase font-bold">
                                                ID: {task.id.slice(0,8)} • {new Date(task.createdAt).toLocaleTimeString()} 
                                                {task.retries > 0 && ` • Retries: ${task.retries}`}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 ml-4 flex-shrink-0">
                                        {task.status === 'failed' && (
                                            <button 
                                                onClick={() => setState(prev => ({
                                                    ...prev,
                                                    generationQueue: prev.generationQueue.map(t => t.id === task.id ? { ...t, status: 'queued', retries: 0 } : t)
                                                }))}
                                                className="p-2 text-blue-600 hover:bg-blue-50"
                                                title="Retry"
                                            >
                                                <RefreshCw size={16} />
                                            </button>
                                        )}
                                        <button 
                                            onClick={() => setState(prev => ({
                                                ...prev,
                                                generationQueue: prev.generationQueue.filter(t => t.id !== task.id)
                                            }))}
                                            className="p-2 text-gray-400 hover:text-red-500"
                                            title="Remove"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                    <div className="p-4 border-t border-gray-200 bg-white flex justify-between items-center">
                        <button 
                            onClick={() => setState(prev => ({ ...prev, generationQueue: prev.generationQueue.filter(t => t.status !== 'completed') }))}
                            className="text-xs font-bold text-gray-500 hover:text-gray-800 uppercase tracking-widest"
                        >
                            Clear Completed
                        </button>
                        <button onClick={() => setShowQueueModal(false)} className="bg-[#990000] text-white px-6 py-2 font-bold text-sm hover:bg-[#770000] rounded-none shadow-sm transition-colors">Close</button>
                    </div>
                </div>
            </div>
        )}
      </div>
  );
};

export default App;
