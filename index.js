/* 🎵 音乐工作室 Music Studio - SillyTavern 扩展
 * 一个给"音乐制作人"人设玩家用的作坊：
 * - 独立于主游戏的文本 API（概念润色 & 角色共创）
 * - 独立的画图 API（生成歌曲封面）
 * - Apple Music 风格的曲库界面（放在魔棒菜单里）
 * - 每首歌可编辑封面 / 歌名 / 歌手 / 概念 / 歌词
 * - 一键：保存 / 共创 / 注入 / 上线 / 删除
 * - 全部提示词可自定义，作品可导出/导入
 */

import { extension_settings, getContext } from '../../../extensions.js';
import { saveSettingsDebounced } from '../../../../script.js';

const EXT_ID = 'music_studio';

/* ------------------------------------------------------------------ */
/* 默认设置 & 提示词                                                     */
/* ------------------------------------------------------------------ */
const defaultSettings = {
    songs: [],
    textApi: {
        mode: 'independent',            // 'independent' | 'tavern'
        url: 'https://api.openai.com/v1',
        key: '',
        model: 'gpt-4o-mini',
        vision: false,                  // 文本模型是否支持视觉（能看封面图）
    },
    imageApi: {
        provider: 'openai',             // 'openai' | 'pollinations'（默认 OpenAI 兼容）
        url: 'https://api.openai.com/v1',
        key: '',
        model: 'dall-e-3',
        size: '1024x1024',
    },
    cocreate: {
        memory: 'follow',               // 'follow'跟随正文 | 'attach'独立+记忆 | 'chat'独立+聊天 | 'persona'独立+仅人设
        recentCount: 25,                // attach/chat 时带多少条最近聊天
    },
    prompts: {
        concept: `你是一位擅长把零散灵感变成动人歌曲概念的音乐策划。{{user}} 给了你一些关键词或零散的想法，请你在保留他核心意象的前提下，把它扩写、润色成一段有画面感、有情绪、有故事张力的歌曲概念（大约 150-300 字）。要具体、有细节、能让人一读就"看到"画面，但不要写成歌词，也不要加任何解释或标题，直接输出润色后的概念正文。

{{user}} 的关键词 / 想法：
{{concept}}`,

        cocreation: `你现在就是「{{char}}」本人，不是 AI 助手。{{user}} 邀请你一起共创一首歌 / 一张专辑，他已经构思好了封面、概念和歌词，正在认真听你的真实意见。请完全用「{{char}}」的人设、语气、口癖来回应，给出真实走心、有血有肉的看法，绝对不要写得像官方乐评那样客套敷衍。可以毒舌、可以温柔、可以撒娇、也可以直接发火，但必须是"你"这个人会说的话。

【{{user}} 给你看的构思】
歌名：{{song_name}}
歌手：{{artist}}
概念：{{concept}}
歌词：
{{lyrics}}

请严格结合你的人设，逐条给出你真实、走心、有情绪的意见，每条都要带你的语气、口癖、真实欲望，不要客套敷衍。

你必须只返回一个 JSON 对象（不要任何解释、不要 markdown 代码块、不要多余文字），字段如下：
{
  "overall": "对整首歌的第一耳朵总体感受，真实情绪，80-150字",
  "title": "单独评价歌名《{{song_name}}》本身：好不好、贴不贴概念、念出来的感觉，60-100字",
  "concept": "评价概念立意，是否打动你、有没有破绽，80-150字",
  "lyrics": "专门评这首歌的歌词 / 内容 / 想表达的东西，60-120字",
  "highlights": ["最打动你的亮点关键词，每条10字以内，共3-5条"],
  "suggestions": ["你想让 {{user}} 改掉或加进来的建议关键词，每条10字以内，共2-4条"],
  "cover": "如果随消息附了封面图，就以你的人设点评这张封面；如果没有看到封面图，就返回空字符串",
  "closing": "最后留给 {{user}} 本人的一段真情流露的话，直接对他说，30-80字"
}`,

        coverExpand: `你是资深专辑视觉设计师 / AI 绘画提示词专家。请把 {{user}} 给的零散关键词，扩写成一段适合文生图模型的、画面感强的专辑封面提示词：突出主体、氛围、光线、色彩、构图、风格。只输出提示词本身，不要解释、不要标题。`,

        coverPrefix: `专辑封面插画，{关键词}，专业唱片封面构图，电影感光线，高质量，丰富细节，无文字，无水印`,

        injectTemplates: [
            {
                id: 'inj_reaction_char',
                name: 'char 听到我的歌',
                template: `（我把新写好的《{{song_name}}》放给{{char}}听。）

【歌曲资料】
歌名：{{song_name}}
歌手：{{artist}}
概念：{{concept}}
歌词：
{{lyrics}}

（请在正文里，表现{{char}}此刻听到 / 收到这首歌的真实反应与心情。）`,
            },
            {
                id: 'inj_reaction_user',
                name: 'char 写歌送我',
                template: `（{{char}}写了一首《{{song_name}}》送给{{user}}。）

【歌曲资料】
歌名：{{song_name}}
歌手：{{artist}}
概念：{{concept}}
歌词：
{{lyrics}}

（请在正文里，表现{{user}}收到这首歌时的情形与心情。）`,
            },
            {
                id: 'inj_ref',
                name: '仅作资料参考',
                template: `【歌曲资料 · 供本轮剧情参考】
歌名：{{song_name}}
歌手：{{artist}}
概念：{{concept}}
歌词：
{{lyrics}}`,
            },
        ],

        releaseTemplate: `（我的新单曲《{{song_name}}》正式上线了！）

（请在正文里，表现这首歌上线后，{{char}} 或身边 NPC、以及大众听众的评价与反响。）`,
    },
};

/* ------------------------------------------------------------------ */
/* 运行时状态                                                           */
/* ------------------------------------------------------------------ */
const state = {
    currentSongId: null,
    coverPreview: null,     // 封面预览（dataURL 或远程 URL），保存前的临时值
};

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */
function getSettings() {
    if (!extension_settings[EXT_ID]) {
        extension_settings[EXT_ID] = JSON.parse(JSON.stringify(defaultSettings));
    }
    const s = extension_settings[EXT_ID];
    s.songs = s.songs || [];
    s.textApi = Object.assign({}, defaultSettings.textApi, s.textApi || {});
    s.imageApi = Object.assign({}, defaultSettings.imageApi, s.imageApi || {});
    s.cocreate = Object.assign({}, defaultSettings.cocreate, s.cocreate || {});
    s.prompts = Object.assign({}, defaultSettings.prompts, s.prompts || {});
    // 注入模板：单模板 → 多模板 迁移，并保证是本会话独立的数组（不共享默认引用）
    if (!Array.isArray(s.prompts.injectTemplates) || s.prompts.injectTemplates === defaultSettings.prompts.injectTemplates) {
        if (typeof s.prompts.injectTemplate === 'string' && s.prompts.injectTemplate.trim()) {
            s.prompts.injectTemplates = [{ id: tid(), name: '默认注入', template: s.prompts.injectTemplate }];
        } else {
            s.prompts.injectTemplates = defaultSettings.prompts.injectTemplates.map(t => Object.assign({}, t));
        }
    }
    s.prompts.injectTemplates.forEach(t => { if (!t.id) t.id = tid(); });
    delete s.prompts.injectTemplate;
    return s;
}

