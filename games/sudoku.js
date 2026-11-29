import { ICON } from '../icons.js';

const SAVE_KEY = 'mg-save-sudoku';
const LEVELS = { easy: { name: '简单', holes: 36 }, medium: { name: '普通', holes: 46 }, hard: { name: '困难', holes: 54 } };
const MAX_MISTAKES = 3;
const isTyping = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; };
const rowOf = i => (i / 9) | 0, colOf = i => i % 9, boxOf = i => ((rowOf(i) / 3) | 0) * 3 + ((colOf(i) / 3) | 0);
const PEERS = [...Array(81)].map((_, i) => [...Array(81).keys()].filter(j => j !== i && (rowOf(j) === rowOf(i) || colOf(j) === colOf(i) || boxOf(j) === boxOf(i))));
const ok = (g, i, v) => PEERS[i].every(j => g[j] !== v);

// 回溯求解，返回解的个数（最多数到 limit）
function solve(g, limit = 2) {
    const i = g.indexOf(0);
    if (i < 0) return 1;
    let n = 0;
    for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) {
        if (!ok(g, i, v)) continue;
        g[i] = v; n += solve(g, limit); g[i] = 0;
        if (n >= limit) break;
    }
    return n;
}
function fill(g) {
    const i = g.indexOf(0); if (i < 0) return true;
    for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) { if (ok(g, i, v)) { g[i] = v; if (fill(g)) return true; g[i] = 0; } }
    return false;
}
function generate(holes) {
    const sol = Array(81).fill(0); fill(sol);
    const puz = [...sol];
    let removed = 0;
    for (const i of shuffle([...Array(81).keys()])) {
        if (removed >= holes) break;
        const bak = puz[i]; puz[i] = 0;
        if (solve([...puz]) !== 1) puz[i] = bak; else removed++;
    }
    return { puz, sol };
}

