import { callSpectatorAPI } from './api.js';

let busy = false, lastTime = 0, moveCount = 0, history = [];
const ALWAYS = ['resume', 'start', 'win', 'lose', 'milestone', 'mistake', 'hint'];
const IGNORE_COOLDOWN = ['start', 'resume', 'win', 'lose'];
const EV = {
    resume: '回来继续玩之前暂停的那局', start: '开了一局新游戏', move: '正在玩',
    milestone: '取得了进展', mistake: '犯了个错', win: '赢了', lose: '输了', hint: '忍不住用了一次提示',
};

export function resetSpectator() { moveCount = 0; }

// 读取角色绑定的世界书 + 角色卡内嵌 character_book，只取常驻（蓝灯）条目
async function getCharLore(ctx, char, sub) {
    const entries = [];
    try {
        const worldName = char?.data?.extensions?.world;
        if (worldName) {
            let data = null;
            if (typeof ctx.loadWorldInfo === 'function') data = await ctx.loadWorldInfo(worldName);
            else {
                const wi = await import('../../../world-info.js');
                data = await wi.loadWorldInfo?.(worldName);
            }
            if (data?.entries) entries.push(...Object.values(data.entries));
        }
        const book = char?.data?.character_book?.entries;
        if (Array.isArray(book)) entries.push(...book.map(e => ({
            content: e.content, constant: e.constant, disable: e.enabled === false,
        })));
    } catch (e) { console.warn('[MiniGames] 世界书读取失败', e); return ''; }

    const seen = new Set();
    return entries
        .filter(e => e && !e.disable && e.constant && e.content)
        .map(e => sub(e.content).trim())
        .filter(t => t && !seen.has(t) && seen.add(t))
        .join('\n\n');
}

export async function onGameEvent(settings, game, event, detail, showBubble) {
    if (!settings.spectatorEnabled) return;
    const cooling = Date.now() - lastTime < settings.cooldownSec * 1000;
    if (event === 'move') {
        moveCount++;
        if (moveCount % Math.max(1, settings.everyNMoves) !== 0 || cooling) return;
    } else if (!ALWAYS.includes(event)) return;
    if (event !== 'move' && !IGNORE_COOLDOWN.includes(event) && cooling) return;
    if (busy) return;

    const ctx = SillyTavern.getContext();
    const char = ctx.characters?.[ctx.characterId];
    if (!char) return;

    busy = true; lastTime = Date.now();
    showBubble(char, '……');
    try {
        const sub = s => (ctx.substituteParams ? ctx.substituteParams(s || '') : (s || ''));
        const lore = settings.useLorebook ? await getCharLore(ctx, char, sub) : '';
        const persona = settings.usePersona ? (ctx.powerUserSettings?.persona_description || '').trim() : '';
        const sys =
            `<character>\n你是${char.name}。\n${sub(char.description)}\n` +
            (char.personality ? `性格：${sub(char.personality)}\n` : '') +
            `</character>\n` +
            (lore ? `<lore>\n${lore}\n</lore>\n` : '') +
            (persona ? `<user_persona>\n${ctx.name1}：${sub(persona)}\n</user_persona>\n` : '') +
            `<scene>${ctx.name1}正在玩「${game.name}」，你坐在旁边观战。</scene>\n` +
            `<rules>\n- 只输出${char.name}嘴上说的一句话，60字以内，要符合角色性格和说话习惯\n` +
            `- 不要任何动作、神态、心理描写或旁白，不要星号\n` +
            `- 不要复述棋盘数字，不要加名字前缀或引号\n` +
            `- 如果角色母语不是中文，用母语说这句话，后面紧跟中文翻译，格式：原文（中文翻译）；母语是中文就直接说中文，不加翻译\n` +
            (settings.extraPrompt ? `- ${sub(settings.extraPrompt)}\n` : '') +
            `</rules>`;
        const user =
            (char.personality ? `<reminder>记住，你是${char.name}，${sub(char.personality)}。用符合角色的语气说话。</reminder>\n` : '') +
            `<board>\n${game.describe()}\n</board>\n` +
            `<event>${ctx.name1}${EV[event] || event}${detail ? '：' + detail : ''}</event>` +
            (history.length ? `\n<history>你刚才说过，别重复：${history.join(' / ')}</history>` : '');

        let reply = await callSpectatorAPI(settings, [{ role: 'system', content: sys }, { role: 'user', content: user }]);
        reply = reply
            .replace(new RegExp(`^${char.name}[:：]\\s*`), '')
            .replace(/\*[^*]*\*|【[^】]*】/g, '')
            .replace(/^["“「]+|["”」]+$/g, '')
            .trim();
        if (reply) { history.push(reply); if (history.length > 3) history.shift(); }
        showBubble(char, reply || null);
    } catch (e) {
        console.warn('[MiniGames]', e);
        showBubble(char, `（观战失败：${e.message}）`);
    } finally { busy = false; }
}