function save() { saveSettingsDebounced(); }
const saveDebounced = save;

function uid() { return 'song_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function tid() { return 'inj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function hueFromString(s) { s = String(s || ''); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
function vinylHtml(seed) {
    const palette = ['#C1A0AC', '#806C79', '#F0D9E4', '#b58fa0'];
    const c = palette[hueFromString(seed) % palette.length];
    return `<div class="ms-vinyl" style="--label:${c}">`
        + `<div class="ms-vinyl-disc"><span class="ms-vinyl-label"></span><span class="ms-vinyl-hole"></span></div>`
        + `</div>`;
}

function getCurrentSong() { return getSettings().songs.find(x => x.id === state.currentSongId); }

function userName() { try { return getContext().name1 || '制作人'; } catch { return '制作人'; } }
function charName() {
    try { const c = getContext(); return c.name2 || c.characters?.[c.characterId]?.name || '角色'; }
    catch { return '角色'; }
}

function fillTemplate(tpl, vars) {
    return String(tpl || '').replace(/\{\{\s*(\w+)\s*\}\}/g,
        (m, k) => (vars[k] !== undefined && vars[k] !== null) ? String(vars[k]) : '');
}
function substituteMacros(text) {
    return String(text || '')
        .replace(/\{\{\s*user\s*\}\}/gi, userName())
        .replace(/\{\{\s*char\s*\}\}/gi, charName());
}

function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g,
        c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(str) { return escapeHtml(str).replace(/`/g, '&#96;'); }

function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(blob);
    });
}
async function urlToDataURL(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('fetch ' + resp.status);
    return blobToDataURL(await resp.blob());
}
function preloadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(url);
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = url;
    });
}
async function safeText(resp) { try { return await resp.text(); } catch { return ''; } }

function extractJSON(text) {
    if (!text || typeof text !== 'string') return null;
    let t = text.trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) t = fence[1].trim();
    const start = t.indexOf('{'), end = t.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) return null;
    let s = t.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(s); }
    catch { try { return JSON.parse(s.replace(/[\u201c\u201d]/g, '"')); } catch { return null; } }
}

/* ------------------------------------------------------------------ */
/* API 调用                                                            */
/* ------------------------------------------------------------------ */
function messagesToPrompt(messages) {
    return messages.map(m => {
        let c = m.content;
        if (Array.isArray(c)) c = c.map(p => p.type === 'text' ? p.text : '[封面图片]').join('\n');
        return c;
    }).join('\n\n');
}

async function callTextAPI(messages, options = {}) {
    const s = getSettings();
    const base = (s.textApi.url || '').replace(/\/+$/, '');
    if (!base) throw new Error('未配置文本 API 地址（去设置里填）');
    const resp = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(s.textApi.key ? { 'Authorization': `Bearer ${s.textApi.key}` } : {}),
        },
        body: JSON.stringify({
            model: s.textApi.model || 'gpt-4o-mini',
            messages,
            temperature: options.temperature ?? 0.9,
        }),
    });
    if (!resp.ok) throw new Error(`${resp.status} ${await safeText(resp)}`);
    const data = await resp.json();
    return data?.choices?.[0]?.message?.content ?? '';
}

async function callText(messages, options = {}) {
    const s = getSettings();
    if (s.textApi.mode === 'tavern') {
        const ctx = getContext();
        if (typeof ctx.generateQuietPrompt !== 'function') {
            throw new Error('当前酒馆版本不支持"使用当前连接"，请改用独立 API');
        }
        return await ctx.generateQuietPrompt(messagesToPrompt(messages), false, false);
    }
    return await callTextAPI(messages, options);
}

async function generateImage(prompt) {
    const s = getSettings();
    if (s.imageApi.provider === 'openai') return genOpenAIImage(prompt);
    return genPollinations(prompt);
}

async function genPollinations(prompt) {
    const s = getSettings();
    const seed = Math.floor(Math.random() * 1e9);
    const model = encodeURIComponent(s.imageApi.model || 'flux');
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${seed}&nologo=true&model=${model}`;
    await preloadImage(url);   // 确认生成成功再返回
    return url;
}

async function genOpenAIImage(prompt) {
    const s = getSettings();
    const base = (s.imageApi.url || '').replace(/\/+$/, '');
    if (!base) throw new Error('未配置画图 API 地址');
    const resp = await fetch(base + '/images/generations', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(s.imageApi.key ? { 'Authorization': `Bearer ${s.imageApi.key}` } : {}),
        },
        body: JSON.stringify({
            model: s.imageApi.model || 'dall-e-3',
            prompt,
            n: 1,
            size: s.imageApi.size || '1024x1024',
        }),
    });
    if (!resp.ok) throw new Error(`${resp.status} ${await safeText(resp)}`);
    const data = await resp.json();
    const item = data?.data?.[0];
    if (item?.b64_json) return `data:image/png;base64,${item.b64_json}`;
    if (item?.url) { try { return await urlToDataURL(item.url); } catch { return item.url; } }
    throw new Error('接口未返回图片');
}

/* ---- 封面提示词：固定前缀（{关键词} 占位）+ 关键词 ---- */
function buildImagePrompt(keywords) {
    const prefix = getSettings().prompts.coverPrefix || '';
    const kw = String(keywords || '').trim();
    if (!prefix.trim()) return kw;
    return prefix.indexOf('{关键词}') >= 0 ? prefix.replace('{关键词}', kw) : (prefix + '，' + kw);
}
function updateCoverFinal() {
    const el = document.getElementById('ms-cover-final');
    if (el) el.textContent = buildImagePrompt($('#ms-cover-prompt').val() || '');
}

/* ---- 拉取模型列表（GET {base}/models） ---- */
async function fetchModelList(which) {
    const cfg = which === 'img' ? getSettings().imageApi : getSettings().textApi;
    const base = (cfg.url || '').replace(/\/+$/, '');
    if (!base) throw new Error('先填 API 地址');
    const resp = await fetch(base + '/models', {
        headers: { ...(cfg.key ? { 'Authorization': `Bearer ${cfg.key}` } : {}) },
    });
    if (!resp.ok) throw new Error(`${resp.status} ${await safeText(resp)}`);
    const data = await resp.json();
    const raw = data?.data || data?.models || (Array.isArray(data) ? data : []);
    return raw.map(m => (typeof m === 'string' ? m : (m.id || m.name || ''))).filter(Boolean);
}

/* ---- 读取酒馆当前注入的记忆（记忆插件/作者注释等，插件无关） ---- */
function collectInjectedMemory() {
    try {
        const ep = getContext().extensionPrompts || {};
        const parts = [];
        Object.keys(ep).forEach(k => {
            const v = ep[k];
            const txt = (v && typeof v === 'object') ? (v.value ?? v.content) : v;
            if (txt && String(txt).trim()) parts.push(String(txt).trim());
        });
        return parts.join('\n\n');
    } catch (e) { console.warn('[music_studio] 读取注入记忆失败', e); return ''; }
}

/* ---- 读取最近 N 条聊天，转成对话消息 ---- */
function collectRecentChat(n) {
    try {
        if (!n) return [];
        const chat = getContext().chat;
        if (!Array.isArray(chat)) return [];
        return chat
            .filter(m => m && !m.is_system && typeof m.mes === 'string' && m.mes.trim())
            .slice(-n)
            .map(m => ({ role: m.is_user ? 'user' : 'assistant', content: substituteMacros(m.mes) }));
    } catch (e) { console.warn('[music_studio] 读取聊天记录失败', e); return []; }
}

/* ------------------------------------------------------------------ */
/* 角色人设 & 上下文注入                                                 */
/* ------------------------------------------------------------------ */
function buildPersonaBlock() {
    const ctx = getContext();
    const char = ctx.characters?.[ctx.characterId];
    const name = charName();
    if (!char) {
        return `你现在就是「${name}」本人，请完全用这个角色的性格、语气、口癖来回应，不要暴露你是 AI。`;
    }
    let b = `你现在就是「${name}」本人，不是 AI。请完全代入这个角色，用 TA 的性格、语气、口癖回应。\n\n【角色设定】\n名字：${name}`;
    if (char.description) b += `\n人物描述：${char.description}`;
    if (char.personality) b += `\n性格：${char.personality}`;
    if (char.scenario) b += `\n背景 / 情境：${char.scenario}`;
    return substituteMacros(b);
}

function injectToUserInput(text, msg) {
    const ta = document.getElementById('send_textarea');
    if (!ta) { toastr.error('找不到聊天输入框'); return; }
    const cur = ta.value || '';
    ta.value = cur.trim() ? (cur.replace(/\s+$/, '') + '\n\n' + text) : text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    closeStudio();
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; }, 60);
    toastr.success(msg || '已注入到输入框，编辑后发送即可');
}

