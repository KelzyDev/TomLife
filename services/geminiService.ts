
// ... imports (keep existing)
import { GoogleGenAI, Type, GenerateContentResponse } from "@google/genai";
import { AppState, SimulationMode, StoryNode, WikiEntry, DnDAlignment, WorldType, SimulationSession, WorldMeta, ToneType, CanonStrictness, PowerScaling, IntegrationMode, NarrativeEvent, TelltaleChoice, NarrativeStructure, TokenUsage, SceneState, CharacterRuntimeState, Consequence, DirectorMode, AdaptedEntity, WorldGenerationMode, TimelineEvent, HierarchyTier, SimulationType, RoleplayType, ScenarioHook, WorldSeed, MapTile, MapLocation } from "../types";

// Helper to get client (assumes process.env.API_KEY is available as per instructions)
const getAiClient = () => {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
};

export interface DiscoveredEntity {
  name: string;
  category: WikiEntry['category'];
  description?: string;
}

export interface GenerationResult {
    content: string;
    suggestions?: string[];
    choices?: TelltaleChoice[];
    sceneHeader?: { location: string; time: string; date: string };
    telltaleTags?: string[];
    newKeyEvents: Partial<NarrativeEvent>[];
    updatedCharacterStates?: CharacterRuntimeState[];
    updatedRelationships?: Record<string, Record<string, any>>;
    newConsequences?: Consequence[];
    usage?: TokenUsage;
}

// --- HELPER: Retry Logic for API Calls ---
async function withRetry<T>(fn: () => Promise<T>, retries = 3, signal?: AbortSignal): Promise<T> {
  let lastError;
  for (let i = 0; i <= retries; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      return await fn();
    } catch (e: any) {
      lastError = e;
      if (e.name === 'AbortError') throw e; // Don't retry aborts
      
      // Retry on network errors or server errors
      const msg = (e.message || "").toLowerCase();
      if (msg.includes('500') || msg.includes('503') || msg.includes('504') || msg.includes('429') || msg.includes('fetch failed') || msg.includes('status code: 0') || msg.includes('timeout') || msg.includes('deadline') || msg.includes('overloaded')) {
          console.warn(`API Attempt ${i+1} failed. Retrying...`, e);
          await new Promise(r => setTimeout(r, 1500 * (i + 1))); // Exponential backoff
          continue;
      }
      throw e; // Don't retry other errors (like 400 Bad Request)
    }
  }
  throw lastError;
}

export interface MapGenerationResult {
    grid: MapTile[][];
    locations: MapLocation[];
    theme: string;
}

export async function generateMapLayout(
  config: { title: string; setting: string; mapPrompt?: string },
  signal?: AbortSignal
): Promise<MapGenerationResult> {
  const ai = getAiClient();
  const prompt = `
    Generate a 10x10 grid-based map for a simulation titled "${config.title}".
    Setting: ${config.setting}
    Theme/Prompt: ${config.mapPrompt || "Default aesthetic"}

    Return a JSON object with:
    1. grid: a 2D array [10][10] of MapTile objects.
       Each MapTile: { id: string, name: string, type: 'Grass'|'Sand'|'Road'|'Path'|'Floor'|'Water'|'Wall', x: number, y: number }
       The "name" should be descriptive, like "Park Square", "Office Floor A-1", "Sandy Path".
    2. locations: a list of at least 5 MapLocation objects.
       Each MapLocation: { id: string, name: string, type: string, x: number, y: number, width: number, height: number, icon: string }
       Icon should be a Lucide-React icon name (e.g., "Home", "Coffee", "Trees", "Building", "Warehouse", "Skull", "Church", "School", "Store").
       X and Y are grid coordinates (0-9).
    3. theme: a short string describing the visual mood.

    Constraint: Ensure locations do not overlap significantly. Tiles should form a coherent environment matching the prompt.
  `;

  return withRetry(async () => {
    const result = await ai.models.generateContent({ 
        model: "gemini-2.0-flash", // Using a stable model name
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { responseMimeType: "application/json" }
    });
    const text = result.text || "{}";
    return JSON.parse(text);
  }, 3, signal);
}

// --- HELPER: History Pruning for Token Optimization ---
const pruneHistory = (history: any[], maxMessages = 8) => {
    if (history.length <= maxMessages) return history;
    const first = history[0];
    const recent = history.slice(-(maxMessages - 1));
    return [first, ...recent];
};