export function createSudoku() {
    let st = null; // { puz, sol, cur, notes, level, mistakes, hints, over, won, time }
    let root, emit, cells = [], sel = -1, noteMode = false, active = false, undoStack = [], timer = null;

    const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch { } };
    const fmt = s => `${String((s / 60) | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const filled = () => st.cur.filter((v, i) => v && v === st.sol[i]).length;

    function tick() {
        clearInterval(timer);
        timer = setInterval(() => {
            if (!active || st.over) return;
            st.time++; root.querySelector('.mg-sd-time').textContent = fmt(st.time);
            if (st.time % 10 === 0) save();
        }, 1000);
    }

    function render() {
        const v0 = sel >= 0 ? st.cur[sel] : 0;
        cells.forEach((el, i) => {
            const v = st.cur[i], given = st.puz[i] !== 0;
            let cls = 'mg-sd-cell';
            if (given) cls += ' given';
            else if (v && v !== st.sol[i]) cls += ' wrong';
            else if (v) cls += ' user';
            if (sel >= 0) {
                if (i === sel) cls += ' sel';
                else if (PEERS[sel].includes(i)) cls += ' peer';
                if (v0 && v === v0 && i !== sel) cls += ' same';
            }
            if (el.className !== cls) el.className = cls;
            const html = v ? String(v) : st.notes[i].length
                ? `<div class="mg-sd-notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<i>${st.notes[i].includes(n) ? n : ''}</i>`).join('')}</div>` : '';
            if (el._h !== html) { el.innerHTML = html; el._h = html; }
        });
        // 数字键盘：用完的数字变灰
        root.querySelectorAll('.mg-sd-num').forEach(b => {
            const n = +b.dataset.n;
            const used = st.cur.filter((v, i) => v === n && v === st.sol[i]).length;
            b.classList.toggle('done', used >= 9);
            b.querySelector('small').textContent = 9 - used || '';
        });
        root.querySelector('.mg-sd-note').classList.toggle('on', noteMode);
        const hb = root.querySelector('.mg-sd-hint');
        hb.disabled = st.over || st.mistakes >= MAX_MISTAKES - 1;
        hb.classList.toggle('disabled', hb.disabled);
        root.querySelector('.mg-sd-lives').innerHTML =
            [...Array(MAX_MISTAKES)].map((_, k) => `<span class="${k < MAX_MISTAKES - st.mistakes ? '' : 'lost'}">${ICON.heart}</span>`).join('');
        root.querySelector('.mg-sd-level').textContent = LEVELS[st.level].name;
        root.querySelector('.mg-sd-time').textContent = fmt(st.time);
        const ov = root.querySelector('.mg-over');
        ov.classList.toggle('show', st.over);
        ov.querySelector('b').textContent = st.won ? `完成！用时 ${fmt(st.time)}` : '错误次数用完了';
    }

    function groupDone(i) {
        const done = [];
        const check = (f, name) => { const g = [...Array(81).keys()].filter(f); if (g.every(j => st.cur[j] === st.sol[j])) done.push(name); };
        check(j => rowOf(j) === rowOf(i), `第${rowOf(i) + 1}行`);
        check(j => colOf(j) === colOf(i), `第${colOf(i) + 1}列`);
        check(j => boxOf(j) === boxOf(i), `第${boxOf(i) + 1}宫`);
        return done;
    }

    function input(n) {
        if (st.over || sel < 0 || st.puz[sel]) return;
        if (st.cur[sel] && st.cur[sel] === st.sol[sel]) return; // 已填对不能改
        undoStack.push({ i: sel, v: st.cur[sel], notes: [...st.notes[sel]] });
        if (undoStack.length > 100) undoStack.shift();

        if (noteMode && n) {
            const ns = st.notes[sel];
            st.notes[sel] = ns.includes(n) ? ns.filter(x => x !== n) : [...ns, n].sort();
            st.cur[sel] = 0; render(); save(); return;
        }
        st.cur[sel] = n;
        st.notes[sel] = [];
        if (!n) { render(); save(); return; }

        let ev = 'move', detail = `在第${rowOf(sel) + 1}行第${colOf(sel) + 1}列填了${n}`;
        if (n !== st.sol[sel]) {
            st.mistakes++;
            ev = 'mistake'; detail += `，但填错了（已错${st.mistakes}次）`;
            if (st.mistakes >= MAX_MISTAKES) { st.over = true; ev = 'lose'; detail = '错了三次，游戏结束'; }
        } else {
            PEERS[sel].forEach(j => (st.notes[j] = st.notes[j].filter(x => x !== n))); // 自动清理笔记
            if (filled() === 81) { st.over = st.won = true; ev = 'win'; detail = `${LEVELS[st.level].name}难度，用时${fmt(st.time)}，错了${st.mistakes}次`; }
            else { const g = groupDone(sel); if (g.length) { ev = 'milestone'; detail = `填满了${g.join('、')}`; flash(sel); } }
        }
        render();
        requestAnimationFrame(save);
        emit(ev, detail);
    }

    function flash(i) {
        const g = groupDone(i);
        cells.forEach((el, j) => {
            if ((g.some(s => s.includes('行')) && rowOf(j) === rowOf(i)) || (g.some(s => s.includes('列')) && colOf(j) === colOf(i)) || (g.some(s => s.includes('宫')) && boxOf(j) === boxOf(i))) {
                el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
            }
        });
    }

    function hint() {
        if (st.over) return;
        let i = sel >= 0 && st.cur[sel] !== st.sol[sel] ? sel : -1;
        if (i < 0) { const empt = [...Array(81).keys()].filter(j => st.cur[j] !== st.sol[j]); i = empt[(Math.random() * empt.length) | 0]; }
        if (i === undefined) return;
        sel = i; st.hints++;
        st.mistakes++;
        st.cur[i] = st.sol[i]; st.notes[i] = [];
        if (st.mistakes >= MAX_MISTAKES) { st.over = true; st.won = false; render(); save(); emit('lose', '提示用光了机会'); return; }
        if (filled() === 81) { st.over = st.won = true; render(); save(); emit('win', `用了${st.hints}次提示完成`); return; }
        render(); save();
        emit('hint', `第${st.hints}次提示`);
    }

    function undo() {
        const u = undoStack.pop(); if (!u || st.over) return;
        st.cur[u.i] = u.v; st.notes[u.i] = u.notes; sel = u.i; render(); save();
    }

    function newGame(level = st?.level || 'easy') {
        const { puz, sol } = generate(LEVELS[level].holes);
        st = { puz, sol, cur: [...puz], notes: Array.from({ length: 81 }, () => []), level, mistakes: 0, hints: 0, over: false, won: false, time: 0 };
        sel = -1; undoStack = []; noteMode = false;
        render(); save(); tick();
        emit('start', `${LEVELS[level].name}难度`);
    }

    function build() {
        root.innerHTML = `
          <div class="mg-stats">
            <button class="mg-stat mg-sd-levelbtn"><small>难度</small><b class="mg-sd-level"></b></button>
            <div class="mg-stat"><small>用时</small><b class="mg-sd-time">00:00</b></div>
            <div class="mg-stat"><small>机会</small><b class="mg-sd-lives"></b></div>
            <button class="mg-icon-btn mg-restart" title="新的一局">${ICON.restart}</button>
          </div>
          <div class="mg-sd-levels">${Object.entries(LEVELS).map(([k, l]) => `<button class="mg-chip" data-lv="${k}">${l.name}</button>`).join('')}</div>
          <div class="mg-sd-board">${'<div></div>'.repeat(81)}
            <div class="mg-over"><b></b><div class="mg-over-levels">${Object.entries(LEVELS).map(([k, l]) => `<button class="mg-chip" data-again="${k}">${l.name}</button>`).join('')}</div></div>
          </div>
          <div class="mg-sd-tools">
            <button class="mg-tool mg-sd-undo">${ICON.undo}<span>撤销</span></button>
            <button class="mg-tool mg-sd-erase">${ICON.eraser}<span>擦除</span></button>
            <button class="mg-tool mg-sd-note">${ICON.pencil}<span>笔记</span></button>
            <button class="mg-tool mg-sd-hint">${ICON.bulb}<span>提示</span></button>
          </div>
          <div class="mg-sd-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="mg-sd-num" data-n="${n}">${n}<small></small></button>`).join('')}</div>`;
        cells = [...root.querySelectorAll('.mg-sd-board > div:not(.mg-over)')];
        cells.forEach((el, i) => (el.onclick = () => { sel = i; render(); }));
        root.querySelectorAll('.mg-sd-num').forEach(b => (b.onclick = () => input(+b.dataset.n)));
        root.querySelector('.mg-sd-erase').onclick = () => input(0);
        root.querySelector('.mg-sd-undo').onclick = undo;
        root.querySelector('.mg-sd-hint').onclick = hint;
        root.querySelector('.mg-sd-note').onclick = () => { noteMode = !noteMode; render(); };
        const lv = root.querySelector('.mg-sd-levels');
        const askLevel = () => lv.classList.toggle('show');
        root.querySelector('.mg-sd-levelbtn').onclick = askLevel;
        root.querySelector('.mg-restart').onclick = askLevel;
        root.querySelectorAll('[data-again]').forEach(b => (b.onclick = () => { lv.classList.remove('show'); newGame(b.dataset.again); }));
        lv.querySelectorAll('[data-lv]').forEach(b => (b.onclick = () => {
            if (!st.over && filled() > st.puz.filter(Boolean).length && !confirm('放弃这局开新的？')) return;
            lv.classList.remove('show'); newGame(b.dataset.lv);
        }));
    }

    const keyHandler = e => {
        if (!active || isTyping()) return;
        if (/^[1-9]$/.test(e.key)) input(+e.key);
        else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') input(0);
        else if (e.key === 'n') { noteMode = !noteMode; render(); }
        else if (e.key.startsWith('Arrow') && sel >= 0) {
            const d = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
            sel = (sel + d + 81) % 81; render(); e.preventDefault();
        }
    };

    return {
        name: '数独',
        mount(container, emitFn) {
            root = container; emit = emitFn; active = true;
            build();
            document.addEventListener('keydown', keyHandler);
            try {
                const s = JSON.parse(localStorage.getItem(SAVE_KEY));
                if (s?.sol && !s.over) { st = s; render(); tick(); emit('resume'); return; }
            } catch { }
            newGame('easy');
        },
        isOver() { return !!st?.over; },
        pause() { active = false; save(); },
        resume() { active = true; emit('resume'); },
        describe() {
            const rows = [...Array(9)].map((_, r) => st.cur.slice(r * 9, r * 9 + 9).map((v, c) => (v && v === st.sol[r * 9 + c] ? v : '.')).join(' '));
            return `9x9数独(.为空)，${LEVELS[st.level].name}难度:\n${rows.join('\n')}\n已填对${filled()}/81格，错误${st.mistakes}/${MAX_MISTAKES}，用时${fmt(st.time)}`;
        },
        destroy() { active = false; clearInterval(timer); document.removeEventListener('keydown', keyHandler); },
    };
}

export const hasSudokuSave = () => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return !!(s?.sol && !s.over); } catch { return false; } };