/* ------------------------------------------------------------------ */
/* 弹窗骨架 & 视图切换                                                   */
/* ------------------------------------------------------------------ */
function ensureModal() {
    if (document.getElementById('ms-overlay')) return;
    const overlay = document.createElement('div');
    overlay.id = 'ms-overlay';
    overlay.className = 'ms-overlay';
    overlay.innerHTML = `
      <div class="ms-modal" id="ms-modal">
        <div class="ms-header">
          <div class="ms-logo"><span class="ms-logo-emoji">💽</span><span>音乐工作室</span></div>
          <div class="ms-header-actions">
            <button class="ms-icon-btn" id="ms-nav-home" title="曲库">🏠</button>
            <button class="ms-icon-btn" id="ms-nav-settings" title="设置">⚙️</button>
            <button class="ms-icon-btn" id="ms-nav-close" title="关闭">✕</button>
          </div>
        </div>
        <div class="ms-body" id="ms-body">
          <div class="ms-view" id="ms-view-library"></div>
          <div class="ms-view" id="ms-view-song"></div>
          <div class="ms-view" id="ms-view-cover"></div>
          <div class="ms-view" id="ms-view-settings"></div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    fixOverlayHost(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) closeStudio(); });
    document.getElementById('ms-nav-home').addEventListener('click', () => showView('library'));
    document.getElementById('ms-nav-settings').addEventListener('click', () => showView('settings'));
    document.getElementById('ms-nav-close').addEventListener('click', closeStudio);
}

/* 某些自定义主题会给 body/html 加 transform、filter、perspective 等，
   这会让 position:fixed 相对该元素定位，导致弹窗跑位/被裁切。
   检测到就把弹窗挂到 <html> 下，绕开这个坑。 */
function fixOverlayHost(overlay) {
    try {
        const broken = el => {
            if (!el) return false;
            const cs = getComputedStyle(el);
            return (cs.transform && cs.transform !== 'none')
                || (cs.filter && cs.filter !== 'none')
                || (cs.perspective && cs.perspective !== 'none')
                || (cs.contain && /paint|layout|strict|content/.test(cs.contain))
                || (cs.willChange && /transform|filter|perspective/.test(cs.willChange));
        };
        if (broken(document.body)) {
            document.documentElement.appendChild(overlay);
            console.warn('[music_studio] 检测到主题给 body 加了 transform/filter，已改挂到 <html>');
        }
    } catch (e) { console.warn('[music_studio] fixOverlayHost 失败', e); }
}

/* 强制关键布局：全部用像素写死，并自检定位是否生效，不行就自动降级 */
function forceLayout() {
    const o = document.getElementById('ms-overlay');
    const m = document.getElementById('ms-modal');
    if (!o) return;
    if (o.hasAttribute('hidden') || o.style.display === 'none') return;  // 关闭状态绝不重新布局/显示

    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.innerHeight || document.documentElement.clientHeight || 640;

    const applyFixed = () => {
        o.style.position = 'fixed';
        o.style.left = '0px'; o.style.top = '0px';
        o.style.right = 'auto'; o.style.bottom = 'auto';
        o.style.width = vw + 'px';
        o.style.height = vh + 'px';
        o.style.maxWidth = 'none'; o.style.maxHeight = 'none';
        o.style.display = 'flex';
        o.style.alignItems = 'center';
        o.style.justifyContent = 'center';
        o.style.zIndex = '2147483000';
        o.style.margin = '0';
    };
    applyFixed();

    // 自检：fixed 是否真的贴着视口？（主题给祖先加 transform/filter 会破坏它）
    let r = o.getBoundingClientRect();
    if (Math.abs(r.top) > 2 || Math.abs(r.left) > 2 || Math.abs(r.height - vh) > 6) {
        // 第一招：挂到 <html> 下重试
        try { document.documentElement.appendChild(o); } catch (e) { /* ignore */ }
        applyFixed();
        r = o.getBoundingClientRect();
    }
    if (Math.abs(r.top) > 2 || Math.abs(r.left) > 2 || Math.abs(r.height - vh) > 6) {
        // 第二招：改用 absolute，按当前滚动位置锚定到视口
        const sx = window.pageXOffset || document.documentElement.scrollLeft || 0;
        const sy = window.pageYOffset || document.documentElement.scrollTop || 0;
        o.style.position = 'absolute';
        o.style.left = sx + 'px';
        o.style.top = sy + 'px';
        o.style.width = vw + 'px';
        o.style.height = vh + 'px';
        console.warn('[music_studio] fixed 定位被主题破坏，已降级为 absolute');
    }

    if (m) {
        const mw = Math.max(280, Math.min(980, vw - 16));
        const mh = Math.max(320, Math.min(940, Math.round(vh * 0.9)));
        m.style.width = mw + 'px';
        m.style.height = mh + 'px';
        m.style.maxWidth = 'none';
        m.style.maxHeight = 'none';
        m.style.minHeight = '0';
        m.style.display = 'flex';
        m.style.flexDirection = 'column';
        m.style.overflow = 'hidden';
        m.style.flex = '0 0 auto';
    }
    const body = document.getElementById('ms-body');
    if (body) { body.style.flex = '1 1 auto'; body.style.minHeight = '0'; body.style.overflowY = 'auto'; }
    const head = o.querySelector('.ms-header');
    if (head) { head.style.flex = '0 0 auto'; head.style.display = 'flex'; }
}

function openStudio() {
    ensureModal();
    const o = document.getElementById('ms-overlay');
    o.removeAttribute('hidden');
    o.style.cssText = '';            // 清掉关闭时写的 display:none !important
    o.style.pointerEvents = 'auto';
    o.style.display = 'flex';
    forceLayout();
    showView('library');
    forceLayout();
    setTimeout(forceLayout, 60);   // 有些主题的样式是延迟生效的，再校正一次
}
function closeStudio() {
    save();
    const o = document.getElementById('ms-overlay');
    if (!o) return;
    // forceLayout 写过一堆内联样式，这里整体清掉并强制隐藏，否则内联 display:flex 会顶掉 display:none，
    // 造成覆盖层看不见却仍拦截点击（表现为“关掉后点屏幕又弹出”）。
    o.style.cssText = 'display: none !important; pointer-events: none;';
    o.setAttribute('hidden', '');
}

function showView(name) {
    ensureModal();
    const renderers = { library: renderLibrary, song: renderSong, cover: renderCover, settings: renderSettings };
    $('.ms-view').hide();
    try {
        if (renderers[name]) renderers[name]();
    } catch (err) {
        console.error('[music_studio] 渲染失败', err);
        $(`#ms-view-${name}`).html(
            `<div class="ms-err"><b>界面渲染出错</b><br/>${escapeHtml(String(err && err.message || err))}<br/><br/>`
            + `<span class="ms-sub">把这段截图发给作者即可定位问题。</span></div>`);
    }
    $(`#ms-view-${name}`).show();
    const body = document.getElementById('ms-body');
    if (body) body.scrollTop = 0;
}

