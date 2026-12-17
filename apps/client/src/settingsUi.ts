import { DEFAULTS, changed, resetSettings, settings, type Settings } from './settings';

type Row =
  | { kind: 'select'; key: keyof Settings; label: string; options: [string, string][]; hint?: string }
  | { kind: 'range'; key: keyof Settings; label: string; min: number; max: number; step: number; fmt?: (v: number) => string; hint?: string }
  | { kind: 'check'; key: keyof Settings; label: string; hint?: string }
  | { kind: 'text'; key: keyof Settings; label: string; hint?: string };

const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: 'Camera & controls',
    rows: [
      {
        kind: 'select',
        key: 'cameraMode',
        label: 'View',
        options: [['follow', 'Behind the dog, looking ahead'], ['front', 'In front of the dog (see its face)']],
        hint: 'Press C in game to switch.',
      },
      { kind: 'range', key: 'camDistance', label: 'Camera distance', min: 1.5, max: 7, step: 0.1, fmt: (v) => `${v.toFixed(1)} m` },
      { kind: 'range', key: 'camHeight', label: 'Camera height', min: 0.05, max: 1.0, step: 0.05, fmt: (v) => v.toFixed(2) },
      { kind: 'range', key: 'fov', label: 'Field of view', min: 50, max: 95, step: 1, fmt: (v) => `${v}°` },
      { kind: 'range', key: 'turnRate', label: 'Keyboard turn speed', min: 1.2, max: 4.5, step: 0.1, fmt: (v) => `${v.toFixed(1)}` },
    ],
  },
  {
    title: 'Graphics',
    rows: [
      {
        kind: 'select',
        key: 'quality',
        label: 'Quality',
        options: [['low', 'Low (fastest)'], ['medium', 'Medium'], ['high', 'High (sharpest)']],
        hint: 'Lower this if the game stutters.',
      },
      { kind: 'check', key: 'autoQuality', label: 'Auto-lower quality when laggy' },
      { kind: 'check', key: 'shadows', label: 'Shadows' },
      { kind: 'check', key: 'nameTags', label: 'Show name tags' },
      { kind: 'check', key: 'showFps', label: 'Show FPS counter' },
    ],
  },
  {
    title: 'Game',
    rows: [
      { kind: 'text', key: 'dogName', label: 'Your name', hint: 'Applies the next time you load the game.' },
      { kind: 'check', key: 'minimap', label: 'Show minimap' },
      { kind: 'check', key: 'minimapRotate', label: 'Minimap rotates with your heading', hint: 'Off = north is always up.' },
      { kind: 'check', key: 'showHelp', label: 'Show controls bar' },
    ],
  },
];

export interface SettingsUi {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

/** Builds the settings panel. `onResume` runs when the player closes it (used to re-capture the mouse). */
export function initSettingsUi(onResume: () => void): SettingsUi {
  const root = document.createElement('div');
  root.id = 'settings';
  root.innerHTML = '<div class="panel"><h2>Settings</h2><div class="body"></div><div class="actions"><button id="set-reset">Reset to defaults</button><button id="set-resume" class="primary">Close</button></div></div>';
  document.body.appendChild(root);
  const body = root.querySelector('.body')!;
  const refreshers: (() => void)[] = [];

  for (const section of SECTIONS) {
    const h = document.createElement('h3');
    h.textContent = section.title;
    body.appendChild(h);
    for (const row of section.rows) {
      const wrap = document.createElement('label');
      wrap.className = 'row';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = row.label;
      wrap.appendChild(name);
      const key = row.key as string;
      const s = settings as unknown as Record<string, unknown>;
      let refresh = () => {};

      if (row.kind === 'select') {
        const el = document.createElement('select');
        for (const [v, t] of row.options) el.add(new Option(t, v));
        el.onchange = () => {
          s[key] = el.value;
          changed();
        };
        refresh = () => (el.value = String(s[key]));
        wrap.appendChild(el);
      } else if (row.kind === 'range') {
        const el = document.createElement('input');
        el.type = 'range';
        el.min = String(row.min);
        el.max = String(row.max);
        el.step = String(row.step);
        const val = document.createElement('span');
        val.className = 'val';
        const fmt = row.fmt ?? String;
        el.oninput = () => {
          s[key] = Number(el.value);
          val.textContent = fmt(Number(el.value));
          changed();
        };
        refresh = () => {
          el.value = String(s[key]);
          val.textContent = fmt(Number(s[key]));
        };
        wrap.append(el, val);
      } else if (row.kind === 'check') {
        const el = document.createElement('input');
        el.type = 'checkbox';
        el.onchange = () => {
          s[key] = el.checked;
          changed();
        };
        refresh = () => (el.checked = !!s[key]);
        wrap.appendChild(el);
      } else {
        const el = document.createElement('input');
        el.type = 'text';
        el.maxLength = 16;
        el.placeholder = 'Mutt-1234';
        el.onchange = () => {
          s[key] = el.value.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 16);
          el.value = String(s[key]);
          changed();
        };
        refresh = () => (el.value = String(s[key] ?? ''));
        wrap.appendChild(el);
      }
      if (row.hint) {
        const hint = document.createElement('small');
        hint.textContent = row.hint;
        wrap.appendChild(hint);
      }
      body.appendChild(wrap);
      refreshers.push(refresh);
    }
  }

  const ui: SettingsUi = {
    open() {
      refreshers.forEach((r) => r());
      root.classList.add('open');
    },
    close() {
      root.classList.remove('open');
    },
    isOpen: () => root.classList.contains('open'),
  };
  root.querySelector('#set-resume')!.addEventListener('click', () => {
    ui.close();
    onResume();
  });
  root.querySelector('#set-reset')!.addEventListener('click', () => {
    resetSettings();
    refreshers.forEach((r) => r());
  });
  void DEFAULTS;
  return ui;
}
