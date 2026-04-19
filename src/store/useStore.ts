import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { AppState, SimulationSession, WikiEntry, DirectorMode, StoryNode, SimulationConfig } from '../../types';
import { 
  INITIAL_DRAFT_CONFIG, 
  DEFAULT_SYSTEM_ENTRIES, 
  LOCAL_STORAGE_KEY, 
  LIBRARY_STORAGE_KEY, 
  SETTINGS_KEY, 
  DRAFT_AUTOSAVE_KEY 
} from '../constants';

interface AppStore extends AppState {
  setAppState: (updater: (state: AppState) => Partial<AppState>) => void;
  // We can add specific actions here later if needed
}

// Helper to migrate old session data
const migrateSessions = (sessions: any[]): SimulationSession[] => {
  return sessions.map((sim: any) => {
    if (sim.messages && Array.isArray(sim.messages) && (!sim.messageTree || Object.keys(sim.messageTree).length === 0)) {
        const tree: Record<string, StoryNode> = {};
        let lastId: string | null = null;
        sim.messages.forEach((msg: any) => {
            const nodeId = msg.id || crypto.randomUUID();
            tree[nodeId] = { ...msg, id: nodeId, parentId: lastId, childrenIds: [] };
            if (lastId && tree[lastId]) tree[lastId].childrenIds.push(nodeId);
            lastId = nodeId;
        });
        return { 
            ...sim, 
            messageTree: tree, 
            currentLeafId: lastId, 
            messages: undefined,
            characterStates: sim.characterStates || {},
            consequences: sim.consequences || [],
            sceneState: sim.sceneState || { activeLocation: "Loaded", activeCharacterIds: [], currentDirectorMode: DirectorMode.Balanced }
        };
    }
    const migratedConfig = { ...INITIAL_DRAFT_CONFIG, ...sim.config };
    if (sim.config?.userCharacterId) {
        migratedConfig.activeCharacterId = sim.config.userCharacterId;
        delete migratedConfig.userCharacterId;
    }
    let migratedWorldMeta = sim.worldMeta;
    if (migratedWorldMeta && Array.isArray(migratedWorldMeta.hierarchy)) {
        migratedWorldMeta.hierarchy = { 'Power': migratedWorldMeta.hierarchy };
    }
    if (migratedWorldMeta && migratedWorldMeta.hierarchy) {
        Object.keys(migratedWorldMeta.hierarchy).forEach(key => {
            migratedWorldMeta.hierarchy[key].forEach((tier: any) => {
                if (tier.entities && tier.entities.length > 0 && typeof tier.entities[0] === 'string') {
                    tier.entities = tier.entities.map((e: string) => ({ name: e, subtypes: [] }));
                }
            });
        });
    }

    return { 
        ...sim, 
        config: migratedConfig, 
        worldMeta: migratedWorldMeta, 
        status: sim.status || 'active', 
        characterStates: sim.characterStates || {},
        consequences: sim.consequences || [],
        sceneState: sim.sceneState || { activeLocation: "Loaded", activeCharacterIds: [], currentDirectorMode: DirectorMode.Balanced }
    };
  });
};

// Load initial state from old local storage keys if they exist
const loadInitialState = (): Partial<AppState> => {
  if (typeof window === 'undefined') return {};

  const savedSessions = localStorage.getItem(LOCAL_STORAGE_KEY);
  const savedLibrary = localStorage.getItem(LIBRARY_STORAGE_KEY);
  const savedSettings = localStorage.getItem(SETTINGS_KEY);
  const savedDraft = localStorage.getItem(DRAFT_AUTOSAVE_KEY);

  let simulations: SimulationSession[] = [];
  let library: WikiEntry[] = [];
  let defaultModel = 'gemini-3-flash-preview';
  let draftConfig = INITIAL_DRAFT_CONFIG;
  let draftWikiEntries = [...DEFAULT_SYSTEM_ENTRIES];
  let draftWikiEntriesHistory: WikiEntry[][] = [];
  let draftWikiEntriesIndex = -1;
  let draftWorldMetaHistory: any[] = [];
  let draftWorldMetaIndex = -1;

  if (savedSettings) {
      try {
          const parsedSettings = JSON.parse(savedSettings);
          if (parsedSettings.defaultModel) {
              defaultModel = parsedSettings.defaultModel;
          }
      } catch (e) { console.error("Failed to load settings", e); }
  }

  if (savedSessions) {
    try {
      const parsed = JSON.parse(savedSessions);
      simulations = migrateSessions(parsed);
    } catch (e) { console.error("Failed to load sessions", e); }
  }

  if (savedLibrary) {
      try { library = JSON.parse(savedLibrary); } 
      catch (e) { console.error("Failed to load library", e); }
  }
  
  // We can also load the draft if we want to persist it automatically
  if (savedDraft) {
      try {
          const parsedDraft = JSON.parse(savedDraft);
          draftConfig = { ...INITIAL_DRAFT_CONFIG, ...parsedDraft.draftConfig };
          draftWikiEntries = parsedDraft.draftWikiEntries || [...DEFAULT_SYSTEM_ENTRIES];
          draftWikiEntriesHistory = parsedDraft.draftWikiEntriesHistory || [];
          draftWikiEntriesIndex = draftWikiEntriesHistory.length > 0 ? draftWikiEntriesHistory.length - 1 : -1;
          draftWorldMetaHistory = parsedDraft.draftWorldMetaHistory || [];
          draftWorldMetaIndex = draftWorldMetaHistory.length > 0 ? draftWorldMetaHistory.length - 1 : -1;
      } catch(e) {
           console.error("Failed to restore draft", e);
      }
  }

  return {
    simulations,
    library,
    defaultModel,
    draftConfig,
    draftWikiEntries,
    draftWikiEntriesHistory,
    draftWikiEntriesIndex,
    draftWorldMetaHistory,
    draftWorldMetaIndex
  };
};