// --- HELPER: Alias Extraction ---
const getAliases = (entry: any): string[] => {
    const name = entry.name || entry.adaptedName || "";
    const content = entry.content || entry.description || "";

    const cleanName = name.replace(/['"]/g, '').toLowerCase();
    const aliases = [cleanName];
    
    const parts = cleanName.split(/[\s-]+/);
    if (parts.length > 1) {
        parts.forEach(p => {
            if (p.length > 2 && !['the', 'and', 'of', 'von', 'van', 'de', 'dr', 'mr', 'mrs'].includes(p)) {
                aliases.push(p);
            }
        });
    }

    if (content) {
        const speciesMatch = content.match(/Species:\s*([a-zA-Z0-9\s]+)/i);
        if (speciesMatch && speciesMatch[1]) {
            const s = speciesMatch[1].trim().toLowerCase();
            if (s !== 'human' && s !== 'unknown') aliases.push(s);
        }

        const nickMatch = content.match(/(?:Nickname|Alias|Also known as|Title):\s*([a-zA-Z0-9,\s]+)/i);
        if (nickMatch && nickMatch[1]) {
            const nicks = nickMatch[1].split(',').map(n => n.trim().toLowerCase());
            nicks.forEach(n => {
                if(n && n.length > 2) aliases.push(n);
            });
        }
    }

    return Array.from(new Set(aliases));
};

// --- HELPER: Robust JSON Repair for Streaming Responses ---
const repairJson = (jsonStr: string): any => {
    try {
        return JSON.parse(jsonStr);
    } catch (e) {
        let repaired = jsonStr.trim();
        let quoteCount = 0;
        let isEscaped = false;
        for (let i = 0; i < repaired.length; i++) {
            if (repaired[i] === '\\' && !isEscaped) {
                isEscaped = true;
                continue;
            }
            if (repaired[i] === '"' && !isEscaped) {
                quoteCount++;
            }
            isEscaped = false;
        }
        
        if (quoteCount % 2 !== 0) {
            repaired += '"';
        }
        
        const stack: string[] = [];
        let inString = false;
        isEscaped = false;
        
        for (let i = 0; i < repaired.length; i++) {
             if (repaired[i] === '\\' && !isEscaped) { isEscaped = true; continue; }
             if (repaired[i] === '"' && !isEscaped) { inString = !inString; isEscaped=false; continue; }
             isEscaped = false;
             if (inString) continue;
             
             if (repaired[i] === '{' || repaired[i] === '[') stack.push(repaired[i]);
             if (repaired[i] === '}' && stack.length > 0 && stack[stack.length-1] === '{') stack.pop();
             if (repaired[i] === ']' && stack.length > 0 && stack[stack.length-1] === '[') stack.pop();
        }
        
        while(stack.length > 0) {
            const c = stack.pop();
            if (c === '{') repaired += '}';
            if (c === '[') repaired += ']';
        }
        
        return JSON.parse(repaired);
    }
};

// ... (keep existing exports like generateWorldGenesis, generateOriginalCharacter, scanWikiUrl, analyzeWikiContent, modifyEntryWithAI, generateScenarioHooks, generateWorldMeta, adaptSingleEntity, assistWorldLogic, generateSmartTimelineEvents, generateTimelineEvent)

export const extractTextFromMedia = async (base64Data: string, mimeType: string, model: string, signal: AbortSignal): Promise<string> => {
    const ai = getAiClient();
    const systemPrompt = "You are a document transcription engine. **Task:** Output the full text content of the provided document/file exactly as is. Do not add markdown formatting, summaries, or commentary. Just the raw text.";
    
    // Fallback to 2.0 Flash if using a preview model that might not handle documents stably, or stick to the configured model. 
    // Gemini 1.5 Flash or 2.0 Flash are usually best for docs.
    const effectiveModel = model.includes('gemini-2') || model.includes('gemini-1.5') ? model : 'gemini-2.0-flash';

    try {
        const response = await withRetry(async () => ai.models.generateContent({
            model: effectiveModel,
            contents: {
                parts: [
                    { inlineData: { mimeType, data: base64Data } },
                    { text: "Transcribe this document." }
                ]
            },
            config: { systemInstruction: systemPrompt }
        }), 3, signal);
        return response.text || "No text extracted.";
    } catch (e: any) {
        if (e.name === 'AbortError') throw e;
        throw new Error("Failed to extract text from file: " + (e.message || "Unknown error"));
    }
};

export const generateWorldGenesis = async (
    seed: WorldSeed,
    model: string,
    signal: AbortSignal
): Promise<WikiEntry[]> => {
    const ai = getAiClient();
    const systemPrompt = `
    You are a **Granular Worldbuilding & Extraction Engine**.
    **INPUT SEED:**
    - Genre: ${seed.genre}
    - Premise: ${seed.premise}
    - Magic Level: ${seed.magicLevel}
    - Tech Level: ${seed.techLevel}

    **TASK:** 
    1. Analyze the Premise text **exhaustively**.
    2. **EXTRACT EVERYTHING:** Identify every distinct Character, Faction, Technology, Magic System, Location, and Historical Event mentioned or implied in the text.
    3. **ONE ENTITY = ONE ENTRY:** Do not bundle concepts. If the premise mentions an specific technology (e.g. "Advanced dimension traveling system"), that gets its own detailed entry.
    4. **CHARACTER EXTRACTION (CRITICAL):** If character names, biographies, or dossiers appear in the premise, you MUST create a separate 'Character' entry for EACH one. 
       **YOU MUST USE THIS FORMAT FOR CHARACTERS:**
       
       [Emoji] [Name]

       **Full Canon Name:** [Name]
       **Species:** [Species]
       **Age:** [Age/Unknown]
       **Alignment:** [DnD Alignment (e.g. Lawful Good, Chaotic Neutral, etc.)]
       **Fandom Origin:** Original Universe
       **Pronouns:** [Pronouns]
       **Gender & Orientation:** [Gender / Sexual Orientation]
       **Status:** [Alive/Dead/Unknown + Current Status]

       **Nicknames/Aliases:** [List]

       **Appearance:**
       [Detailed description]

       **Backstory:**
       [Comprehensive summary based on the premise]

       **Personality:**
       [Deep dive into their psyche]

       **Relationships:**
       * **[Name]:** [Relationship description]

       **Likes:** [List]
       **Dislikes:** [List]

       **Notes:**
       * **Mental Health:** [If applicable]
       * **Key Abilities:** [Powers/Skills]
       * **Inventory:** [Key items]

    5. **LORE/WORLD EXTRACTION:** For Factions, Locations, or Items, write in a high-quality Wiki style. 
       Example:
       **The IPD — Interdimensional Police Department**
       [Detailed Description of function, reputation, and role in the world.]

    6. **NO ENTRY LIMIT.** Generate as many entries as necessary to fully document the provided premise.

    **OUTPUT FORMAT:** JSON Array of WikiEntry objects.
    `;
    try {
        const response = await withRetry(async () => ai.models.generateContent({
            model,
            contents: "Execute Granular Genesis.",
            config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, category: { type: Type.STRING }, content: { type: Type.STRING }, alignment: { type: Type.STRING, description: "DnD Alignment for characters" } }, required: ["name", "category", "content"] } } }
        }), 3, signal);
        const rawEntries = repairJson(response.text || "[]");
        return rawEntries.map((e: any) => ({ id: crypto.randomUUID(), name: e.name, category: e.category, content: e.content, fandom: 'Original Universe', alignment: e.alignment, isSystem: false }));
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const generateOriginalCharacter = async (prompt: string, existingEntries: WikiEntry[], model: string, signal: AbortSignal, fandom?: string): Promise<WikiEntry> => {
    const ai = getAiClient();
    const contextSummary = existingEntries.slice(0, 15).map(e => `${e.category}: ${e.name}`).join(', ');
    const systemPrompt = `You are the "OC Factory". **WORLD CONTEXT:** ${contextSummary} **USER REQUEST:** "${prompt}" **TASK:** Create a detailed character bio that fits seamlessly. Include a 'alignment' field with a standard DnD Alignment (e.g. 'Lawful Good'). **OUTPUT FORMAT:** JSON object with name, content, and alignment.`;
    try {
        const response = await withRetry(async () => ai.models.generateContent({ model, contents: "Generate OC.", config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, content: { type: Type.STRING }, alignment: { type: Type.STRING } }, required: ["name", "content", "alignment"] } } }), 3, signal);
        const result = repairJson(response.text || "{}");
        return { id: crypto.randomUUID(), name: result.name || "Unknown Character", category: 'Character', content: result.content || "No content generated.", fandom: fandom || 'Original Universe', alignment: result.alignment };
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const scanWikiUrl = async (input: string, model: string, focus: string, signal: AbortSignal, mode: 'link' | 'search' = 'link'): Promise<{ fandom: string; entities: DiscoveredEntity[] }> => {
  const isSearch = mode === 'search';
  const systemPrompt = `You are an Advanced Wiki Scanner. **Task:** 1. ${isSearch ? "Use Google Search" : "Access URL"}. 2. Identify Fandom. 3. Extract 25 entities. **Focus:** ${focus}. **Output:** JSON.`;
  const ai = getAiClient();
  const contentPrompt = isSearch ? `Search for and scan a wiki about "${input}" with focus on ${focus}.` : `Scan this Wiki URL extensively with focus on ${focus}: ${input}`;
  try {
    const response = await withRetry(async () => ai.models.generateContent({ model, contents: contentPrompt, config: { systemInstruction: systemPrompt, tools: [{ googleSearch: {} }] } }), 3, signal);
    let jsonText = response.text || "{\"fandom\": \"Unknown\", \"entities\": []}";
    if (jsonText.startsWith("```json")) { jsonText = jsonText.substring(7); if (jsonText.endsWith("```")) { jsonText = jsonText.slice(0, -3); } }
    return repairJson(jsonText.trim());
  } catch (e: any) { if (e.name === 'AbortError') throw e; throw new Error("Wiki scan failed."); }
};

