// 所有模块改为动态加载：任何一个出错，入口仍然显示，并报告具体原因
let ICON = {}, onGameEvent = () => {}, resetSpectator = () => {}, fetchModels, callSpectatorAPI;
let GAMES = {};
const LOAD_ERRORS = [];
async function load(path) {
    try { return await import(path); }
    catch (e) { LOAD_ERRORS.push(`${path}：${e.message}`); console.error('[MiniGames] 加载失败', path, e); return null; }
}
async function loadModules() {
    const [ic, sp, api, g2048, sdk, ms] = await Promise.all([
        load('./icons.js'), load('./spectator.js'), load('./api.js'),
        load('./games/game2048.js'), load('./games/sudoku.js'), load('./games/minesweeper.js'),
    ]);
    if (ic) ICON = ic.ICON;
    if (sp) ({ onGameEvent, resetSpectator } = sp);
    if (api) ({ fetchModels, callSpectatorAPI } = api);
    GAMES = {
        '2048': { title: '2048', desc: '滑动合并数字', icon: ICON.g2048, color: '#e8a33d', create: g2048?.create2048, hasSave: g2048?.has2048Save, broken: !g2048 },
        sudoku: { title: '数独', desc: '经典 9×9 填数', icon: ICON.sudoku, color: '#5b8def', create: sdk?.createSudoku, hasSave: sdk?.hasSudokuSave, broken: !sdk },
        mines: { title: '扫雷', desc: '经典翻格排雷', icon: ICON.mine, color: '#e05a5a', create: ms?.createMines, hasSave: ms?.hasMinesSave, broken: !ms },
    };
}

const NAME = 'MiniGames';
const defaults = { apiUrl: '', apiKey: '', model: '', spectatorEnabled: true, usePersona: true, useLorebook: false, everyNMoves: 15, cooldownSec: 20, extraPrompt: '', bgImage: '', bgDim: 30, modelList: [] };
const BOUND = ['apiUrl', 'apiKey', 'model', 'spectatorEnabled', 'usePersona', 'useLorebook', 'everyNMoves', 'cooldownSec', 'extraPrompt', 'bgDim'];
// GAMES 在 loadModules() 中填充

const instances = {};
let currentKey = null;

const ctx = () => SillyTavern.getContext();
const S = () => ctx().extensionSettings[NAME];
const save = () => ctx().saveSettingsDebounced();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const avatarUrl = c => `/thumbnail?type=avatar&file=${encodeURIComponent(c.avatar)}`;
const curChar = () => { const c = ctx(); return c.characters?.[c.characterId]; };

function showBubble(char, text) {
    const b = document.getElementById('mg-bubble');
    if (!text) { b.classList.remove('show'); return; }
    const typing = text === '……';
    b.innerHTML = `<img src="${avatarUrl(char)}"><div class="mg-bubble-body"><b>${esc(char.name)}</b>
        <span>${typing ? '<i class="mg-dots"><i></i><i></i><i></i></i>' : esc(text)}</span></div>`;
    b.classList.add('show');
    b.onclick = () => { clearTimeout(b._t); b.classList.remove('show'); };
    clearTimeout(b._t);
    if (!typing) b._t = setTimeout(() => b.classList.remove('show'), 9000);
}

