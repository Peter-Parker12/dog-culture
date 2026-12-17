/** Player settings, saved in localStorage. `settings` is a live object: read it every frame. */

export type CameraMode = 'follow' | 'front';
export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  cameraMode: CameraMode;
  camDistance: number;
  /** Camera pitch in radians above the dog (mouse Y also adjusts this). */
  camHeight: number;
  fov: number;
  sensitivity: number;
  invertY: boolean;
  /** Keyboard steering speed, rad/s. */
  turnRate: number;
  shadows: boolean;
  quality: Quality;
  nameTags: boolean;
  showFps: boolean;
  showHelp: boolean;
  minimap: boolean;
  /** Minimap rotates so the dog's heading is always up. */
  minimapRotate: boolean;
  dogName: string;
}

export const DEFAULTS: Settings = {
  cameraMode: 'follow',
  camDistance: 3.2,
  camHeight: 0.22,
  fov: 68,
  sensitivity: 1,
  invertY: false,
  turnRate: 2.6,
  shadows: true,
  quality: 'high',
  nameTags: true,
  showFps: false,
  showHelp: true,
  minimap: true,
  minimapRotate: true,
  dogName: '',
};

const KEY = 'dogCultureSettings.v1';

function load(): Settings {
  let stored: Partial<Settings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    stored = {};
  }
  const s = { ...DEFAULTS, ...stored };
  if (!s.dogName) s.dogName = localStorage.getItem('dogName') ?? '';
  // Clamp anything that could have been hand-edited.
  s.camDistance = Math.min(7, Math.max(1.5, Number(s.camDistance) || DEFAULTS.camDistance));
  s.camHeight = Math.min(1.05, Math.max(-0.2, Number(s.camHeight) || DEFAULTS.camHeight));
  s.fov = Math.min(95, Math.max(50, Number(s.fov) || DEFAULTS.fov));
  s.sensitivity = Math.min(3, Math.max(0.2, Number(s.sensitivity) || 1));
  s.turnRate = Math.min(4.5, Math.max(1.2, Number(s.turnRate) || DEFAULTS.turnRate));
  if (s.cameraMode !== 'follow' && s.cameraMode !== 'front') s.cameraMode = 'follow';
  if (!['low', 'medium', 'high'].includes(s.quality)) s.quality = 'high';
  return s;
}

export const settings: Settings = load();

const listeners = new Set<() => void>();
export const onSettingsChange = (cb: () => void) => void listeners.add(cb);

export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    if (settings.dogName) localStorage.setItem('dogName', settings.dogName);
  } catch {
    /* storage full or blocked: settings just won't persist */
  }
}

export function changed() {
  saveSettings();
  listeners.forEach((cb) => cb());
}

export function resetSettings() {
  const name = settings.dogName;
  Object.assign(settings, DEFAULTS, { dogName: name });
  changed();
}