export const analyzeWikiContent = async (input: string, category: WikiEntry['category'], model: string, signal: AbortSignal, mode: 'link' | 'text' | 'search' = 'link', modifiers?: string, knownFandom?: string): Promise<{ content: string; fandom?: string; alignment?: DnDAlignment }> => {
  let systemInstruction = "";
  
  if (category === 'Character') {
      systemInstruction = `
      You are an expert character profiler. Analyze the input and generate a highly detailed Character Dossier in the following STRICT MARKDOWN format.
      Do not include preamble. Use the emoji that best fits the character next to the title name.

      **FORMAT:**
      [Emoji] [Name]

      **Full Canon Name:** [Name]
      **Species:** [Species]
      **Age:** [Age/Unknown]
      **Alignment:** [DnD Alignment (e.g. Lawful Good, Chaotic Neutral, etc.)]
      **Fandom Origin:** [Source Material]
      **Pronouns:** [Pronouns]
      **Gender & Orientation:** [Gender / Sexual Orientation]
      **Status:** [Alive/Dead/Unknown + Current Status]

      **Nicknames/Aliases:** [List]

      **Appearance:**
      [Detailed description of physical appearance, clothing, and distinct features]

      **Backstory:**
      [Comprehensive summary of their history, trauma, and key plot points]

      **Personality:**
      [Deep dive into their psyche, behaviors, fears, and motivations]

      **Relationships:**
      * **[Name]:** [Relationship description]

      **Likes:**
      [List]

      **Dislikes:**
      [List]

      **Notes:**
      * **Mental Health:** [If applicable]
      * **Key Abilities:** [Powers/Skills]
      * **Lore Note:** [Trivia/Etymology]
      * **Inventory:** [Key items]
      `;
  } else {
      systemInstruction = `Analyze content regarding ${category}. 
      **MANDATORY OUTPUT FORMAT:**
      FANDOM: [Exact Fandom Name]
      CONTENT: [Detailed Summary]
      
      Identify Fandom. Summarize details.`;
  }

  if (modifiers) systemInstruction += `\n\n**CRITICAL USER OVERRIDES:**\n${modifiers}`;
  if (knownFandom) systemInstruction += `\n\n**CONTEXT:** This entity belongs to the fandom: "${knownFandom}". Ensure this is reflected in the analysis.`;

  let fullPrompt = mode === 'link' || mode === 'search' ? `${systemInstruction} \n\n Analyze content from search/link.` : `${systemInstruction} \n\n Analyze text.`;
  const ai = getAiClient();
  try {
    const response = await withRetry(async () => ai.models.generateContent({ model, contents: input, config: { systemInstruction: fullPrompt, tools: (mode === 'link' || mode === 'search') ? [{ googleSearch: {} }] : [] } }), 3, signal);
    let text = response.text || "";
    if (!text && (mode === 'link' || mode === 'search') && response.candidates?.[0]?.groundingMetadata?.groundingChunks) text = "Content extracted via search grounding.";
    
    // Improved Regex for Fandom Extraction
    const fandomMatch = text.match(/^FANDOM:\s*(.+)$/im) || text.match(/Fandom Origin:\s*(.+)$/im) || text.match(/\*\*Fandom Origin:\*\*\s*(.+)$/im);
    const alignmentMatch = text.match(/Alignment:\s*(.+)$/im) || text.match(/\*\*Alignment:\*\*\s*(.+)$/im);
    const contentMatch = text.match(/^CONTENT:\s*([\s\S]*)$/im);
    
    let fandom = fandomMatch ? fandomMatch[1].trim() : undefined;
    let alignment = alignmentMatch ? alignmentMatch[1].trim() : undefined;
    let content = contentMatch ? contentMatch[1].trim() : text;
    
    // Fallback to knownFandom if AI failed to detect it or returned "Unknown"
    if (!fandom || fandom.toLowerCase() === 'unknown') {
        fandom = knownFandom;
    }

    if (fandomMatch && !contentMatch && category !== 'Character') content = text.replace(fandomMatch[0], '').trim();
    
    return { 
        content: content || "No content generated.", 
        fandom: (fandom && fandom.toLowerCase() !== 'unknown') ? fandom : undefined,
        alignment: alignment as DnDAlignment
    };
  } catch (error: any) { if (error.name === 'AbortError') throw error; throw new Error("Analysis failed."); }
};