function renderLibraryQuiet() { if ($('#ms-view-library').is(':visible')) renderLibrary(); }

/* ------------------------------------------------------------------ */
/* 视图：曲库（Apple Music 风格）                                        */
/* ------------------------------------------------------------------ */
function renderLibrary() {
    const s = getSettings();
    const el = $('#ms-view-library');

    const cards = s.songs.map(song => {
        const cover = song.cover
            ? `<img src="${escapeAttr(song.cover)}" alt=""/>`
            : vinylHtml(song.id);
        const badge = song.status === 'released' ? `<div class="ms-badge">已上线</div>` : '';
        return `<div class="ms-card" data-id="${song.id}">
            <div class="ms-cover">${cover}${badge}</div>
            <div class="ms-card-title" title="${escapeAttr(song.title || '未命名')}">${escapeHtml(song.title || '未命名')}</div>
            <div class="ms-card-artist">${escapeHtml(song.artist || '未知歌手')}</div>
        </div>`;
    }).join('');

    const addCard = '';

    el.html(`
      <div class="ms-toolbar">
        <div class="ms-toolbar-left"><h2>我的作品</h2><span class="ms-count">${s.songs.length} 首</span></div>
        <div class="ms-toolbar-right">
          <button class="ms-btn ms-btn-ghost" id="ms-import">导入</button>
          <button class="ms-btn ms-btn-ghost" id="ms-export">导出</button>
          <button class="ms-btn ms-btn-accent" id="ms-new-song">新建</button>
        </div>
      </div>
      ${s.songs.length ? `<div class="ms-grid">${cards}</div>`
        : `<div class="ms-hint" style="margin-top:24px">还没有作品，点右上角「新建」开始创作。</div>`}
      <input type="file" id="ms-import-file" accept="application/json" hidden/>
    `);

    el.find('.ms-card[data-id]').on('click', function () { openSong($(this).data('id')); });
    el.find('#ms-new-song').on('click', createSong);
    el.find('#ms-export').on('click', exportAll);
    el.find('#ms-import').on('click', () => el.find('#ms-import-file').trigger('click'));
    el.find('#ms-import-file').on('change', importFile);
}

function createSong() {
    const s = getSettings();
    const song = {
        id: uid(), title: '', artist: userName(), producer: '', concept: '', lyrics: '',
        cover: '', coverPrompt: '', status: 'draft', cocreations: [],
        createdAt: Date.now(), updatedAt: Date.now(),
    };
    s.songs.unshift(song);
    save();
    openSong(song.id);
}

function openSong(id) { state.currentSongId = id; showView('song'); }

/* ------------------------------------------------------------------ */
/* 视图：单曲详情                                                        */
/* ------------------------------------------------------------------ */
function renderSong() {
    const song = getCurrentSong();
    if (!song) { showView('library'); return; }
    const el = $('#ms-view-song');
    const cover = song.cover
        ? `<img src="${escapeAttr(song.cover)}" alt=""/>`
        : vinylHtml(song.id);

    el.html(`
      ${song.status === 'released' ? '<div class="ms-sub-head"><span class="ms-badge ms-badge-inline">已上线</span></div>' : ''}
      <div class="ms-song-body">
        <div class="ms-song-cover" id="ms-song-cover" title="点击编辑封面">
          <div class="ms-cover">${cover}</div>
        </div>
        <div class="ms-song-fields">
          <label class="ms-lbl">歌名</label>
          <input class="ms-input" id="ms-f-title" value="${escapeAttr(song.title)}" placeholder="填入歌名"/>
          <label class="ms-lbl">歌手</label>
          <input class="ms-input" id="ms-f-artist" value="${escapeAttr(song.artist)}" placeholder="填入歌手名"/>
          <label class="ms-lbl">制作</label>
          <input class="ms-input" id="ms-f-producer" value="${escapeAttr(song.producer || '')}" placeholder="填入制作 / 制作人"/>
          <label class="ms-lbl">歌曲概念 <button class="ms-mini" id="ms-polish-concept">✨ AI 润色</button></label>
          <textarea class="ms-textarea" id="ms-f-concept" rows="4" placeholder="写下关键词或零散想法，点 AI 润色 帮你丰满成一段概念">${escapeHtml(song.concept)}</textarea>
          <label class="ms-lbl">歌词</label>
          <textarea class="ms-textarea" id="ms-f-lyrics" rows="8" placeholder="填入歌词">${escapeHtml(song.lyrics)}</textarea>
        </div>
      </div>
      <div class="ms-song-ctrls">
        <div class="ms-ctrl">
          <label class="ms-ctrl-lbl">🎤 共创记忆来源</label>
          <select class="ms-input" id="ms-cc-mode">
            <option value="follow">跟随正文·主模型</option>
            <option value="attach">独立模型·附带记忆</option>
            <option value="chat">独立模型·最近N条聊天</option>
            <option value="persona">独立模型·仅人设</option>
          </select>
        </div>
        <div class="ms-ctrl">
          <label class="ms-ctrl-lbl">📥 主线注入模式</label>
          <select class="ms-input" id="ms-inject-mode"></select>
        </div>
      </div>
      <div class="ms-actions">
        <button class="ms-btn" id="ms-save">💾 保存</button>
        <button class="ms-btn ms-btn-accent" id="ms-cocreate">🎤 共创</button>
        <button class="ms-btn" id="ms-inject">📥 注入</button>
        <button class="ms-btn" id="ms-release">🚀 上线</button>
        <button class="ms-btn ms-btn-danger" id="ms-delete">🗑 删除</button>
      </div>
      <div class="ms-cocreate-area" id="ms-cocreate-area">${renderCocreations(song)}</div>
    `);

    const bindField = (sel, key) => el.find(sel).on('input', function () {
        song[key] = $(this).val(); song.updatedAt = Date.now(); saveDebounced();
    });
    bindField('#ms-f-title', 'title');
    bindField('#ms-f-artist', 'artist');
    bindField('#ms-f-producer', 'producer');
    bindField('#ms-f-concept', 'concept');
    bindField('#ms-f-lyrics', 'lyrics');

    el.find('#ms-song-cover').on('click', () => { showView('cover'); });
    el.find('#ms-polish-concept').on('click', polishConcept);
    el.find('#ms-save').on('click', () => { save(); toastr.success('已保存'); renderLibraryQuiet(); });
    el.find('#ms-cocreate').on('click', doCocreate);
    el.find('#ms-inject').on('click', injectSong);
    el.find('#ms-release').on('click', releaseSong);
    el.find('#ms-delete').on('click', deleteSong);

    const s = getSettings();
    el.find('#ms-cc-mode').val(s.cocreate.memory || 'follow')
        .on('change', function () { s.cocreate.memory = $(this).val(); saveDebounced(); });
    const $inj = el.find('#ms-inject-mode');
    (s.prompts.injectTemplates || []).forEach(t =>
        $inj.append(`<option value="${escapeAttr(t.id)}">${escapeHtml(t.name)}</option>`));
}

