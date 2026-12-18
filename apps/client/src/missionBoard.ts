import { ALL_MISSIONS, getBreed, GENERATED_CATEGORY, MISSION_SPECS, type MissionCategory, type MissionDef } from '@dog/shared';

export interface MissionBoard {
  open(activeId: string | null, completed: Set<string>, breedId: string): void;
  close(): void;
  isOpen(): boolean;
}

const CLASSIC: Record<string, MissionCategory> = {
  mark_territory: 'Hydrants',
  greet_neighbors: 'Social',
  beg_treats: 'Social',
  tourist_photo: 'Social',
  talk_to_people: 'Social',
  mailman_showdown: 'Social',
  fountain_tour: 'Nature',
  roll_in_grass: 'Nature',
  park_race: 'Races',
  follow_thief: 'Tailing',
  fetch_stick: 'Deliveries',
  deliver_message: 'Deliveries',
  pack_leader_trial: 'Combat',
};
const categoryOf = (m: MissionDef): MissionCategory => GENERATED_CATEGORY[m.id] ?? CLASSIC[m.id] ?? 'Classic';
const CATEGORIES: MissionCategory[] = ['Breed', 'Hydrants', 'Explore', 'Social', 'Races', 'Deliveries', 'Tailing', 'Combat', 'Fitness', 'Nature'];
const diffColor = { easy: '#2f9e5b', medium: '#d88a1c', hard: '#c4443b' } as const;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Overlay listing every playable mission, filterable by category and text. */
export function initMissionBoard(onPick: (id: string) => void, onAbandon: () => void, onResume: () => void): MissionBoard {
  const root = document.createElement('div');
  root.id = 'board';
  document.body.appendChild(root);
  const list = ALL_MISSIONS.filter((m) => m.implemented && MISSION_SPECS[m.id]);
  let category: MissionCategory | 'All' = 'All';
  let query = '';
  let active: string | null = null;
  let done = new Set<string>();
  let breed = 'mutt';

  const board: MissionBoard = {
    open(activeId, completed, breedId) {
      breed = breedId;
      active = activeId;
      done = completed;
      root.innerHTML = `<div class="panel"><h2>Missions <small id="b-count"></small></h2>
        <p class="sub">Missions start on their own; pick one here, or press N in game to skip. Missions tagged Breed are only for your breed. Gold markers show on the map and in the world. ✓ = completed this session.</p>
        <div class="filters"><input id="b-q" type="search" placeholder="Search missions..." />
          <div class="tabs" id="b-tabs"></div></div>
        <div class="list" id="b-list"></div>
        <div class="actions"><button id="b-abandon">Skip current (N)</button><button id="b-close" class="primary">Close (M)</button></div></div>`;
      root.classList.add('open');
      const tabs = root.querySelector('#b-tabs')!;
      for (const c of ['All', ...CATEGORIES] as const) {
        const b = document.createElement('button');
        b.textContent = c;
        b.className = c === category ? 'tab on' : 'tab';
        b.onclick = () => {
          category = c;
          tabs.querySelectorAll('button').forEach((x) => (x.className = x.textContent === c ? 'tab on' : 'tab'));
          render();
        };
        tabs.appendChild(b);
      }
      const q = root.querySelector<HTMLInputElement>('#b-q')!;
      q.value = query;
      q.oninput = () => {
        query = q.value.toLowerCase();
        render();
      };
      q.addEventListener('keydown', (e) => e.stopPropagation());
      root.querySelector('#b-abandon')!.addEventListener('click', () => {
        onAbandon();
        board.close();
        onResume();
      });
      root.querySelector('#b-close')!.addEventListener('click', () => {
        board.close();
        onResume();
      });
      render();
    },
    close() {
      root.classList.remove('open');
    },
    isOpen: () => root.classList.contains('open'),
  };

  function render() {
    const rows = list
      .filter((m) => (!m.breed || m.breed === breed) && (category === 'All' || categoryOf(m) === category) && (!query || (m.name + ' ' + m.description).toLowerCase().includes(query)))
      .sort((a, b) => a.xp - b.xp);
    root.querySelector('#b-count')!.textContent = `(${rows.length}/${list.length}, ${[...done].length} done)`;
    const el = root.querySelector('#b-list')!;
    el.innerHTML = rows
      .map(
        (m) => `<div class="m ${m.id === active ? 'active' : ''} ${done.has(m.id) ? 'done' : ''}">
          <div class="top"><b>${done.has(m.id) ? '✓ ' : ''}${esc(m.name)}</b><span class="d" style="background:${diffColor[m.difficulty]}">${m.difficulty}</span><span class="cat">${m.breed ? `${getBreed(m.breed).name} special` : categoryOf(m)}</span><span class="xp">+${m.xp} XP</span></div>
          <div class="desc">${esc(MISSION_SPECS[m.id].text)}</div>
          <button data-id="${m.id}">${m.id === active ? 'Restart' : 'Start'}</button>
        </div>`,
      )
      .join('');
    el.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) =>
      b.addEventListener('click', () => {
        onPick(b.dataset.id!);
        board.close();
        onResume();
      }),
    );
  }
  return board;
}