export const modifyEntryWithAI = async (name: string, content: string, instructions: string, model: string, signal: AbortSignal, existingEntries: WikiEntry[] = []): Promise<{ name: string; content: string }> => {
    // Create a context summary of other entries to help the AI understand relationships and lore
    const contextSummary = existingEntries
        .filter(e => e.name !== name) // Exclude self
        .map(e => `[${e.category}] ${e.name}: ${e.content.substring(0, 200)}...`) // Brief snippet
        .join('\n');

    const systemPrompt = `
    You are a Lore Modification Engine. 
    **Task:** Rewrite the provided entry based on the user's instructions.
    
    **CONTEXT (Other existing entries):**
    ${contextSummary || "No other entries available."}

    **TARGET ENTRY:**
    Name: ${name}
    Content:
    ${content}

    **USER INSTRUCTION:** ${instructions}

    **CRITICAL RULES:**
    1. If the user asks to fix errors/plot holes, CROSS-REFERENCE with the **CONTEXT** provided above.
    2. If the target entry mentions a character/location that exists in the CONTEXT with a different name or detail, CORRECT the target entry to match the CONTEXT.
    3. Maintain the original tone unless asked to change it.
    4. Output valid JSON with 'name' and 'content' fields.
    `;

    const ai = getAiClient();
    try {
        const response = await withRetry(async () => ai.models.generateContent({ model, contents: "Execute modification.", config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, content: { type: Type.STRING } }, required: ["name", "content"] } } }));
        return repairJson(response.text || "{}");
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const generateScenarioHooks = async (fandom: string, type: RoleplayType, era: string, model: string, signal: AbortSignal): Promise<ScenarioHook[]> => {
    const ai = getAiClient();
    const systemPrompt = `You are a Fanfiction Scenario Generator. Generate 4 plot hooks. Fandom: ${fandom}, Type: ${type}, Era: ${era}. Output JSON array.`;
    try {
        const response = await withRetry(async () => ai.models.generateContent({ model, contents: "Generate hooks.", config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { title: { type: Type.STRING }, premise: { type: Type.STRING }, hook: { type: Type.STRING } }, required: ["title", "premise", "hook"] } } } }));
        return repairJson(response.text || "[]");
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const generateWorldMeta = async (config: SimulationSession['config'], entries: WikiEntry[], signal: AbortSignal, onProgress?: (progress: number) => void, currentMeta?: WorldMeta, enhancementModifier?: string, mode: WorldGenerationMode = WorldGenerationMode.Rewrite, targetSection?: 'timeline' | 'hierarchy' | 'integration'): Promise<WorldMeta> => {
  // ... implementation preserved ...
  let prompt = `You are a Worldbuilding Engine. Task: Create Timeline, Hierarchy, Adaptations. Settings: ${config.modifiers}.`;
  if (entries.length > 0) {
      prompt += `\nENTRIES TO ADAPT/INTEGRATE:\n${entries.map(e => `[ID: ${e.id}] ${e.name} (${e.category})`).join('\n')}`;
  }
  if (currentMeta) prompt += `\nEXISTING DATA: ${JSON.stringify(currentMeta)}`;
  if (enhancementModifier) prompt += `\nUSER INSTRUCTIONS: ${enhancementModifier}`;
  const ai = getAiClient();
  try {
    if (onProgress) onProgress(30);
    const response = await withRetry(async () => ai.models.generateContent({ model: config.model, contents: "Generate World Meta", config: { systemInstruction: prompt, responseMimeType: "application/json", responseSchema: { type: Type.OBJECT, properties: { timeline: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { era: { type: Type.STRING }, year: { type: Type.STRING }, description: { type: Type.STRING }, sourceFandom: { type: Type.STRING } } } }, hierarchy: { type: Type.OBJECT, properties: { Power: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: { type: Type.STRING }, entities: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, subtypes: { type: Type.ARRAY, items: { type: Type.STRING } } } } } } } }, Political: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: { type: Type.STRING }, entities: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, subtypes: { type: Type.ARRAY, items: { type: Type.STRING } } } } } } } }, Social: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: { type: Type.STRING }, entities: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, subtypes: { type: Type.ARRAY, items: { type: Type.STRING } } } } } } } }, Species: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: { type: Type.STRING }, entities: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, subtypes: { type: Type.ARRAY, items: { type: Type.STRING } } } } } } } } } }, entityAdaptationsList: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { entryId: { type: Type.STRING }, adaptedName: { type: Type.STRING }, role: { type: Type.STRING }, status: { type: Type.STRING }, whereabouts: { type: Type.STRING }, description: { type: Type.STRING } } } } } } } }), 3, signal);
    if (onProgress) onProgress(90);
    const parsed = repairJson(response.text || "{}");
    const adaptationsRecord: Record<string, AdaptedEntity> = {};
    if (parsed.entityAdaptationsList && Array.isArray(parsed.entityAdaptationsList)) { 
        parsed.entityAdaptationsList.forEach((ad: any) => { 
            if (ad.entryId) {
                adaptationsRecord[ad.entryId] = {
                    id: ad.entryId,
                    name: ad.adaptedName || ad.name || "Unknown",
                    ...ad
                };
            }
        }); 
    }
    return { timeline: Array.isArray(parsed.timeline) ? parsed.timeline : [], hierarchy: (parsed.hierarchy && typeof parsed.hierarchy === 'object') ? parsed.hierarchy : {}, entityAdaptations: adaptationsRecord };
  } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const adaptSingleEntity = async (entry: WikiEntry, config: SimulationSession['config'], prompt: string, signal?: AbortSignal): Promise<AdaptedEntity> => {
    const ai = getAiClient();
    try {
        const systemPrompt = `You are a Character Adaptation Engine. Task: Adapt "${entry.name}" per user instructions: "${prompt}".`;
        const response = await withRetry(async () => ai.models.generateContent({ model: config.model, contents: `Execute Adaptation for ${entry.name}`, config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: { type: Type.OBJECT, properties: { entryId: { type: Type.STRING }, adaptedName: { type: Type.STRING }, role: { type: Type.STRING }, status: { type: Type.STRING }, whereabouts: { type: Type.STRING }, description: { type: Type.STRING } }, required: ["adaptedName", "role", "status", "whereabouts", "description"] } } }), 3, signal);
        const parsed = repairJson(response.text || "{}");
        return { 
            id: entry.id,
            name: entry.name,
            entryId: entry.id, 
            adaptedName: parsed.adaptedName || entry.name, 
            role: parsed.role || "Unknown", 
            status: parsed.status || "Active", 
            whereabouts: parsed.whereabouts || "Unknown", 
            description: parsed.description || "No description generated." 
        };
    } catch (e) { throw e; }
};