function renderCocreations(song) {
    if (!song.cocreations || !song.cocreations.length) {
        return `<div class="ms-hint">点「共创」，让 <b>${escapeHtml(charName())}</b> 以 TA 的人设点评这首歌。回复会保存在这里。</div>`;
    }
    return song.cocreations.slice().reverse().map(renderOneCocreation).join('');
}

function renderOneCocreation(cc) {
    const t = new Date(cc.timestamp).toLocaleString();
    if (!cc.result) {
        return `<div class="ms-cc-card">
            <div class="ms-cc-time">⚠️ ${escapeHtml(t)} · 未解析为结构化内容，显示原文</div>
            <div class="ms-cc-raw">${escapeHtml(cc.raw || cc.error || '无内容')}</div>
        </div>`;
    }
    const r = cc.result;
    const chips = arr => (Array.isArray(arr) ? arr : []).map(x => `<span class="ms-chip">${escapeHtml(String(x))}</span>`).join('');
    const sec = (label, val) => val ? `<div class="ms-cc-sec"><div class="ms-cc-label">${label}</div><div class="ms-cc-text">${escapeHtml(String(val))}</div></div>` : '';
    return `<div class="ms-cc-card">
      <div class="ms-cc-time">🎤 ${escapeHtml(charName())} · ${escapeHtml(t)}</div>
      ${sec('总体感受', r.overall)}
      ${sec('歌名', r.title)}
      ${sec('概念', r.concept)}
      ${sec('歌词', r.lyrics)}
      ${sec('封面', r.cover)}
      ${(r.highlights && r.highlights.length) ? `<div class="ms-cc-sec"><div class="ms-cc-label">亮点</div><div class="ms-chips">${chips(r.highlights)}</div></div>` : ''}
      ${(r.suggestions && r.suggestions.length) ? `<div class="ms-cc-sec"><div class="ms-cc-label">建议</div><div class="ms-chips ms-chips-warn">${chips(r.suggestions)}</div></div>` : ''}
      ${r.closing ? `<div class="ms-cc-closing">${escapeHtml(String(r.closing))}</div>` : ''}
    </div>`;
}

/* ---- 单曲详情：各动作 ---- */
async function polishConcept() {
    const song = getCurrentSong();
    const val = ($('#ms-f-concept').val() || '').trim();
    if (!val) { toastr.info('先写点关键词或想法'); return; }
    const btn = $('#ms-polish-concept'); const old = btn.html();
    btn.html('润色中…').prop('disabled', true);
    try {
        const prompt = fillTemplate(getSettings().prompts.concept, {
            user: userName(), char: charName(), concept: val,
            song_name: song.title, artist: song.artist, producer: song.producer || '', lyrics: song.lyrics,
        });
        const out = (await callText([{ role: 'user', content: prompt }], { temperature: 0.9 }) || '').trim();
        if (out) { $('#ms-f-concept').val(out); song.concept = out; song.updatedAt = Date.now(); saveDebounced(); toastr.success('已润色，可继续编辑'); }
        else toastr.error('没有返回内容');
    } catch (e) { console.error(e); toastr.error('润色失败：' + e.message); }
    finally { btn.html(old).prop('disabled', false); }
}

async function doCocreate() {
    const song = getCurrentSong();
    const s = getSettings();
    const area = $('#ms-cocreate-area');
    const btn = $('#ms-cocreate'); const old = btn.html();
    btn.html('共创中…').prop('disabled', true);
    area.prepend(`<div class="ms-cc-card ms-cc-loading" id="ms-cc-loading">⏳ ${escapeHtml(charName())} 正在听这首歌…</div>`);
    try {
        const filled = fillTemplate(s.prompts.cocreation, {
            user: userName(), char: charName(),
            song_name: song.title || '（未命名）', artist: song.artist || '',
            producer: song.producer || '', concept: song.concept || '', lyrics: song.lyrics || '',
        });
        const mem = (s.cocreate && s.cocreate.memory) || 'follow';
        const raw = (mem === 'follow')
            ? await cocreateFollow(filled, song)
            : await cocreateIndependent(filled, song, mem);
        const result = extractJSON(raw);
        song.cocreations = song.cocreations || [];
        song.cocreations.push({ timestamp: Date.now(), raw, result, error: result ? null : '解析JSON失败' });
        song.updatedAt = Date.now();
        save();
        $('#ms-cc-loading').remove();
        area.html(renderCocreations(song));
    } catch (e) {
        console.error(e);
        $('#ms-cc-loading').remove();
        toastr.error('共创失败：' + e.message);
    } finally { btn.html(old).prop('disabled', false); }
}

/* 跟随正文：走 generateQuietPrompt，完整流水线（含世界书/作者注释/记忆插件），用主模型 */
async function cocreateFollow(filled, song) {
    const ctx = getContext();
    if (typeof ctx.generateQuietPrompt !== 'function')
        throw new Error('当前酒馆不支持"跟随正文"，请在 设置 → 共创 里改用独立模型');
    const img = (getSettings().textApi.vision && song.cover) ? song.cover : null;
    try {
        // (quiet_prompt, quietToLoud=false, skipWIAN=false→带世界书/记忆注入, quietImage)
        return await ctx.generateQuietPrompt(filled, false, false, img);
    } catch (e) {
        return await ctx.generateQuietPrompt(filled, false, false);
    }
}

/* 独立模型：附带记忆 / 最近聊天 / 仅人设 */
async function cocreateIndependent(filled, song, mem) {
    const s = getSettings();
    const messages = [{ role: 'system', content: buildPersonaBlock() }];
    if (mem === 'attach') {
        const memText = collectInjectedMemory();
        if (memText) messages.push({ role: 'system', content: `【当前故事记忆 / 设定（来自酒馆注入，含记忆插件）】\n${memText}` });
    }
    if (mem === 'attach' || mem === 'chat') {
        const n = Math.max(0, parseInt(s.cocreate.recentCount, 10) || 0);
        collectRecentChat(n).forEach(m => messages.push(m));
    }
    if (s.textApi.vision && song.cover) {
        messages.push({ role: 'user', content: [
            { type: 'text', text: filled },
            { type: 'image_url', image_url: { url: song.cover } },
        ]});
    } else {
        messages.push({ role: 'user', content: filled });
    }
    return await callTextAPI(messages, { temperature: 0.95 });
}