// ---------- 背景 ----------
function applyBg() {
    const w = document.getElementById('mg-window');
    const img = S().bgImage;
    w.classList.toggle('has-bg', !!img);
    w.style.setProperty('--mg-bg-img', img ? `url("${img}")` : 'none');
    w.style.setProperty('--mg-bg-dim', (S().bgDim ?? 30) / 100);
    const pv = document.getElementById('mg-bg-preview');
    if (pv) pv.style.backgroundImage = img ? `url("${img}")` : '';
    $('#mg-bg-clear').toggleClass('hidden', !img);
}
// 压缩图片，避免设置文件过大
function compressImage(file, max = 1280) {
    return new Promise((res, rej) => {
        const r = new FileReader();
        r.onerror = rej;
        r.onload = () => {
            const img = new Image();
            img.onerror = rej;
            img.onload = () => {
                const k = Math.min(1, max / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = img.width * k; c.height = img.height * k;
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                res(c.toDataURL('image/jpeg', 0.82));
            };
            img.src = r.result;
        };
        r.readAsDataURL(file);
    });
}

// ---------- 视图 ----------
function showView(view) {
    $('#mg-window .mg-view').removeClass('active');
    $(`#mg-view-${view}`).addClass('active');
    $('#mg-title').text(view === 'home' ? '小游戏' : view === 'settings' ? '设置' : GAMES[currentKey].title);
    $('#mg-window .mg-body').scrollTop(0);
}

function renderHome() {
    const ch = curChar();
    const on = S().spectatorEnabled && S().apiUrl;
    $('#mg-spectator-card').html(ch
        ? `<img src="${avatarUrl(ch)}"><div class="mg-spec-text"><small>${ICON.eye} 观战</small><b>${esc(ch.name)}</b></div>
           <span class="mg-pill ${on ? 'on' : ''}">${on ? '已开启' : (S().apiUrl ? '已关闭' : '未配置 API')}</span>`
        : `<div class="mg-empty-av">${ICON.gamepad}</div><div class="mg-spec-text"><small>观战</small><b>未选择角色</b></div>
           <span class="mg-pill">打开聊天后可用</span>`);

    const errHtml = LOAD_ERRORS.length
        ? `<div class="mg-load-err"><b>部分文件加载失败</b>${LOAD_ERRORS.map(e => `<small>${esc(e)}</small>`).join('')}</div>` : '';
    $('#mg-game-list').html(errHtml + Object.entries(GAMES).map(([k, g]) => {
        const off = g.soon || g.broken;
        const paused = !off && ((instances[k] && !instances[k].isOver?.()) || g.hasSave?.());
        return `<div class="mg-card ${off ? 'soon' : ''}" ${off ? '' : `data-mg-game="${k}"`} style="--accent:${g.color}">
            <div class="mg-card-icon">${g.icon || ''}</div>
            <div class="mg-card-text"><b>${g.title}</b><small>${g.broken ? '加载失败' : paused ? '有未完成的对局' : g.desc}</small></div>
            ${paused ? '<span class="mg-pill on">继续</span>' : `<span class="mg-chev">${ICON.chevron}</span>`}
        </div>`;
    }).join(''));
}

function pauseCurrent() { if (currentKey) instances[currentKey]?.pause?.(); $('#mg-bubble').removeClass('show'); }
function goHome() { pauseCurrent(); currentKey = null; renderHome(); showView('home'); }
function openPanel() {
    if (!$('#mg-overlay').length) return toastr.warning('小游戏还没初始化成功，请看看有没有红色报错提示', '小游戏');
    goHome();
    document.getElementById('mg-ipad').classList.add('off');
    const ov = document.getElementById('mg-overlay');
    // 挂到 <html> 下而不是 <body>：主题给 body 加 transform/filter 时，fixed 定位会失效
    if (ov.parentNode !== document.documentElement) document.documentElement.appendChild(ov);
    Object.assign(ov.style, { position: 'fixed', inset: '0', zIndex: '2147483000', display: 'flex', pointerEvents: 'auto' });
    if (topLayer && !ov.matches(':popover-open')) { try { ov.showPopover(); } catch {} }
    requestAnimationFrame(() => { ov.classList.add('show'); ov.style.opacity = '1'; });

    // 自检：被挡住就自动切换到浏览器"顶层"显示，任何 z-index 都盖不住
    setTimeout(() => {
        let d = diag(ov);
        if (d.ok) return;
        const info = `位置 top=${Math.round(d.r.top)} left=${Math.round(d.r.left)}，尺寸 ${Math.round(d.r.width)}×${Math.round(d.r.height)}，遮挡：${d.hits.map(descEl).join(' / ')}`;
        const bad = suspiciousAncestors();
        console.warn('[MiniGames] 面板被遮挡', info, bad);
        if (!topLayer && promoteTopLayer(ov) && diag(ov).ok) { console.info('[MiniGames] 已切换到顶层显示模式'); return; }
        toastr.error(esc(info) + (bad.length ? '<br>' + bad.map(esc).join('<br>') : ''),
            '小游戏面板被挡住了，请截图', { timeOut: 0, extendedTimeOut: 0, escapeHtml: false });
    }, 450);
}

// ---------- 显示自检 / 顶层模式 ----------
let topLayer = false;
function diag(ov) {
    const r = document.getElementById('mg-window').getBoundingClientRect();
    const hits = [[innerWidth / 2, innerHeight / 2], [innerWidth / 2, innerHeight - 40]].map(([x, y]) => document.elementFromPoint(x, y));
    const off = r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth;
    return { r, hits, ok: !off && r.width > 50 && r.height > 50 && hits.every(h => !h || ov.contains(h)) };
}
function descEl(el) {
    if (!el) return '无';
    const cs = getComputedStyle(el);
    return `${el.id || el.tagName.toLowerCase()}(z=${cs.zIndex}, ${cs.position})`;
}
function suspiciousAncestors() {
    const out = [];
    for (const el of [document.documentElement, document.body]) {
        const cs = getComputedStyle(el);
        const p = { transform: cs.transform, filter: cs.filter, 'backdrop-filter': cs.backdropFilter, contain: cs.contain, 'will-change': cs.willChange, perspective: cs.perspective };
        const hit = Object.entries(p).filter(([, v]) => v && !['none', 'auto', 'normal'].includes(v));
        if (hit.length) out.push(`${el.tagName.toLowerCase()} 有 ${hit.map(([k, v]) => `${k}: ${v}`).join('; ')}`);
    }
    return out;
}
function promoteTopLayer(ov) {
    if (!ov.showPopover) return false;
    ov.setAttribute('popover', 'manual');
    Object.assign(ov.style, { width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', margin: '0', padding: '0', border: 'none', overflow: 'visible' });
    try { ov.showPopover(); topLayer = true; } catch { return false; }
    // 顶层模式下酒馆的 toast 会被盖住，把它挪进面板里
    new MutationObserver(() => {
        const tc = document.getElementById('toast-container');
        if (tc && ov.classList.contains('show') && tc.parentNode !== ov) ov.appendChild(tc);
    }).observe(document.body, { childList: true });
    return true;
}

// 主动加载样式表（带时间戳，绕过缓存）
function ensureStyle() {
    const href = new URL('./style.css', import.meta.url).href + '?v=' + Date.now();
    $('#mg-style').remove();
    $('head').append(`<link id="mg-style" rel="stylesheet" href="${href}">`);
}
function closePanel() {
    pauseCurrent(); currentKey = null; closeDropdown();
    const ov = document.getElementById('mg-overlay');
    ov.classList.remove('show'); ov.style.opacity = '0'; ov.style.pointerEvents = 'none';
    if (topLayer) setTimeout(() => { if (!ov.classList.contains('show')) try { ov.hidePopover(); } catch {} }, 220);
}

function openGame(key) {
    pauseCurrent();
    currentKey = key;
    $('#mg-boards > div').hide();
    showView('game');
    resetSpectator();
    let box = document.getElementById(`mg-board-${key}`);
    if (!box) {
        box = $(`<div id="mg-board-${key}" class="mg-board-wrap"></div>`).appendTo('#mg-boards')[0];
        const game = GAMES[key].create();
        instances[key] = game;
        game.mount(box, (ev, detail) => onGameEvent(S(), game, ev, detail, showBubble));
    } else { $(box).show(); instances[key].resume?.(); }
}

// ---------- 模型下拉（自定义，手机上也能弹出） ----------
function renderDropdown(filter = '') {
    const list = S().modelList || [];
    const f = filter.trim().toLowerCase();
    const items = f ? list.filter(m => m.toLowerCase().includes(f)) : list;
    const dd = $('#mg-model-dd');
    if (!list.length) dd.html('<div class="mg-dd-empty">还没有模型，先点「拉取模型」</div>');
    else if (!items.length) dd.html('<div class="mg-dd-empty">没有匹配的模型</div>');
    else dd.html(items.map(m => `<div class="mg-dd-item ${m === S().model ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</div>`).join(''));
}
function openDropdown(filter = '') { renderDropdown(filter); $('#mg-model-box').addClass('open'); }
function closeDropdown() { $('#mg-model-box').removeClass('open'); }

// ---------- 设置 ----------
const settingsHtml = () => `
<div class="mg-section"><div class="mg-section-title">观战 API</div>
  <div class="mg-group">
    <label class="mg-field"><span>地址</span><input id="mg-apiUrl" class="mg-input" placeholder="https://api.xxx.com/v1"></label>
    <label class="mg-field"><span>Key</span><input id="mg-apiKey" class="mg-input" type="password" placeholder="sk-..."></label>
    <div class="mg-field"><span>模型</span>
      <div id="mg-model-box" class="mg-combo">
        <input id="mg-model" class="mg-input" placeholder="手填或从列表选" autocomplete="off">
        <button type="button" id="mg-model-toggle" class="mg-combo-btn">${ICON.down}</button>
        <div id="mg-model-dd" class="mg-dd"></div>
      </div>
    </div>
  </div>
  <div class="mg-btn-row"><button class="mg-btn" id="mg-fetch">拉取模型</button><button class="mg-btn primary" id="mg-test">测试连接</button></div>
  <small class="mg-hint">Key 以明文保存在酒馆设置中</small>
</div>
<div class="mg-section"><div class="mg-section-title">观战行为</div>
  <div class="mg-group">
    <label class="mg-switch"><span>角色观战</span><input id="mg-spectatorEnabled" type="checkbox"><i></i></label>
    <label class="mg-switch"><span>让角色知道我的人设</span><input id="mg-usePersona" type="checkbox"><i></i></label>
    <label class="mg-switch"><span>读取角色世界书（仅蓝灯）</span><input id="mg-useLorebook" type="checkbox"><i></i></label>
    <label class="mg-field"><span>每几步说话</span><input id="mg-everyNMoves" class="mg-input" type="number" min="1"></label>
    <label class="mg-field"><span>冷却（秒）</span><input id="mg-cooldownSec" class="mg-input" type="number" min="0"></label>
  </div>
</div>
<div class="mg-section"><div class="mg-section-title">额外要求</div>
  <div class="mg-group"><textarea id="mg-extraPrompt" class="mg-input" rows="3" placeholder="例如：说话毒舌一点 / 多用颜文字"></textarea></div>
</div>
<div class="mg-section"><div class="mg-section-title">外观</div>
  <div class="mg-group">
    <div class="mg-bg-row">
      <div id="mg-bg-preview" class="mg-bg-preview"></div>
      <div class="mg-bg-actions">
        <label class="mg-btn">${ICON.image}<span>上传背景图</span><input id="mg-bg-file" type="file" accept="image/*" hidden></label>
        <button class="mg-btn danger hidden" id="mg-bg-clear">${ICON.trash}<span>恢复米白</span></button>
      </div>
    </div>
    <label class="mg-field"><span>背景遮罩</span><input id="mg-bgDim" class="mg-range" type="range" min="0" max="90" step="5"></label>
  </div>
  <small class="mg-hint">遮罩越高，背景图越淡，游戏内容越清楚</small>
</div>`;

function bindSettings() {
    for (const k of BOUND) {
        const el = $(`#mg-${k}`);
        el.is(':checkbox') ? el.prop('checked', S()[k]) : el.val(S()[k]);
        el.on('input change', () => {
            const t = el.attr('type');
            S()[k] = el.is(':checkbox') ? el.prop('checked') : (t === 'number' || t === 'range') ? Number(el.val()) : el.val();
            save();
            if (k === 'bgDim') applyBg();
        });
    }

    // 模型下拉
    $('#mg-model').on('focus click', () => openDropdown(''));
    $('#mg-model').on('input', function () { openDropdown(this.value); });
    $('#mg-model-toggle').on('click', e => {
        e.preventDefault();
        $('#mg-model-box').hasClass('open') ? closeDropdown() : openDropdown('');
    });
    $('#mg-model-dd').on('mousedown', e => e.preventDefault()); // 防止输入框失焦
    $('#mg-model-dd').on('click', '.mg-dd-item', function () {
        const m = this.dataset.m;
        S().model = m; $('#mg-model').val(m).blur(); save();
        closeDropdown();
    });
    $(document).on('click', e => { if (!$(e.target).closest('#mg-model-box').length) closeDropdown(); });

    $('#mg-fetch').on('click', async function () {
        $(this).addClass('busy');
        try {
            const list = await fetchModels(S());
            if (!list.length) return toastr.warning('没拿到模型列表，请手动填写');
            S().modelList = list;
            if (!S().model) { S().model = list[0]; $('#mg-model').val(list[0]); }
            save();
            toastr.success(`拉取到 ${list.length} 个模型`);
            openDropdown('');
        } catch (e) { toastr.error(e.message, '拉取失败'); }
        finally { $(this).removeClass('busy'); }
    });
    $('#mg-test').on('click', async function () {
        $(this).addClass('busy');
        try {
            const r = await callSpectatorAPI(S(), [{ role: 'user', content: '回复"OK"' }]);
            toastr.success('连接成功：' + r.slice(0, 50));
        } catch (e) { toastr.error(e.message, '连接失败'); }
        finally { $(this).removeClass('busy'); }
    });

    // 背景图
    $('#mg-bg-file').on('change', async function () {
        const f = this.files?.[0]; this.value = '';
        if (!f) return;
        try { S().bgImage = await compressImage(f); save(); applyBg(); toastr.success('背景已更新'); }
        catch { toastr.error('图片读取失败'); }
    });
    $('#mg-bg-clear').on('click', () => { S().bgImage = ''; save(); applyBg(); });
}

// ---------- 初始化 ----------
// 先放入口（魔法棒 + 扩展设置面板），保证无论后面出什么错，入口都在
function addEntrances() {
    const tryWand = () => {
        if ($('#mg-wand').length) return true;
        const menu = $('#extensionsMenu');
        if (!menu.length) return false;
        menu.append(`<div id="mg-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0">
            <div class="fa-solid fa-gamepad extensionsMenuExtensionButton"></div><span>小游戏</span></div>`);
        return true;
    };
    if (!tryWand()) { let n = 0; const t = setInterval(() => { if (tryWand() || ++n > 40) clearInterval(t); }, 250); }

    // 备用入口：扩展面板里的按钮
    $('#extensions_settings2, #extensions_settings').first().append(`
      <div id="mg-ext-panel" class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header">
        <b>Mini Games 小游戏</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
        <div class="inline-drawer-content"><div id="mg-ext-open" class="menu_button">打开小游戏</div></div></div>`);

    // 用捕获阶段监听，防止被酒馆或其他插件拦截点击
    const onOpen = e => {
        if (!e.target.closest?.('#mg-wand, #mg-ext-open')) return;
        $('#extensionsMenu').hide(); // 收起魔法棒菜单
        try { openPanel(); }
        catch (err) { console.error('[MiniGames]', err); toastr.error(err.message, '小游戏打开失败'); }
    };
    document.addEventListener('click', onOpen, true);
}

jQuery(async () => {
    ensureStyle();
    addEntrances();
    try {
        await loadModules();
        if (LOAD_ERRORS.length) toastr.warning(LOAD_ERRORS.join('<br>'), '小游戏：部分文件加载失败', { escapeHtml: false, timeOut: 15000 });
        init();
    } catch (e) {
        console.error('[MiniGames] 初始化失败', e);
        toastr.error(e.message, '小游戏初始化失败', { timeOut: 0 });
    }
});

function init() {
    const es = ctx().extensionSettings;
    es[NAME] = Object.assign({}, defaults, es[NAME]);

    $('body').append(`
    <div id="mg-overlay"><div id="mg-ipad"><i class="mg-ipad-cam"></i><div id="mg-window"><div id="mg-screen-off"><span>按下 Home 键开机</span></div>
      <div class="mg-head">
        <span id="mg-title"></span>
        <button id="mg-close" class="mg-icon-btn" title="关闭（游戏会暂停）">${ICON.close}</button>
      </div>
      <div class="mg-body">
        <div id="mg-view-home" class="mg-view">
          <div id="mg-spectator-card" class="mg-spectator"></div>
          <div class="mg-section-title">游戏</div>
          <div id="mg-game-list"></div>
          <div class="mg-card mg-card-settings" data-mg-open="settings" style="--accent:#8a8f98">
            <div class="mg-card-icon">${ICON.settings}</div>
            <div class="mg-card-text"><b>设置</b><small>API、观战与外观</small></div><span class="mg-chev">${ICON.chevron}</span>
          </div>
        </div>
        <div id="mg-view-settings" class="mg-view">${settingsHtml()}</div>
        <div id="mg-view-game" class="mg-view"><div id="mg-boards"></div><div id="mg-bubble"></div></div>
      </div>
    </div><button id="mg-home" title="返回上一级 / 在首页时关闭"><i></i></button></div></div>`);
    bindSettings();
    applyBg();

    $('#mg-close').on('click', closePanel);
    $('#mg-overlay').on('click', e => { if (e.target.id === 'mg-overlay') closePanel(); });
    $('#mg-home').on('click', () => {
        const ip = document.getElementById('mg-ipad');
        if (ip.classList.contains('off')) return ip.classList.remove('off');
        $('#mg-view-home').hasClass('active') ? closePanel() : goHome();
    });
    $(document).on('click', '#mg-window [data-mg-game]', e => openGame(e.currentTarget.dataset.mgGame));
    $(document).on('click', '#mg-window [data-mg-open="settings"]', () => showView('settings'));
}