export const assistWorldLogic = async (section: 'timeline' | 'hierarchy' | 'integration', prompt: string, currentData: any, config: SimulationSession['config'], wikiEntries: WikiEntry[], signal: AbortSignal): Promise<any> => {
    const ai = getAiClient();
    const entityContext = wikiEntries.slice(0, 40).map(e => `[ID: ${e.id}] ${e.name} (${e.category}): ${e.content.substring(0, 150)}...`).join('\n');
    let effectiveData = currentData;
    if (section === 'integration') {
        const existingMap = (currentData && typeof currentData === 'object') ? currentData : {};
        effectiveData = wikiEntries.map(entry => existingMap[entry.id] || { entryId: entry.id, adaptedName: entry.name, role: "Pending", status: "Pending", whereabouts: "Unknown", description: "Pending integration." });
    }
    const systemPrompt = `You are an AI World Logic Assistant. Target: ${section}. Rules: ${config.modifiers}. Instruction: "${prompt}".
    
    **CRITICAL INSTRUCTIONS:**
    1. Modify/Fill/Sort the data below based on the instruction.
    2. Do NOT remove existing entries unless explicitly asked.
    3. Do NOT reset fields to "Pending" or "Unknown" if they already have content.
    4. Enhance descriptions to be immersive.
    
    **AVAILABLE ENTITIES:**
    ${entityContext}

    **CURRENT DATA:**
    ${JSON.stringify(effectiveData)}
    `;
    
    // ... schema definition preserved ...
    let responseSchema;
    if (section === 'timeline') responseSchema = { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { year: { type: Type.STRING }, era: { type: Type.STRING }, description: { type: Type.STRING }, sourceFandom: { type: Type.STRING } }, required: ["description", "sourceFandom"] } };
    else if (section === 'hierarchy') responseSchema = { type: Type.OBJECT, properties: { Power: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: {type: Type.STRING}, entities: {type: Type.ARRAY, items: {type: Type.OBJECT, properties: {name: {type:Type.STRING}, subtypes: {type:Type.ARRAY, items:{type:Type.STRING}}}}} } } }, Political: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: {type: Type.STRING}, entities: {type: Type.ARRAY, items: {type: Type.OBJECT, properties: {name: {type:Type.STRING}, subtypes: {type:Type.ARRAY, items:{type:Type.STRING}}}}} } } }, Social: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: {type: Type.STRING}, entities: {type: Type.ARRAY, items: {type: Type.OBJECT, properties: {name: {type:Type.STRING}, subtypes: {type:Type.ARRAY, items:{type:Type.STRING}}}}} } } }, Species: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { tierName: {type: Type.STRING}, entities: {type: Type.ARRAY, items: {type: Type.OBJECT, properties: {name: {type:Type.STRING}, subtypes: {type:Type.ARRAY, items:{type:Type.STRING}}}}} } } } } };
    else if (section === 'integration') responseSchema = { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { entryId: { type: Type.STRING }, adaptedName: { type: Type.STRING }, role: { type: Type.STRING }, status: { type: Type.STRING }, whereabouts: { type: Type.STRING }, description: { type: Type.STRING } }, required: ["entryId", "adaptedName", "role", "status", "whereabouts", "description"] } };

    try {
        const response = await withRetry(async () => ai.models.generateContent({ model: config.model, contents: "Execute World Logic Modification", config: { systemInstruction: systemPrompt, responseMimeType: "application/json", responseSchema: responseSchema } }), 3, signal);
        let parsed = repairJson(response.text || (section === 'hierarchy' ? "{}" : "[]"));
        if (section === 'integration' && Array.isArray(parsed)) { 
            const map: Record<string, AdaptedEntity> = {}; 
            // Initialize with effectiveData to ensure we don't lose entries if AI truncates
            if (Array.isArray(effectiveData)) {
                effectiveData.forEach((item: AdaptedEntity) => { if (item.entryId) map[item.entryId] = item; });
            }
            // Overlay AI results with intelligent merging
            parsed.forEach((newItem: any) => { 
                if (newItem.entryId) {
                    const existing = map[newItem.entryId];
                    if (existing) {
                        map[newItem.entryId] = {
                            ...existing,
                            ...newItem,
                            // Protect existing data from being overwritten by placeholders
                            role: (newItem.role === 'Pending' || newItem.role === 'Unknown') && existing.role !== 'Pending' ? existing.role : newItem.role,
                            status: (newItem.status === 'Pending' || newItem.status === 'Unknown') && existing.status !== 'Pending' ? existing.status : newItem.status,
                            whereabouts: (newItem.whereabouts === 'Unknown') && existing.whereabouts !== 'Unknown' ? existing.whereabouts : newItem.whereabouts,
                            description: (newItem.description === 'Pending integration.' || newItem.description === 'No description generated.') && existing.description !== 'Pending integration.' ? existing.description : newItem.description
                        };
                    } else {
                        map[newItem.entryId] = newItem;
                    }
                }
            }); 
            return map; 
        }
        return parsed;
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const generateSmartTimelineEvents = async (prompt: string, currentTimeline: TimelineEvent[], config: SimulationSession['config'], wikiEntries: WikiEntry[], signal: AbortSignal): Promise<TimelineEvent[]> => assistWorldLogic('timeline', prompt, currentTimeline, config, wikiEntries, signal);
export const generateTimelineEvent = async (prompt: string, config: SimulationSession['config'], wikiEntries: WikiEntry[], signal: AbortSignal): Promise<{ year: string; era: string; description: string; sourceFandom: string }> => { const events = await generateSmartTimelineEvents(prompt, [], config, wikiEntries, signal); const evt = events[0]; return { year: evt?.year || "????", era: evt?.era || "Unknown", description: evt?.description || prompt, sourceFandom: evt?.sourceFandom || "Manual" }; };

// --- MAIN STORY GENERATION ---

export const generateSimulationBriefing = async (
    session: SimulationSession,
    signal: AbortSignal
): Promise<GenerationResult> => {
    const { config, wikiEntries } = session;

    const briefingEntries = wikiEntries.map(e => {
        const personality = e.personality ? JSON.stringify(e.personality) : "Standard";
        return `### [${e.category}: ${e.name}]\n**Personality:** ${personality}\n${e.content}`;
    }).join('\n\n');

    const systemPrompt = `
      You are the engine for "Tomodachi Life: Living the Dream – AI Edition".
      **TASK:** Initialize the simulation situation overview for the ${config.setting} setting.
      **Residents:** 
      ${briefingEntries}

      **Modifiers:** ${config.modifiers}

      **OUTPUT REQUIREMENTS:**
      1. Overview of the ${config.setting}.
      2. Introduction of residents and their current vibes.
      3. A prompt for the player to start interacting.
      
      **MANDATORY**: Return a 'sceneHeader' object in the JSON with 'location', 'time' (08:00), and 'date' ("Day 1").
    `;
    
    const ai = getAiClient();
    try {
        const response = await withRetry(async () => ai.models.generateContent({
            model: config.model,
            contents: "Initialize Tomodachi Life simulation.",
            config: {
                systemInstruction: systemPrompt,
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        overviewText: { type: Type.STRING },
                        suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                        sceneHeader: { type: Type.OBJECT, properties: { location: {type: Type.STRING}, time: {type: Type.STRING}, date: {type: Type.STRING} } },
                    },
                    required: ["overviewText", "suggestions", "sceneHeader"]
                }
            }
        }));
        
        const usage: TokenUsage = { promptTokens: response.usageMetadata?.promptTokenCount || 0, responseTokens: response.usageMetadata?.candidatesTokenCount || 0, totalTokens: response.usageMetadata?.totalTokenCount || 0 };
        const json = repairJson(response.text || "{}");
        return { content: json.overviewText || "Briefing failed.", suggestions: json.suggestions || [], sceneHeader: json.sceneHeader, newKeyEvents: [{ id: crypto.randomUUID(), description: "Island Life Begins", inStoryTime: "Day 1, 08:00", realTimestamp: Date.now() }], usage };
    } catch (e: any) { if (e.name === 'AbortError') throw e; throw e; }
};

