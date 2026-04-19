
export enum SimulationType {
  Multifandom = 'MULTIFANDOM',
  SingleFandom = 'SINGLE_FANDOM',
  OriginalUniverse = 'ORIGINAL_UNIVERSE'
}

export enum WorldType {
  Collision = 'COLLISION', 
  Merged = 'MERGED'
}

export enum ToneType {
  CanonCompliant = 'CANON_COMPLIANT',
  DarkAngst = 'DARK_ANGST',
  Horror = 'HORROR',
  FluffComfort = 'FLUFF_COMFORT',
  CrackFic = 'CRACK_FIC',
  PoliticalThriller = 'POLITICAL_THRILLER',
  CUSTOM = 'CUSTOM'
}

export enum DirectorMode {
  Balanced = 'BALANCED',
  SlowBurn = 'SLOW_BURN',
  HighTension = 'HIGH_TENSION',
  Chaotic = 'CHAOTIC',
  Minimalist = 'MINIMALIST'
}

export enum CanonStrictness {
  Strict = 'STRICT',
  Flexible = 'FLEXIBLE',
  Divergent = 'DIVERGENT'
}

export enum IntegrationMode {
  Portal = 'PORTAL',
  Native = 'NATIVE',
  Visitor = 'VISITOR'
}

export enum NarrativePOV {
  ThirdPersonLimited = 'THIRD_PERSON_LIMITED',
  ThirdPersonOmniscient = 'THIRD_PERSON_OMNISCIENT',
  FirstPerson = 'FIRST_PERSON',
  SecondPerson = 'SECOND_PERSON'
}

export enum NarrativeTense {
  Past = 'PAST',
  Present = 'PRESENT'
}

export enum DnDAlignment {
  LawfulGood = 'Lawful Good',
  NeutralGood = 'Neutral Good',
  ChaoticGood = 'Chaotic Good',
  LawfulNeutral = 'Lawful Neutral',
  TrueNeutral = 'True Neutral',
  ChaoticNeutral = 'Chaotic Neutral',
  LawfulEvil = 'Lawful Evil',
  NeutralEvil = 'Neutral Evil',
  ChaoticEvil = 'Chaotic Evil'
}

export interface Consequence {
  id: string;
  name: string;
  description: string;
  severity: 'Low' | 'Medium' | 'Critical';
  active: boolean;
}

export interface SceneState {
  activeLocation: string;
  activeCharacterIds: string[];
  musicSuggestion?: string;
  currentDirectorMode: DirectorMode;
}

