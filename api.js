// 拉取模型列表（GET /models）
export async function fetchModels(settings) {
    if (!settings.apiUrl) throw new Error('未填写 API 地址');
    const base = settings.apiUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
    const res = await fetch(base + '/models', { headers: { 'Authorization': `Bearer ${settings.apiKey}` } });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const data = await res.json();
    return (data.data || data.models || []).map(m => m.id || m.name || m).filter(x => typeof x === 'string').sort();
}

// 独立 API（OpenAI 兼容），不占用酒馆主 API
export async function callSpectatorAPI(settings, messages) {
    if (!settings.apiUrl) throw new Error('未填写 API 地址');
    let url = settings.apiUrl.trim().replace(/\/+$/, '');
    if (!url.endsWith('/chat/completions')) url += '/chat/completions';
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${settings.apiKey}` },
        body: JSON.stringify({ model: settings.model, messages, max_tokens: 300, temperature: 0.9 }),
    });
    if (!res.ok) throw new Error(`API ${res.status} ${(await res.text().catch(() => '')).slice(0, 150)}`);
    const data = await res.json();
    return (data.choices?.[0]?.message?.content ?? '').trim();
}