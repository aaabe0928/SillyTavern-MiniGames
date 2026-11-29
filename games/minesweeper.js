import { ICON } from '../icons.js';

const SAVE_KEY = 'mg-save-mines';
const LEVELS = {
    easy: { name: '简单', w: 9, h: 9, m: 10 },
    medium: { name: '普通', w: 12, h: 12, m: 24 },
    hard: { name: '困难', w: 16, h: 16, m: 48 },
};
const LONG_PRESS = 380;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; };

export function createMines() {
    let st = null; // { level, w, h, m, mines, open, flag, over, won, boom, time }
    let root, emit, cells = [], active = false, timer = null, flagMode = false;
    let fresh = new Map(); // 本次新翻开的格子 -> 动画延迟层级

    const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch { } };
    const fmt = s => `${String((s / 60) | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const total = () => st.w * st.h;
    const xy = i => [i % st.w, (i / st.w) | 0];
    const nb = i => {
        const [x, y] = xy(i), r = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < st.w && ny < st.h) r.push(ny * st.w + nx);
        }
        return r;
    };
    const count = i => nb(i).filter(j => st.mines[j]).length;
    const opened = () => st.open.filter(Boolean).length;
    const flags = () => st.flag.filter(Boolean).length;
    const pos = i => { const [x, y] = xy(i); return `第${y + 1}行第${x + 1}列`; };

    function tick() {
        clearInterval(timer);
        timer = setInterval(() => {
            if (!active || st.over || !st.mines) return;
            st.time++;
            root.querySelector('.mg-ms-time').textContent = fmt(st.time);
            if (st.time % 10 === 0) save();
        }, 1000);
    }

    // 第一下之后才埋雷：第一格和周围一圈都安全
    function place(first) {
        const ban = new Set([first, ...nb(first)]);
        const pool = shuffle([...Array(total()).keys()].filter(j => !ban.has(j)));
        st.mines = Array(total()).fill(0);
        pool.slice(0, st.m).forEach(j => (st.mines[j] = 1));
    }

    // 广度优先翻开，记录层级用来做波纹动画
    function flood(start) {
        const q = [[start, 0]]; let n = 0;
        while (q.length) {
            const [i, d] = q.shift();
            if (st.open[i] || st.flag[i]) continue;
            st.open[i] = 1; n++;
            fresh.set(i, Math.min(d, 20));
            if (!count(i)) nb(i).forEach(j => { if (!st.open[j] && !st.flag[j]) q.push([j, d + 1]); });
        }
        return n;
    }

    function lose(i) {
        st.over = true; st.boom = i;
        render(); save();
        emit('lose', `在${pos(i)}踩到了雷，翻开了${opened()}格`);
    }

    function checkWin() {
        if (opened() !== total() - st.m) return false;
        st.over = st.won = true;
        st.mines.forEach((v, j) => { if (v) st.flag[j] = 1; });
        render(); save();
        emit('win', `${LEVELS[st.level].name}难度，用时${fmt(st.time)}`);
        return true;
    }

    function afterOpen(n, i) {
        if (checkWin()) return;
        render(); requestAnimationFrame(save);
        if (n >= 15) emit('milestone', `一下翻开了一大片（${n}格）`);
        else emit('move', `翻开了${pos(i)}`);
    }

    function openCell(i) {
        if (st.open[i] || st.flag[i]) return;
        if (!st.mines) { place(i); tick(); }
        if (st.mines[i]) return lose(i);
        afterOpen(flood(i), i);
    }

    // 点已翻开的数字：旗数够了就把周围一次翻开
    function chord(i) {
        const v = count(i); if (!v) return;
        const around = nb(i);
        if (around.filter(j => st.flag[j]).length !== v) return;
        const todo = around.filter(j => !st.open[j] && !st.flag[j]);
        if (!todo.length) return;
        const hit = todo.find(j => st.mines[j]);
        if (hit !== undefined) return lose(hit);
        let n = 0; todo.forEach(j => (n += flood(j)));
        afterOpen(n, i);
    }

    function toggleFlag(i) {
        if (st.over || st.open[i]) return;
        st.flag[i] = st.flag[i] ? 0 : 1;
        navigator.vibrate?.(15);
        render(); save();
    }

    function tap(i) {
        if (st.over) return;
        if (st.open[i]) return chord(i);
        if (flagMode) return toggleFlag(i);
        openCell(i);
    }

    function render() {
        const board = root.querySelector('.mg-ms-board');
        board.style.setProperty('--w', st.w);
        cells.forEach((el, i) => {
            let cls = 'mg-ms-cell', html = '';
            const mine = st.mines?.[i];
            if (st.open[i]) {
                const v = count(i);
                cls += ' open'; if (v) { cls += ' n' + v; html = String(v); }
                if (fresh.has(i)) { cls += ' pop'; el.style.setProperty('--d', fresh.get(i) * 22 + 'ms'); }
            } else if (st.over && !st.won && mine && !st.flag[i]) {
                cls += ' open mine'; html = ICON.bomb;
                if (i === st.boom) cls += ' boom';
            } else if (st.flag[i]) {
                cls += ' flag'; html = ICON.flag;
                if (st.over && !st.won && !mine) cls += ' wrongflag';
            }
            if (el.className !== cls) el.className = cls;
            if (el._h !== html) { el.innerHTML = html; el._h = html; }
        });
        fresh = new Map();
        root.querySelector('.mg-ms-left').textContent = Math.max(0, st.m - flags());
        root.querySelector('.mg-ms-level').textContent = LEVELS[st.level].name;
        root.querySelector('.mg-ms-time').textContent = fmt(st.time);
        root.querySelector('.mg-ms-flagbtn').classList.toggle('on', flagMode);
        const ov = root.querySelector('.mg-over');
        ov.classList.toggle('show', st.over);
        ov.querySelector('b').textContent = st.won ? `扫雷成功！用时 ${fmt(st.time)}` : '踩到雷了';
    }

    function buildBoard() {
        const board = root.querySelector('.mg-ms-board');
        board.querySelectorAll('.mg-ms-cell, .mg-ms-board > div:not(.mg-over)').forEach(e => e.remove());
        const ov = board.querySelector('.mg-over');
        cells = [...Array(total())].map((_, i) => {
            const el = document.createElement('div');
            el.className = 'mg-ms-cell';
            let t = null, long = false;
            el.addEventListener('pointerdown', () => {
                long = false; clearTimeout(t);
                t = setTimeout(() => { long = true; if (!st.open[i]) toggleFlag(i); }, LONG_PRESS);
            });
            const cancel = () => clearTimeout(t);
            el.addEventListener('pointerup', cancel);
            el.addEventListener('pointerleave', cancel);
            el.addEventListener('pointercancel', cancel);
            el.addEventListener('contextmenu', e => { e.preventDefault(); if (!long) toggleFlag(i); long = true; });
            el.addEventListener('click', () => { if (long) { long = false; return; } tap(i); });
            board.insertBefore(el, ov);
            return el;
        });
    }

    function newGame(level = st?.level || 'easy') {
        const L = LEVELS[level];
        st = { level, w: L.w, h: L.h, m: L.m, mines: null, open: Array(L.w * L.h).fill(0), flag: Array(L.w * L.h).fill(0), over: false, won: false, boom: -1, time: 0 };
        flagMode = false; fresh = new Map();
        buildBoard(); render(); save(); tick();
        emit('start', `${L.name}难度，${L.w}×${L.h}，${L.m}颗雷`);
    }

    function build() {
        root.innerHTML = `
          <div class="mg-stats">
            <button class="mg-stat mg-ms-levelbtn"><small>难度</small><b class="mg-ms-level"></b></button>
            <div class="mg-stat"><small>剩余雷</small><b class="mg-ms-left">0</b></div>
            <div class="mg-stat"><small>用时</small><b class="mg-ms-time">00:00</b></div>
            <button class="mg-icon-btn mg-restart" title="新的一局">${ICON.restart}</button>
          </div>
          <div class="mg-sd-levels">${Object.entries(LEVELS).map(([k, l]) => `<button class="mg-chip" data-lv="${k}">${l.name} ${l.w}×${l.h}</button>`).join('')}</div>
          <div class="mg-ms-board">
            <div class="mg-over"><b></b><div class="mg-over-levels">${Object.entries(LEVELS).map(([k, l]) => `<button class="mg-chip" data-again="${k}">${l.name}</button>`).join('')}</div></div>
          </div>
          <div class="mg-ms-tools">
            <button class="mg-tool mg-ms-flagbtn">${ICON.flag}<span>插旗模式</span></button>
          </div>
          <div class="mg-tip">点击翻开 · 长按插旗 · 点数字快速翻开周围</div>`;
        const lv = root.querySelector('.mg-sd-levels');
        const askLevel = () => lv.classList.toggle('show');
        root.querySelector('.mg-ms-levelbtn').onclick = askLevel;
        root.querySelector('.mg-restart').onclick = askLevel;
        root.querySelectorAll('[data-again]').forEach(b => (b.onclick = () => { lv.classList.remove('show'); newGame(b.dataset.again); }));
        root.querySelector('.mg-ms-flagbtn').onclick = () => { flagMode = !flagMode; render(); };
        lv.querySelectorAll('[data-lv]').forEach(b => (b.onclick = () => {
            if (!st.over && st.mines && !confirm('放弃这局开新的？')) return;
            lv.classList.remove('show'); newGame(b.dataset.lv);
        }));
    }

    const keyHandler = e => {
        if (!active || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
        if (e.key === 'f') { flagMode = !flagMode; render(); }
    };

    return {
        name: '扫雷',
        mount(container, emitFn) {
            root = container; emit = emitFn; active = true;
            build();
            document.addEventListener('keydown', keyHandler);
            try {
                const s = JSON.parse(localStorage.getItem(SAVE_KEY));
                if (s?.open && !s.over && LEVELS[s.level]) { st = s; buildBoard(); render(); tick(); emit('resume'); return; }
            } catch { }
            newGame('easy');
        },
        isOver() { return !!st?.over; },
        pause() { active = false; save(); },
        resume() { active = true; emit('resume'); },
        describe() {
            const rows = [...Array(st.h)].map((_, y) => [...Array(st.w)].map((_, x) => {
                const i = y * st.w + x;
                if (st.open[i]) return count(i) || '.';
                return st.flag[i] ? 'F' : '#';
            }).join(' '));
            return `${st.w}x${st.h}扫雷(#未翻开 F旗 .空白 数字=周围雷数)，${LEVELS[st.level].name}难度，共${st.m}颗雷:\n${rows.join('\n')}\n已翻开${opened()}/${total() - st.m}格，插旗${flags()}，用时${fmt(st.time)}`;
        },
        destroy() { active = false; clearInterval(timer); document.removeEventListener('keydown', keyHandler); },
    };
}

export const hasMinesSave = () => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return !!(s?.open && !s.over && s.mines); } catch { return false; } };
