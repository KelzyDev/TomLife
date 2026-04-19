import { WikiEntry, SimulationConfig, SimulationMode, SettingTemplate } from '../types';

export const LOCAL_STORAGE_KEY = 'ao3_sim_sessions';
export const LIBRARY_STORAGE_KEY = 'ao3_sim_library';
export const DRAFT_AUTOSAVE_KEY = 'ao3_sim_autosave_draft';
export const SETTINGS_KEY = 'ao3_sim_settings';
export const DISCLAIMER_KEY = 'ao3_sim_disclaimer_accepted';

export const DEFAULT_SYSTEM_ENTRIES: WikiEntry[] = [
  {
    id: 'sys_human',
    name: 'Humans',
    category: 'Species',
    fandom: 'General',
    content: 'Baseline humanity. Non-anomalous, versatile, and widespread. Subject to the laws of physics unless modified by other lore.',
    isSystem: true
  },
  {
    id: 'sys_animal',
    name: 'Baseline Animals',
    category: 'Species',
    fandom: 'General',
    content: 'Standard Earth flora and fauna (dogs, cats, birds, etc.).',
    isSystem: true
  },
  {
    id: 'sys_history',
    name: 'Human History',
    category: 'Lore',
    fandom: 'General',
    content: 'Standard Earth history up to the divergence point. Includes major real-world wars, technological advancements, and cultural shifts.',
    isSystem: true
  },
  {
    id: 'sys_religion',
    name: 'Mainstream Religions',
    category: 'Religion',
    fandom: 'General',
    content: 'Major real-world belief systems including Christianity, Islam, Judaism, Hinduism, Buddhism, etc. existing as they do in our reality.',
    isSystem: true
  },
  {
    id: 'sys_countries',
    name: 'Major Nations',
    category: 'Country',
    fandom: 'General',
    content: 'United Nations recognized countries (USA, China, Russia, EU nations, etc.) with standard real-world borders and governments unless overwritten.',
    isSystem: true
  }
];

export const INITIAL_DRAFT_CONFIG: SimulationConfig = {
  title: '',
  setting: SettingTemplate.Town,
  simulationMode: SimulationMode.Director,
  additionalTags: [],
  modifiers: '',
  model: 'gemini-3-flash-preview',
  activeCharacterId: undefined,
  roleAssignments: []
};