function injectSong() {
    const song = getCurrentSong();
    const s = getSettings();
    const list = s.prompts.injectTemplates || [];
    if (!list.length) { toastr.info('先去 设置 → 注入模板 添加一个模板'); return; }
    const id = $('#ms-inject-mode').val();
    const tpl = list.find(t => t.id === id) || list[0];
    const text = fillTemplate(tpl.template, {
        user: userName(), char: charName(),
        song_name: song.title || '（未命名）', artist: song.artist || '',
        producer: song.producer || '', concept: song.concept || '', lyrics: song.lyrics || '',
    });
    injectToUserInput(text, `已按「${tpl.name}」注入输入框，编辑后发送即可`);
}

function releaseSong() {
    const song = getCurrentSong();
    song.status = 'released'; song.updatedAt = Date.now();
    save();
    renderLibraryQuiet();
    const text = fillTemplate(getSettings().prompts.releaseTemplate, {
        user: userName(), char: charName(),
        song_name: song.title || '未命名', artist: song.artist || '',
        producer: song.producer || '', concept: song.concept || '', lyrics: song.lyrics || '',
    });
    injectToUserInput(text, `《${song.title || '未命名'}》已标记上线，发送即可让 NPC / 大众反应`);
}

function deleteSong() {
    const song = getCurrentSong();
    if (!confirm(`确定删除《${song.title || '未命名'}》吗？此操作不可恢复。`)) return;
    const s = getSettings();
    s.songs = s.songs.filter(x => x.id !== song.id);
    save();
    showView('library');
    toastr.info('已删除');
}

/* ------------------------------------------------------------------ */
/* 视图：封面工作室                                                      */
/* ------------------------------------------------------------------ */
function renderCover() {
    const song = getCurrentSong();
    if (!song) { showView('library'); return; }
    state.coverPreview = null;
    const el = $('#ms-view-cover');
    const existing = song.cover
        ? `<img src="${escapeAttr(song.cover)}" alt=""/>`
        : vinylHtml(song.id);

    el.html(`
      <div class="ms-sub-head"><button class="ms-back" id="ms-cover-back">← 返回歌曲</button></div>
      <h2 class="ms-cover-title">封面工作室</h2>
      <div class="ms-cover-layout">
        <div class="ms-cover-preview" id="ms-cover-preview">${existing}</div>
        <div class="ms-cover-controls">
          <label class="ms-lbl">画面关键词（这首歌专属） <button class="ms-mini" id="ms-cover-enhance">✨ AI 扩写</button></label>
          <textarea class="ms-textarea" id="ms-cover-prompt" rows="4" placeholder="例：赛博朋克城市夜景，霓虹灯，孤独的歌手背影，胶片颗粒感，电影感光线">${escapeHtml(song.coverPrompt || '')}</textarea>
          <label class="ms-lbl" style="margin-top:12px">最终发给画图 API 的提示词 <span class="ms-sub">= 固定前缀 + 你的关键词</span></label>
          <div class="ms-final-prompt" id="ms-cover-final"></div>
          <div class="ms-cover-btns">
            <button class="ms-btn ms-btn-accent" id="ms-cover-gen">🎨 生成</button>
            <button class="ms-btn" id="ms-cover-save" disabled>✅ 保存封面</button>
          </div>
          <div class="ms-hint" id="ms-cover-status">固定前缀在「设置 → 封面画图·固定提示词」里改。写好关键词点「生成」，满意就保存。</div>
        </div>
      </div>
    `);

    el.find('#ms-cover-back').on('click', () => showView('song'));
    el.find('#ms-cover-prompt').on('input', function () { song.coverPrompt = $(this).val(); saveDebounced(); updateCoverFinal(); });
    el.find('#ms-cover-enhance').on('click', enhanceCoverPrompt);
    el.find('#ms-cover-gen').on('click', generateCover);
    el.find('#ms-cover-save').on('click', saveCover);
    updateCoverFinal();
}

async function enhanceCoverPrompt() {
    const ta = $('#ms-cover-prompt'); const val = (ta.val() || '').trim();
    if (!val) { toastr.info('先写点关键词'); return; }
    const btn = $('#ms-cover-enhance'); const old = btn.html();
    btn.html('扩写中…').prop('disabled', true);
    try {
        const sys = fillTemplate(getSettings().prompts.coverExpand, { user: userName(), char: charName() });
        const out = (await callText([
            { role: 'system', content: sys },
            { role: 'user', content: val },
        ], { temperature: 0.9 }) || '').trim();
        if (out) { ta.val(out); getCurrentSong().coverPrompt = out; saveDebounced(); updateCoverFinal(); toastr.success('已扩写'); }
    } catch (e) { console.error(e); toastr.error('扩写失败：' + e.message); }
    finally { btn.html(old).prop('disabled', false); }
}

async function generateCover() {
    const song = getCurrentSong();
    const prompt = ($('#ms-cover-prompt').val() || '').trim();
    if (!prompt) { toastr.info('先写点封面关键词'); return; }
    song.coverPrompt = prompt; saveDebounced();
    const preview = $('#ms-cover-preview'), status = $('#ms-cover-status'), gen = $('#ms-cover-gen');
    gen.prop('disabled', true).html('⏳ 生成中…');
    status.text('正在生成封面（画图可能要 10-40 秒）…');
    preview.html('<div class="ms-spinner"></div>');
    try {
        const img = await generateImage(buildImagePrompt(prompt));
        state.coverPreview = img;
        preview.html(`<img src="${escapeAttr(img)}" alt=""/>`);
        $('#ms-cover-save').prop('disabled', false);
        gen.html('🔄 重新生成');
        status.text('满意就点「保存封面」，不满意继续「重新生成」。');
    } catch (e) {
        console.error(e);
        preview.html(`<div class="ms-cover-ph">⚠️<span>生成失败</span></div>`);
        status.text('生成失败：' + e.message);
        gen.html('🎨 生成');
        toastr.error('封面生成失败：' + e.message);
    } finally { gen.prop('disabled', false); }
}

async function saveCover() {
    const song = getCurrentSong();
    if (!state.coverPreview) { toastr.info('请先生成封面'); return; }
    const btn = $('#ms-cover-save'); btn.prop('disabled', true).html('保存中…');
    try {
        let data = state.coverPreview;
        if (/^https?:/i.test(data)) { try { data = await urlToDataURL(data); } catch (e) { console.warn('转 base64 失败，改存 URL', e); } }
        song.cover = data; song.updatedAt = Date.now(); save();
        toastr.success('封面已保存');
        renderLibraryQuiet();
        showView('song');
    } catch (e) { console.error(e); toastr.error('保存失败：' + e.message); }
    finally { btn.prop('disabled', false).html('✅ 保存封面'); }
}

