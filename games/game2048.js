import { ICON } from '../icons.js';

const isTyping = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
const SAVE_KEY = 'mg-save-2048';
const ANIM = 120; // 滑动动画时长 ms
const VEC = { 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] }; // 左 下 右 上

export function create2048() {
    let tiles = [], score = 0, best = 0, won = false, over = false, nextId = 1;
    let root, emit, layer, scoreEl, bestEl, active = false, animating = false, queued = null;
    const els = new Map(); // id -> DOM

    const at = () => { const g = [...Array(4)].map(() => Array(4).fill(null)); tiles.forEach(t => (g[t.r][t.c] = t)); return g; };
    const values = () => { const g = at(); return g.map(r => r.map(t => (t ? t.v : 0))); };
    const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ grid: values(), score, best, won, over })); } catch { } };

    function spawn() {
        const g = at(), e = [];
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!g[r][c]) e.push([r, c]);
        if (!e.length) return;
        const [r, c] = e[(Math.random() * e.length) | 0];
        tiles.push({ id: nextId++, v: Math.random() < 0.9 ? 2 : 4, r, c, isNew: true });
    }
    function canMove() {
        const g = values();
        return g.some((row, r) => row.some((v, c) => !v || v === row[c + 1] || v === g[r + 1]?.[c]));
    }

    function move(dir) {
        if (over) return;
        if (animating) { queued = dir; return; } // 动画中先记下，结束后立即执行
        const [dr, dc] = VEC[dir];
        const g = at();
        const order = [0, 1, 2, 3];
        const rows = dr === 1 ? [...order].reverse() : order;
        const cols = dc === 1 ? [...order].reverse() : order;
        let moved = false;
        const dying = [];
        tiles.forEach(t => { t.merged = false; t.isNew = false; });

        for (const r of rows) for (const c of cols) {
            const t = g[r][c]; if (!t) continue;
            let nr = r, nc = c;
            while (true) {
                const tr = nr + dr, tc = nc + dc;
                if (tr < 0 || tr > 3 || tc < 0 || tc > 3) break;
                const o = g[tr][tc];
                if (!o) { nr = tr; nc = tc; continue; }
                if (o.v === t.v && !o.merged) { // 合并
                    g[r][c] = null;
                    o.v *= 2; o.merged = true; score += o.v;
                    t.r = tr; t.c = tc; dying.push(t);
                    moved = true;
                }
                break;
            }
            if (dying.includes(t)) continue;
            if (nr !== r || nc !== c) { g[r][c] = null; g[nr][nc] = t; t.r = nr; t.c = nc; moved = true; }
        }
        if (!moved) return;

        animating = true;
        // 第一帧：只移动位置，合并块数字先不变
        dying.forEach(t => (t.dying = true));
        render(true);
        setTimeout(() => {
            tiles = tiles.filter(t => !t.dying);
            spawn();
            const max = Math.max(...tiles.map(t => t.v));
            let ev = 'move', detail = '';
            if (max >= 2048 && !won) { won = true; ev = 'win'; detail = `合成了${max}，分数${score}`; }
            else if (!canMove()) { over = true; ev = 'lose'; detail = `最大方块${max}，分数${score}`; }
            else if (max > best && max >= 128) { best = max; ev = 'milestone'; detail = `第一次合成${max}`; }
            render(false);
            animating = false;
            requestAnimationFrame(save);
            emit(ev, detail);
            if (queued !== null) { const d = queued; queued = null; move(d); }
        }, ANIM);
    }

    function render(sliding) {
        const alive = new Set(tiles.map(t => t.id));
        for (const [id, el] of els) if (!alive.has(id)) { el.remove(); els.delete(id); }
        for (const t of tiles) {
            let el = els.get(t.id);
            if (!el) { el = document.createElement('div'); layer.appendChild(el); els.set(t.id, el); }
            el.style.setProperty('--r', t.r); el.style.setProperty('--c', t.c);
            if (sliding && t.merged) continue; // 动画过程中先保留旧数字
            const v = t.v;
            el.className = `mg-tile v${v > 2048 ? 'big' : v}${t.isNew ? ' new' : ''}${t.merged && !sliding ? ' merged' : ''}${t.dying ? ' dying' : ''}`;
            el.textContent = v;
        }
        scoreEl.textContent = score;
        bestEl.textContent = Math.max(...tiles.map(t => t.v), 0);
        root.querySelector('.mg-over').classList.toggle('show', over);
    }

    function load(grid) {
        tiles = []; els.forEach(e => e.remove()); els.clear();
        grid.forEach((row, r) => row.forEach((v, c) => v && tiles.push({ id: nextId++, v, r, c })));
    }

    function newGame() {
        load([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
        score = 0; best = 0; won = false; over = false;
        spawn(); spawn(); render(false); save();
        emit('start');
    }

    function build() {
        root.innerHTML = `
          <div class="mg-stats">
            <div class="mg-stat"><small>分数</small><b class="mg-s">0</b></div>
            <div class="mg-stat"><small>最大</small><b class="mg-b">0</b></div>
            <button class="mg-icon-btn mg-restart" title="重开">${ICON.restart}</button>
          </div>
          <div class="mg-2048">
            <div class="mg-2048-bg">${'<i></i>'.repeat(16)}</div>
            <div class="mg-2048-layer"></div>
            <div class="mg-over"><b>没有可以移动的了</b><button class="mg-btn primary mg-again">再来一局</button></div>
          </div>
          <div class="mg-tip">滑动棋盘 · 进度自动保存</div>`;
        layer = root.querySelector('.mg-2048-layer');
        scoreEl = root.querySelector('.mg-s');
        bestEl = root.querySelector('.mg-b');
        root.querySelector('.mg-restart').onclick = () => { if (over || confirm('放弃这局重新开始？')) newGame(); };
        root.querySelector('.mg-again').onclick = newGame;

        const board = root.querySelector('.mg-2048');
        let sx, sy;
        board.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
        board.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
        board.addEventListener('touchend', e => {
            const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 25) return;
            move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 0) : (dy > 0 ? 1 : 3));
        }, { passive: true });
    }

    const keyHandler = e => {
        if (!active || isTyping()) return;
        const d = { ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2, ArrowUp: 3 }[e.key];
        if (d !== undefined) { e.preventDefault(); move(d); }
    };

    return {
        name: '2048',
        mount(container, emitFn) {
            root = container; emit = emitFn; active = true;
            build();
            document.addEventListener('keydown', keyHandler);
            try {
                const s = JSON.parse(localStorage.getItem(SAVE_KEY));
                if (s?.grid && !s.over) { load(s.grid); ({ score, best, won } = s); over = false; render(false); emit('resume'); return; }
            } catch { }
            newGame();
        },
        isOver() { return over; },
        pause() { active = false; },
        resume() { active = true; emit('resume'); },
        describe: () => '4x4棋盘(.为空):\n' + values().map(r => r.map(v => String(v || '.').padStart(5)).join('')).join('\n') + `\n分数:${score}`,
        destroy() { active = false; document.removeEventListener('keydown', keyHandler); },
    };
}

export const has2048Save = () => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return !!(s?.grid && !s.over); } catch { return false; } };