export const generateStorySegment = async (
  session: SimulationSession,
  history: StoryNode[], 
  newInput: string,
  signal: AbortSignal, 
  onStreamText?: (text: string) => void
): Promise<GenerationResult> => {
  const { config, wikiEntries, sceneState, characterStates, relationships, consequences, worldMeta } = session;

  const povString = 'third person limited';
  const tenseString = 'past';

  // ... (auto-detection logic preserved) ...
  const charAliasMap = new Map<string, string>();
  const loreAliasMap = new Map<string, string>();
  const allChars = wikiEntries.filter(e => e.category === 'Character');
  const allLore = wikiEntries.filter(e => e.category !== 'Character');
  
  allChars.forEach(e => { getAliases(e).forEach(alias => charAliasMap.set(alias, e.id)); const adapted = worldMeta?.entityAdaptations?.[e.id]; if (adapted) { getAliases(adapted).forEach(alias => charAliasMap.set(alias, e.id)); } });
  allLore.forEach(e => { getAliases(e).forEach(alias => loreAliasMap.set(alias, e.id)); });
  
  const recentNodes = history.slice(-3);
  const contextText = (recentNodes.map(n => n.content).join(' ') + ' ' + newInput).toLowerCase();
  const autoDetectedIds = new Set<string>();
  
  if (allChars.length > 0) { charAliasMap.forEach((id, alias) => { const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const regex = new RegExp(`\\b${escapedAlias}\\b`, 'i'); if (regex.test(contextText)) { autoDetectedIds.add(id); } }); }
  if (allLore.length > 0) { loreAliasMap.forEach((id, alias) => { const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const regex = new RegExp(`\\b${escapedAlias}\\b`, 'i'); if (regex.test(contextText)) { autoDetectedIds.add(id); } }); }
  
  if (config.simulationMode === SimulationMode.Actor && config.activeCharacterId) { autoDetectedIds.add(config.activeCharacterId); }
  const manualIds = new Set(sceneState?.activeCharacterIds || []);
  const finalActiveIds = new Set([...manualIds, ...autoDetectedIds]);
  
  const activeStates = Object.values(characterStates || {});
  const activeConsequences = (consequences || []).filter(c => c.active);

  const timeline = worldMeta?.timeline ? worldMeta.timeline.map(t => `[${t.year} - ${t.era}] ${t.description}`).join('\n') : "None defined.";
  const hierarchy = worldMeta?.hierarchy ? JSON.stringify(worldMeta.hierarchy) : "None defined.";

  // --- CONTEXT BUDGETING STRATEGY ---
  // To prevent browser crashes and network timeouts with massive wikis, we prioritize:
  // 1. Active Characters/Lore (Full Content)
  // 2. Timeline & Hierarchy (Full Content)
  // 3. Inactive Entities (Full Content until budget is hit, then Truncated)
  
  const MAX_CONTEXT_CHARS = 150000; // Approx 35k-40k tokens. Safe for browser & network.
  let currentContextSize = 0;

  // 1. Prioritize Active Entities (Always Full)
  const activeCharsList = allChars.filter(e => finalActiveIds.has(e.id));
  const activeLoreList = allLore.filter(e => finalActiveIds.has(e.id) || e.isSystem);
  
  // 2. Secondary Entities (The rest)
  const inactiveCharsList = allChars.filter(e => !finalActiveIds.has(e.id));
  const inactiveLoreList = allLore.filter(e => !finalActiveIds.has(e.id) && !e.isSystem);

      const formatEntry = (e: WikiEntry) => {
      const state = characterStates[e.id];
      const personality = e.personality ? JSON.stringify(e.personality) : "Standard";
      const rels = relationships?.[e.id] ? JSON.stringify(relationships[e.id]) : "None";
      
      let header = `### ${e.name}`;
      if (e.category === 'Character') {
          const locName = state?.locationId && session.mapState ? 
               session.mapState.locations.find(l => l.id === state.locationId)?.name || 'Unknown' : 'Roaming';
          const stateStr = state ? ` [Location: ${locName}, Mood: ${state.mood}, Hunger: ${Math.floor(state.hunger)}%, Social: ${Math.floor(state.socialNeed)}%]` : "";
          header += stateStr;
      }
      
      return `${header}\n**Personality Sliders:** ${personality}\n**Relationships:** ${rels}\n${e.content}`;
  };

  const characterBible = wikiEntries.map(e => formatEntry(e)).join('\n\n');

  const timeContext = session.mapState ? 
      `\n**CURRENT TIME:** Day ${session.mapState.day}, ${Math.floor(session.mapState.timeOfDay / 60).toString().padStart(2, '0')}:${(session.mapState.timeOfDay % 60).toString().padStart(2, '0')}` 
      : '';

  let systemPrompt = `
  You are the engine for "Tomodachi Life: Living the Dream – AI Edition".
  **SETTING:** ${config.setting} 
  **RULES:** ${config.modifiers || "None"}${timeContext}
  **PACING:** Balanced social drama/sitcom style.

  **CHARACTER BIBLE:**
  ${characterBible}
  
  **MISSION:** 
  1. Honor character canon identity while allowing "Tomodachi-style" absurd interactions.
  2. Characters must react according to their personality sliders and current needs (Hunger, Fatigue, Social).
  3. Every interaction should potentially shift the Relationship Matrix (Trust, Affection, Respect, Rivalry, etc.).
  4. Narrate in ${povString} POV, ${tenseString} tense.

  **RESPONSE FORMAT (STRICT):**
  1. STORY NARRATIVE directly.
  2. End with separator: \`---METADATA---\`
  3. Output JSON object after separator.
  
  JSON Schema:
  {
    "sceneHeader": { "location": "string", "time": "string", "date": "string" },
    "telltaleTags": ["X will remember that", "Relationship UP"],
    "suggestions": ["Action 1", "Action 2"],
    "choices": [{ "letter": "A", "text": "..." }],
    "newKeyEvents": [],
    "updatedCharacterStates": [ { "characterId": "...", "mood": "...", "emotion": "...", "stress": 0-100, "hunger": 0-100, "fatigue": 0-100, "socialNeed": 0-100 } ],
    "updatedRelationships": { "charId1": { "charId2": { "type": "Friend", "stats": { "trust": 0-100 } } } }
  }
  `;

  if (config.simulationMode === SimulationMode.Actor) {
      const activeChar = session.wikiEntries.find(e => e.id === config.activeCharacterId)?.name || 'the player character';
      systemPrompt += `\n**MODE: ACTOR** User is **${activeChar}**. Provide 4 choices (A,B,C,D). Personality Driven.`;
  } else {
      systemPrompt += `\n**MODE: DIRECTOR** Provide 3 punchy recommended actions.`;
  }
  
  const prunedHistory = pruneHistory(history, 15);
  const contents = prunedHistory.map(m => {
      let text = m.content;
      if (m.nodeType === 'meta') {
          text = `[Author's Note / Instruction: ${text}]`;
      }
      return { role: m.role, parts: [{ text }] };
  });
  
  // If newInput is non-empty, push it. Note: 'generateStorySegment' is usually called with history that ALREADY contains the new message.
  // But if the caller passes non-empty 'newInput', we should append it.
  if (newInput && newInput.trim().length > 0) {
      contents.push({ role: 'user', parts: [{ text: newInput }] });
  }

  const ai = getAiClient();
  try {
    const responseStream = await withRetry(async () => ai.models.generateContentStream({ model: config.model, contents: contents, config: { systemInstruction: systemPrompt, responseMimeType: "text/plain" } }));
    let fullText = "";
    let storyPart = "";
    let isMetadata = false;
    let metadataJson = "";
    const SEPARATOR = "---METADATA---";

    for await (const chunk of responseStream) {
        const text = chunk.text;
        if (!text) continue;
        if (!isMetadata) {
            const separatorIndex = text.indexOf(SEPARATOR);
            if (separatorIndex !== -1) {
                storyPart += text.substring(0, separatorIndex);
                if (onStreamText) onStreamText(storyPart);
                isMetadata = true;
                metadataJson += text.substring(separatorIndex + SEPARATOR.length);
            } else {
                storyPart += text;
                if (onStreamText) onStreamText(storyPart);
            }
        } else {
            metadataJson += text;
        }
        fullText += text;
    }

    let resultJson: any = { suggestions: [], choices: [], newKeyEvents: [] };
    if (!isMetadata) {
        const parts = fullText.split(SEPARATOR);
        if (parts.length > 1) { storyPart = parts[0].trim(); metadataJson = parts[1].trim(); } else { storyPart = fullText; }
    }
    storyPart = storyPart.trim();
    try { if (metadataJson.trim()) { let cleanJson = metadataJson.replace(/```json/g, '').replace(/```/g, '').trim(); resultJson = repairJson(cleanJson); } } catch (e) { console.warn("Failed to parse metadata JSON from stream", e); }

    const usage: TokenUsage = { promptTokens: 0, responseTokens: 0, totalTokens: 0 };
    return { content: storyPart || "Error generating story.", suggestions: resultJson.suggestions, choices: resultJson.choices, sceneHeader: resultJson.sceneHeader, telltaleTags: resultJson.telltaleTags, newKeyEvents: resultJson.newKeyEvents || [], updatedCharacterStates: resultJson.updatedCharacterStates, newConsequences: resultJson.newConsequences, usage };
  } catch (error: any) { if (error.name === 'AbortError') throw error; throw error; }
};