const initialState = loadInitialState();

export const useStore = create<AppStore>()(
  persist(
    (set) => ({
      view: 'title',
      simulations: [],
      currentSessionId: null,
      draftConfig: INITIAL_DRAFT_CONFIG,
      draftWikiEntries: [...DEFAULT_SYSTEM_ENTRIES],
      draftWikiEntriesHistory: [],
      draftWikiEntriesIndex: -1,
      draftWorldMetaHistory: [],
      draftWorldMetaIndex: -1,
      draftSessionId: null,
      library: [],
      isGenerating: false,
      defaultModel: 'gemini-3-flash-preview',
      generationQueue: [],
      
      // Override with loaded values
      ...initialState,

      setAppState: (updaterOrValue) => set((state) => {
        const updates = typeof updaterOrValue === 'function' 
          ? (updaterOrValue as Function)(state) 
          : updaterOrValue;
        return { ...state, ...updates };
      }),
    }),
    {
      name: 'ao3_sim_storage', // New unified storage key
      storage: createJSONStorage(() => ({
        getItem: (name) => {
            try {
                return localStorage.getItem(name);
            } catch (e) {
                console.error("Storage Read Error", e);
                return null;
            }
        },
        setItem: (name, value) => {
            try {
                localStorage.setItem(name, value);
            } catch (e: any) {
                console.error("Storage Write Error", e);
                if (e.name === 'QuotaExceededError' || e.message?.includes('quota')) {
                    alert("Local Storage is full. Your latest changes may not be saved. Please clear some old simulations.");
                }
            }
        },
        removeItem: (name) => {
            try {
                localStorage.removeItem(name);
            } catch (e) {
                console.error("Storage Delete Error", e);
            }
        },
      })),
      partialize: (state) => {
        // Safety checks for history arrays
        const safeWorldHistory = Array.isArray(state.draftWorldMetaHistory) ? state.draftWorldMetaHistory : [];
        const safeWikiHistory = Array.isArray(state.draftWikiEntriesHistory) ? state.draftWikiEntriesHistory : [];

        // We only save the CURRENT state of history to avoid bloat, but ensure data is not lost on refresh
        const currentWorldMeta = state.draftWorldMetaIndex >= 0 && safeWorldHistory[state.draftWorldMetaIndex] 
            ? [safeWorldHistory[state.draftWorldMetaIndex]] 
            : [];
        
        const currentWikiHistory = state.draftWikiEntriesIndex >= 0 && safeWikiHistory[state.draftWikiEntriesIndex]
            ? [safeWikiHistory[state.draftWikiEntriesIndex]]
            : [];

        return {
            view: state.view,
            currentSessionId: state.currentSessionId,
            draftSessionId: state.draftSessionId,
            simulations: state.simulations,
            library: state.library,
            defaultModel: state.defaultModel,
            draftConfig: state.draftConfig,
            draftWikiEntries: state.draftWikiEntries,
            
            // Persist truncated history (current state only)
            draftWorldMetaHistory: currentWorldMeta,
            draftWorldMetaIndex: currentWorldMeta.length > 0 ? 0 : -1,
            
            draftWikiEntriesHistory: currentWikiHistory,
            draftWikiEntriesIndex: currentWikiHistory.length > 0 ? 0 : -1,
            generationQueue: state.generationQueue,
        };
      },
    }
  )
);