/* ------------------------------------------------------------------ */
/* 视图：设置（API + 提示词）                                            */
/* ------------------------------------------------------------------ */
function renderSettings() {
    const s = getSettings();
    const el = $('#ms-view-settings');
    el.html(`
      <div class="ms-sub-head"><button class="ms-back" id="ms-set-back">← 曲库</button></div>
      <h2>设置</h2>

      <div class="ms-set-section">
        <h3>📝 文本 API</h3>
        <label class="ms-lbl">连接方式</label>
        <select class="ms-input" id="ms-set-textmode">
          <option value="independent">独立 API</option>
          <option value="tavern">酒馆 API</option>
        </select>
        <div id="ms-set-text-independent">
          <label class="ms-lbl">API 地址</label>
          <input class="ms-input" id="ms-set-texturl" placeholder="https://你的中转站/v1"/>
          <label class="ms-lbl">API Key</label>
          <input class="ms-input" id="ms-set-textkey" type="password" placeholder="sk-..."/>
          <label class="ms-lbl">选取模型</label>
          <div class="ms-row">
            <select class="ms-input" id="ms-set-textmodel"></select>
            <button class="ms-btn" id="ms-fetch-textmodel">⬇️ 拉取模型</button>
          </div>
          <label class="ms-check"><input type="checkbox" id="ms-set-vision"/> 共创封面发送</label>
        </div>
      </div>

      <div class="ms-set-section">
        <h3>🎨 画图 API</h3>
        <label class="ms-lbl">API 地址</label>
        <input class="ms-input" id="ms-set-imgurl" placeholder="https://你的中转站/v1"/>
        <label class="ms-lbl">API Key</label>
        <input class="ms-input" id="ms-set-imgkey" type="password" placeholder="sk-..."/>
        <label class="ms-lbl">模型</label>
        <div class="ms-row">
          <select class="ms-input" id="ms-set-imgmodel"></select>
          <button class="ms-btn" id="ms-fetch-imgmodel">⬇️ 拉取模型</button>
        </div>
        <label class="ms-lbl">尺寸</label>
        <input class="ms-input" id="ms-set-imgsize" placeholder="1024x1024"/>
      </div>

      <div class="ms-set-section">
        <h3>✍️ 提示词模板</h3>
        <div class="ms-sub" style="margin:2px 0 12px">支持 {{user}} {{char}} {{song_name}} {{artist}} {{producer}} {{concept}} {{lyrics}}</div>
        <label class="ms-lbl">概念润色</label>
        <textarea class="ms-textarea" id="ms-set-p-concept" rows="5"></textarea>
        <label class="ms-lbl">角色共创</label>
        <textarea class="ms-textarea" id="ms-set-p-cocreate" rows="14"></textarea>
        <label class="ms-lbl">封面描述 · AI 扩写指令</label>
        <textarea class="ms-textarea" id="ms-set-p-coverexpand" rows="3"></textarea>
        <label class="ms-lbl">封面画图 · 固定提示词</label>
        <textarea class="ms-textarea" id="ms-set-p-coverprefix" rows="3"></textarea>

        <label class="ms-lbl">上线 · 正文模板</label>
        <textarea class="ms-textarea" id="ms-set-p-release" rows="4"></textarea>

        <label class="ms-lbl">注入正文 · 模板</label>
        <div id="ms-inject-list"></div>
        <button class="ms-btn ms-btn-ghost" id="ms-add-inject">➕ 新增注入模板</button>

        <div style="height:14px"></div>
        <button class="ms-btn ms-btn-ghost" id="ms-reset-prompts">恢复默认全部提示词</button>
      </div>
    `);

    $('#ms-set-textmode').val(s.textApi.mode || 'independent');
    $('#ms-set-texturl').val(s.textApi.url || '');
    $('#ms-set-textkey').val(s.textApi.key || '');
    seedModelSelect('#ms-set-textmodel', s.textApi.model);
    $('#ms-set-vision').prop('checked', !!s.textApi.vision);
    $('#ms-set-imgurl').val(s.imageApi.url || '');
    $('#ms-set-imgkey').val(s.imageApi.key || '');
    seedModelSelect('#ms-set-imgmodel', s.imageApi.model);
    $('#ms-set-imgsize').val(s.imageApi.size || '1024x1024');
    $('#ms-set-p-concept').val(s.prompts.concept || '');
    $('#ms-set-p-cocreate').val(s.prompts.cocreation || '');
    $('#ms-set-p-coverexpand').val(s.prompts.coverExpand || '');
    $('#ms-set-p-coverprefix').val(s.prompts.coverPrefix || '');
    $('#ms-set-p-release').val(s.prompts.releaseTemplate || '');
    renderInjectTemplatesEditor();
    toggleTextMode();

    $('#ms-set-back').on('click', () => showView('library'));
    $('#ms-set-textmode').on('change', function () { s.textApi.mode = $(this).val(); toggleTextMode(); save(); });

    const bind = (sel, obj, key) => $(sel).on('input change', function () {
        obj[key] = $(this).attr('type') === 'checkbox' ? $(this).prop('checked') : $(this).val();
        save();
    });
    bind('#ms-set-texturl', s.textApi, 'url'); bind('#ms-set-textkey', s.textApi, 'key');
    bind('#ms-set-textmodel', s.textApi, 'model'); bind('#ms-set-vision', s.textApi, 'vision');
    bind('#ms-set-imgurl', s.imageApi, 'url'); bind('#ms-set-imgkey', s.imageApi, 'key');
    bind('#ms-set-imgsize', s.imageApi, 'size');
    bind('#ms-set-imgmodel', s.imageApi, 'model');
    bind('#ms-set-p-concept', s.prompts, 'concept'); bind('#ms-set-p-cocreate', s.prompts, 'cocreation');
    bind('#ms-set-p-coverexpand', s.prompts, 'coverExpand'); bind('#ms-set-p-coverprefix', s.prompts, 'coverPrefix');
    bind('#ms-set-p-release', s.prompts, 'releaseTemplate');
    $('#ms-add-inject').on('click', () => {
        s.prompts.injectTemplates.push({ id: tid(), name: '新模板', template: '' });
        save(); renderInjectTemplatesEditor();
    });

    $('#ms-fetch-textmodel').on('click', () => fetchModelsUI('text'));
    $('#ms-fetch-imgmodel').on('click', () => fetchModelsUI('img'));

    $('#ms-reset-prompts').on('click', () => {
        if (confirm('恢复默认提示词？当前所有提示词修改会被覆盖。')) {
            Object.assign(s.prompts, JSON.parse(JSON.stringify(defaultSettings.prompts)));
            save(); renderSettings(); toastr.info('已恢复默认提示词');
        }
    });
}

function seedModelSelect(sel, model) {
    const $s = $(sel); $s.empty();
    if (model) $s.append(`<option value="${escapeAttr(model)}">${escapeHtml(model)}</option>`);
    else $s.append(`<option value="">点「拉取模型」…</option>`);
    $s.val(model || '');
}

function toggleTextMode() { $('#ms-set-text-independent').toggle($('#ms-set-textmode').val() !== 'tavern'); }