export interface TelltaleChoice {
  letter: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface SceneHeader {
  location: string;
  time: string;
  date: string;
}

export interface StoryNode {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  role: 'user' | 'model';
  content: string;
  timestamp: number;
  suggestions?: string[];
  choices?: TelltaleChoice[];
  sceneHeader?: SceneHeader;
  telltaleTags?: string[];
  label?: string;
  nodeType?: 'narrative' | 'meta';
}

export interface TimelineEvent {
  era: string;
  year?: string;
  description: string;
  sourceFandom?: string;
}

export interface NarrativeEvent {
  id: string;
  description: string;
  inStoryTime: string;
  realTimestamp: number;
}

export interface HierarchyEntity {
    name: string;
    subtypes?: string[];
}

export interface HierarchyTier {
  tierName: string;
  entities: HierarchyEntity[];
}

export interface AdaptedEntity {
  id: string;
  entryId?: string;
  name: string;
  category?: WikiEntry['category'];
  adaptationNotes?: string;
  adaptedName?: string;
  role?: string;
  status?: string;
  whereabouts?: string;
  description?: string;
}

export interface WorldMeta {
  timeline: TimelineEvent[];
  hierarchy: Record<string, HierarchyTier[]>; 
  entityAdaptations?: Record<string, AdaptedEntity>;
}

export interface TokenUsage {
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
}

export enum SimulationMode {
  Director = 'DIRECTOR',
  Actor = 'ACTOR'
}

export enum WorldGenerationMode {
  BlankSlate = 'BLANK_SLATE',
  FandomGuided = 'FANDOM_GUIDED',
  Historical = 'HISTORICAL',
  MaintainAndFill = 'MAINTAIN_AND_FILL',
  EnhanceOnly = 'ENHANCE_ONLY',
  Rewrite = 'REWRITE'
}

export enum RoleplayType {
  Social = 'SOCIAL',
  Combat = 'COMBAT',
  Exploration = 'EXPLORATION',
  Mystery = 'MYSTERY',
  CanonDivergence = 'CANON_DIVERGENCE',
  AURewrite = 'AU_REWRITE',
  SelfInsert = 'SELF_INSERT',
  CanonCompliant = 'CANON_COMPLIANT'
}

export enum PowerScaling {
  Balanced = 'BALANCED',
  Grounded = 'GROUNDED',
  Supernatural = 'SUPERNATURAL',
  Universal = 'UNIVERSAL',
  Cosmic = 'COSMIC'
}

export enum NarrativeStructure {
  Linear = 'LINEAR',
  Branching = 'BRANCHING',
  Procedural = 'PROCEDURAL',
  CompactProse = 'COMPACT_PROSE'
}

export interface RoleAssignment {
  characterId: string;
  role: string;
  roleName?: string;
}

export interface WorldSeed {
  premise: string;
  tone: string;
  keyThemes: string[];
  genre?: string;
  magicLevel?: string;
  techLevel?: string;
}

export enum SettingTemplate {
  Island = 'ISLAND',
  Town = 'TOWN',
  City = 'CITY',
  SpaceStation = 'SPACE_STATION',
  FantasyKingdom = 'FANTASY_KINGDOM',
  DormAcademy = 'DORM_ACADEMY',
  Custom = 'CUSTOM'
}

export interface PersonalitySliders {
  friendliness: number;
  empathy: number;
  sarcasm: number;
  patience: number;
  pride: number;
  curiosity: number;
  aggression: number;
  jealousy: number;
  loyalty: number;
  humor: number;
  emotionalSensitivity: number;
  chaosTolerance: number;
  confidence: number;
  formality: number;
  impulsiveness: number;
}

export interface CharacterAppearance {
  baseImage?: string; 
  faceShape?: string;
  eyes?: string;
  nose?: string;
  mouth?: string;
  eyebrows?: string;
  hairFront?: string;
  hairBack?: string;
  skinTone?: string;
  accessories?: string[];
  outfitStyle?: string;
}

export interface WikiEntry {
  id: string;
  sourceUrl?: string;
  name: string;
  content: string; 
  category: 'World' | 'Character' | 'Lore' | 'Facility' | 'Species' | 'Religion' | 'Country' | 'Item' | 'Faction';
  fandom?: string;
  alignment?: DnDAlignment;
  personality?: PersonalitySliders;
  appearance?: CharacterAppearance;
  originSetting?: string;
  isSystem?: boolean;
}

export interface CharacterRuntimeState {
  characterId: string;
  emotion: string; 
  mood: string; 
  stress: number; 
  hunger: number; 
  fatigue: number; 
  socialNeed: number; 
  notes: string; 
  currentAction?: string;
  locationId?: string;
  currentTileId?: string;
}

export interface RelationshipStats {
  trust: number;
  affection: number;
  respect: number;
  rivalry: number;
  jealousy: number;
  fear: number;
  comfort: number;
  tension: number;
  curiosity: number;
  dependency: number;
  compatibility: number;
}

export interface RelationshipBond {
  type: string; 
  stats: RelationshipStats;
  memory: string[]; 
}

export interface RelationshipMatrix {
  [key: string]: Record<string, RelationshipBond>; 
}

export interface MapTile {
  id: string;
  name: string;
  type: 'Grass' | 'Sand' | 'Road' | 'Path' | 'Floor' | 'Water' | 'Wall';
  x: number;
  y: number;
}

export interface MapLocation {
  id: string;
  name: string;
  type: string;
  x: number; // Grid X
  y: number; // Grid Y
  width?: number;
  height?: number;
  icon?: string;
}

export interface MapState {
  locations: MapLocation[];
  grid: MapTile[][];
  timeOfDay: number; 
  day: number;
  speedMultiplier: number; 
  isPaused: boolean;
  theme?: string;
}

export interface SimulationConfig {
  title: string;
  setting: SettingTemplate;
  customSettingModules?: string[];
  simulationMode: SimulationMode;
  activeCharacterId?: string;
  modifiers: string;
  model: string;

  roleAssignments?: RoleAssignment[];
  additionalTags?: string[];
  mapPrompt?: string; // New field for procedural map generation
}

export interface SimulationSession {
  id: string;
  lastModified: number;
  config: SimulationConfig;
  wikiEntries: WikiEntry[];
  
  messageTree: Record<string, StoryNode>; 
  currentLeafId: string | null;

  worldMeta?: WorldMeta; 
  narrativeEvents?: NarrativeEvent[]; 
  mapState?: MapState;
  
  characterStates: Record<string, CharacterRuntimeState>;
  relationships: RelationshipMatrix;
  consequences: Consequence[];
  sceneState: SceneState;

  status?: 'draft' | 'active';
  usageStats?: TokenUsage;
}

export interface GenerationTask {
  id: string;
  sessionId: string;
  type: 'narrative' | 'world_meta' | 'wiki_import' | 'scene_genesis';
  prompt: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  retries: number;
  createdAt: number;
}

export interface AppState {
  view: 'title' | 'save_files' | 'setup' | 'simulation' | 'building_world';
  simulations: SimulationSession[];
  currentSessionId: string | null;
  draftConfig: SimulationConfig;
  draftWikiEntries: WikiEntry[];
  
  draftWikiEntriesHistory: WikiEntry[][];
  draftWikiEntriesIndex: number;
  
  draftWorldMetaHistory: WorldMeta[]; 
  draftWorldMetaIndex: number; 

  draftSessionId: string | null; 
  library: WikiEntry[]; 
  isGenerating: boolean;
  defaultModel: string;
  
  generationQueue: GenerationTask[];
}

export interface ScenarioHook {
    title: string;
    premise: string;
    hook: string;
}

export interface GenerationResult {
    content: string;
    suggestions?: string[];
    choices?: TelltaleChoice[];
    sceneHeader?: SceneHeader;
    newKeyEvents?: NarrativeEvent[];
    updatedCharacterStates?: CharacterRuntimeState[];
    updatedRelationships?: RelationshipMatrix;
    newConsequences?: Consequence[];
    usage?: TokenUsage;
}

export const MODEL_OPTIONS = [
  { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', desc: 'Highest reasoning capabilities.' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3.0 Flash', desc: 'Fast and intelligent.' },
  { id: 'gemini-3-pro-preview', label: 'Gemini 3.0 Pro', desc: 'High reasoning capabilities.' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', desc: 'Legacy stable model.' }
];