async function fetchModelsUI(which) {
    const btnSel = which === 'img' ? '#ms-fetch-imgmodel' : '#ms-fetch-textmodel';
    const selSel = which === 'img' ? '#ms-set-imgmodel' : '#ms-set-textmodel';
    const btn = $(btnSel); const old = btn.html();
    btn.html('拉取中…').prop('disabled', true);
    try {
        const list = await fetchModelList(which);
        if (!list.length) { toastr.warning('接口没返回模型列表'); return; }
        const cfg = which === 'img' ? getSettings().imageApi : getSettings().textApi;
        const $sel = $(selSel); $sel.empty();
        list.forEach(m => $sel.append(`<option value="${escapeAttr(m)}">${escapeHtml(m)}</option>`));
        if (cfg.model && list.includes(cfg.model)) $sel.val(cfg.model);
        else { cfg.model = list[0]; $sel.val(list[0]); }
        saveDebounced();
        toastr.success(`已拉取 ${list.length} 个模型 ✓ 连接正常`);
    } catch (e) { console.error(e); toastr.error('拉取模型失败：' + e.message); }
    finally { btn.html(old).prop('disabled', false); }
}

function renderInjectTemplatesEditor() {
    const s = getSettings();
    const box = $('#ms-inject-list');
    if (!box.length) return;
    box.empty();
    (s.prompts.injectTemplates || []).forEach(t => {
        const item = $(`
          <div class="ms-inj-item" data-id="${escapeAttr(t.id)}">
            <div class="ms-inj-head">
              <input class="ms-input ms-inj-name" value="${escapeAttr(t.name)}" placeholder="模式名称（选择框里显示）"/>
              <button class="ms-btn ms-btn-danger ms-inj-del" title="删除此模板">🗑</button>
            </div>
            <textarea class="ms-textarea ms-inj-tpl" rows="6" placeholder="模板内容，支持 {{user}} {{char}} {{song_name}} {{artist}} {{producer}} {{concept}} {{lyrics}}">${escapeHtml(t.template)}</textarea>
          </div>`);
        item.find('.ms-inj-name').on('input', function () { t.name = $(this).val(); save(); });
        item.find('.ms-inj-tpl').on('input', function () { t.template = $(this).val(); save(); });
        item.find('.ms-inj-del').on('click', () => {
            if (!confirm(`删除注入模板「${t.name || '未命名'}」？`)) return;
            s.prompts.injectTemplates = s.prompts.injectTemplates.filter(x => x.id !== t.id);
            save(); renderInjectTemplatesEditor();
        });
        box.append(item);
    });
    if (!(s.prompts.injectTemplates || []).length) {
        box.append(`<div class="ms-hint">还没有注入模板，点下面「新增注入模板」加一个。</div>`);
    }
}

/* ------------------------------------------------------------------ */
/* 导出 / 导入                                                          */
/* ------------------------------------------------------------------ */
function exportAll() {
    const s = getSettings();
    const data = {
        app: 'music-studio', version: '1.2.2', exportedAt: new Date().toISOString(),
        songs: s.songs,
        prompts: s.prompts,
        cocreate: s.cocreate,
        config: {
            textApi: { mode: s.textApi.mode, url: s.textApi.url, model: s.textApi.model, vision: s.textApi.vision },
            imageApi: { url: s.imageApi.url, model: s.imageApi.model, size: s.imageApi.size },
        },
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `music-studio-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    toastr.success('已导出：作品 + 提示词 + 配置（不含 API Key）');
}

function normalizeSong(song) {
    return Object.assign({
        id: uid(), title: '', artist: '', producer: '', concept: '', lyrics: '',
        cover: '', coverPrompt: '', status: 'draft', cocreations: [],
        createdAt: Date.now(), updatedAt: Date.now(),
    }, song);
}

function importFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const data = JSON.parse(reader.result);
            const s = getSettings();
            const songs = Array.isArray(data) ? data : (data.songs || []);
            const hasPrompts = data && data.prompts && typeof data.prompts === 'object';
            const hasCocreate = data && data.cocreate && typeof data.cocreate === 'object';
            const hasConfig = data && data.config && typeof data.config === 'object';
            if ((!Array.isArray(songs) || !songs.length) && !hasPrompts && !hasCocreate && !hasConfig) {
                toastr.error('文件里没有可导入的内容'); return;
            }
            // 作品（按 id 去重）
            let added = 0;
            (songs || []).forEach(song => {
                if (!song) return;
                if (song.id && s.songs.find(x => x.id === song.id)) return;
                s.songs.push(normalizeSong(song)); added++;
            });
            // 提示词 / 共创设置 / 配置（覆盖式恢复；不含 Key，保留当前 Key）
            const restored = [];
            if (hasPrompts) {
                s.prompts = Object.assign({}, defaultSettings.prompts, data.prompts);
                if (!Array.isArray(s.prompts.injectTemplates)) {
                    s.prompts.injectTemplates = defaultSettings.prompts.injectTemplates.map(t => Object.assign({}, t));
                }
                s.prompts.injectTemplates.forEach(t => { if (!t.id) t.id = tid(); });
                restored.push('提示词');
            }
            if (hasCocreate) { s.cocreate = Object.assign({}, defaultSettings.cocreate, data.cocreate); restored.push('共创设置'); }
            if (hasConfig) {
                if (data.config.textApi) s.textApi = Object.assign({}, s.textApi, data.config.textApi);
                if (data.config.imageApi) s.imageApi = Object.assign({}, s.imageApi, data.config.imageApi);
                restored.push('API 配置');
            }
            save(); renderLibrary();
            const parts = [];
            if (added) parts.push(`新增 ${added} 首`);
            if (restored.length) parts.push(`已恢复：${restored.join('、')}`);
            toastr.success(parts.join('；') || '导入完成');
        } catch (err) { console.error(err); toastr.error('导入失败：文件格式错误'); }
    };
    reader.readAsText(file);
    e.target.value = '';
}

/* ------------------------------------------------------------------ */
/* 魔棒菜单按钮                                                          */
/* ------------------------------------------------------------------ */
function addWandButton() {
    let tries = 0;
    const timer = setInterval(() => {
        tries++;
        const menu = document.getElementById('extensionsMenu');
        if (menu) {
            clearInterval(timer);
            const old = document.getElementById('ms_wand_button');
            if (old) old.remove();   // 防止脚本重复加载时残留旧按钮/旧监听器
            const btn = document.createElement('div');
            btn.id = 'ms_wand_button';
            btn.className = 'list-group-item flex-container flexGap5 interactable';
            btn.tabIndex = 0;
            btn.innerHTML = `<div class="fa-solid fa-compact-disc extensionsMenuExtensionButton"></div><span>音乐工作室</span>`;
            btn.addEventListener('click', (e) => { e.stopPropagation(); openStudio(); });
            menu.appendChild(btn);
        } else if (tries > 40) {
            clearInterval(timer);
            console.warn('[music_studio] 没找到魔棒菜单 #extensionsMenu');
        }
    }, 500);
}

/* ------------------------------------------------------------------ */
/* 初始化                                                               */
/* ------------------------------------------------------------------ */
jQuery(async () => {
    getSettings();
    addWandButton();
    let rt;
    const onResize = () => {
        if (!document.getElementById('ms-overlay')) return;
        clearTimeout(rt);
        rt = setTimeout(forceLayout, 120);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    console.log('[music_studio] loaded');
});
