import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';

const eventSource = new EventEmitter();
const eventTypes = {
    CHAT_CHANGED: 'chat_changed',
    GENERATION_ENDED: 'generation_ended',
    MESSAGE_RECEIVED: 'message_received',
    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_DELETED: 'message_deleted',
    CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
};

const CHAT_BOOK = 'ruby-测试角色·剧情分析';
const CHAR_BOOK = '测试角色';
const BOOKS = { [CHAT_BOOK]: { entries: {} }, [CHAR_BOOK]: { entries: {} } };
let uidSeq = 0;

function addEntry(book, key, content) {
    const uid = ++uidSeq;
    BOOKS[book].entries[uid] = {
        uid,
        key: Array.isArray(key) ? key : [key],
        comment: '',
        content,
        disable: false,
        constant: false,
        position: 0,
        order: 100,
        depth: 4,
    };
}

addEntry(CHAR_BOOK, '沛霖内心提示', '任务指令1…');
addEntry(CHAR_BOOK, '沛霖生理提示', '任务指令2…');

const CARD_CONFIG = {
    presets: [{
        id: 'p1',
        name: '方案一',
        cycleLength: 1,
        tasks: [
            {
                id: 1,
                displayName: '沛霖内心',
                promptKey: '沛霖内心提示',
                outputKey: '沛霖内心',
                extraKeys: '沛霖',
                keywordScanKeywords: ['沛霖'],
                enabled: true,
                useReferences: [],
                useOutputs: [],
                position: 1,
                cyclePosition: 1,
                depth: 4,
                order: 9,
            },
            {
                id: 2,
                displayName: '沛霖生理',
                promptKey: '沛霖生理提示',
                outputKey: '沛霖生理',
                extraKeys: '沛霖',
                keywordScanKeywords: ['沛霖'],
                enabled: true,
                useReferences: [],
                useOutputs: [],
                position: 1,
                cyclePosition: 1,
                depth: 4,
                order: 10,
            },
        ],
        startupTask: { enabled: false, displayName: '开局', useReferences: [], useOutputs: [] },
        director: { enabled: false },
        referencePool: [],
    }],
    activePresetId: 'p1',
};

const chat = [{ is_user: true, mes: '开场' }, { is_user: false, mes: '正文1' }];
const chatMetadata = {};
const extensionSettings = {};
const _VARS = {};
const toastrCalls = { info: [], success: [], warning: [], error: [] };

let generateRawHandler = async () => '默认结果';
let aiCalls = 0;
let saveMetadataCalls = 0;
let saveMetadataHandler = async () => {};

const fakeCtx = () => ({
    eventSource,
    eventTypes,
    chat,
    chatMetadata,
    name2: '测试角色',
    characterId: 0,
    characters: [{ name: '测试角色', avatar: 'test.png', data: { extensions: { RubyAnalyzer: CARD_CONFIG } } }],
    chatLength: chat.length,
    mainApi: 'openai',
    getCurrentChatId: () => 'test-chat',
    saveMetadata: async () => {
        saveMetadataCalls++;
        return await saveMetadataHandler();
    },
    saveMetadataDebounced: async () => {},
    loadWorldInfo: async (name) => JSON.parse(JSON.stringify({ entries: BOOKS[name]?.entries || {} })),
    saveWorldInfo: async (name, data) => {
        BOOKS[name].entries = JSON.parse(JSON.stringify(data.entries));
    },
    generateRaw: async (opts) => {
        aiCalls++;
        return await generateRawHandler(opts);
    },
    executeSlashCommandsWithOptions: async (cmd) => {
        const parseVal = (s) => {
            s = String(s ?? '').trim();
            if (s.startsWith('"') && s.endsWith('"')) {
                try { return JSON.parse(s); } catch { return s.slice(1, -1); }
            }
            return s;
        };
        const run = async (one, piped) => {
            const c = String(one).trim();
            if (c.startsWith('/getchatbook')) return { pipe: CHAT_BOOK };
            if (c.startsWith('/getcharbook')) return { pipe: CHAR_BOOK };
            let m = c.match(/^\/createentry file="([^"]+)" key="([^"]+)" ""$/);
            if (m) {
                const uid = ++uidSeq;
                BOOKS[m[1]].entries[uid] = {
                    uid,
                    key: [m[2]],
                    comment: '',
                    content: '',
                    disable: false,
                    constant: false,
                    position: 0,
                    order: 100,
                    depth: 4,
                };
                return { pipe: String(uid) };
            }
            m = c.match(/^\/setvar key=(\S+) ([\s\S]*$)/);
            if (m) { _VARS[m[1]] = parseVal(m[2]); return { pipe: '' }; }
            m = c.match(/^\/getvar (\S+)$/);
            if (m) return { pipe: String(_VARS[m[1]] ?? '') };
            m = c.match(/^\/setentryfield file="([^"]+)" uid=(\d+) field=(\w+)(?: (.*))?$/);
            if (m) {
                const book = BOOKS[m[1]];
                const uid = parseInt(m[2], 10);
                const field = m[3];
                const rawVal = m[4] !== undefined ? parseVal(m[4]) : String(piped ?? '');
                const e = book?.entries[uid];
                if (!e) return { pipe: '', isError: true, errorMessage: `uid ${uid} not found` };
                if (field === 'key' || field === 'keysecondary') {
                    e[field] = String(rawVal).split(',').map((s) => s.trim()).filter(Boolean);
                } else if (['constant', 'disable', 'selective', 'excludeRecursion', 'preventRecursion'].includes(field)) {
                    e[field] = rawVal === '1' || rawVal === 1 || rawVal === 'true';
                } else if (['position', 'order', 'depth', 'selectiveLogic'].includes(field)) {
                    e[field] = parseInt(rawVal, 10) || 0;
                } else {
                    e[field] = rawVal;
                }
                return { pipe: '' };
            }
            return { pipe: '' };
        };
        const parts = String(cmd).split('|').map((s) => s.trim());
        let result = { pipe: '' };
        for (const p of parts) {
            result = await run(p, result?.pipe);
            if (result?.isError) return result;
        }
        return result;
    },
    extensionSettings,
    saveSettings: async () => {},
    substituteParams: (s) => String(s),
});

globalThis.window = {
    SillyTavern: { getContext: () => fakeCtx() },
    toastr: {
        info: (msg) => toastrCalls.info.push(msg),
        success: (msg) => toastrCalls.success.push(msg),
        warning: (msg) => toastrCalls.warning.push(msg),
        error: (msg) => toastrCalls.error.push(msg),
    },
    addEventListener: () => {},
    dispatchEvent: () => {},
};
globalThis.CustomEvent = class {
    constructor(t, o) {
        this.type = t;
        this.detail = o?.detail;
    }
};
globalThis.document = {
    createElement: () => ({
        style: {},
        classList: { toggle: () => {} },
        addEventListener: () => {},
        appendChild: () => {},
        remove: () => {},
        querySelector: () => null,
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    body: { appendChild: () => {} },
    getElementById: () => null,
};

const engine = await import('../src/engine.js');
const config = await import('../src/config.js');
const ai = await import('../src/ai.js');
const worldbook = await import('../src/worldbook.js');

const findChatEntry = (key) => Object.values(BOOKS[CHAT_BOOK].entries).find((e) => (e.key || []).includes(key));

// 1. checkWriteLengthGuard unit boundary tests
{
    assert.equal(engine.checkWriteLengthGuard('', '短内容').ok, true, 'first write should be allowed');
    assert.equal(engine.checkWriteLengthGuard('   ', '短内容').ok, true, 'whitespace-only previous content should allow write');
    const prev100 = '字'.repeat(100);
    assert.equal(engine.checkWriteLengthGuard(prev100, '字'.repeat(120)).ok, true, 'longer content should be allowed');
    assert.equal(engine.checkWriteLengthGuard(prev100, '字'.repeat(50)).ok, true, 'exactly half (50/100) should be allowed');
    const blocked49 = engine.checkWriteLengthGuard(prev100, '字'.repeat(49));
    assert.equal(blocked49.ok, false, '49/100 should be blocked');
    assert.ok(blocked49.reason.includes('49') && blocked49.reason.includes('100'), 'reason should include both lengths');
    const blockedOdd = engine.checkWriteLengthGuard('字'.repeat(101), '字'.repeat(50));
    assert.equal(blockedOdd.ok, false, '50/101 (< 50.5) should be blocked');
}

// 2. End-to-end write length guard in forceRun
{
    const initial100 = '甲'.repeat(100);
    generateRawHandler = async () => initial100;
    const r1 = await engine.forceRun('task', '沛霖内心');
    assert.equal(r1.ok, true, 'initial 100-char write should succeed');
    assert.equal(findChatEntry('沛霖内心')?.content, initial100);

    const short30 = '乙'.repeat(30);
    generateRawHandler = async () => short30;
    const errCountBefore = toastrCalls.error.length;
    const r2 = await engine.forceRun('task', '沛霖内心');
    assert.equal(r2.ok, false, '30-char write (< 50) should fail');
    assert.equal(r2.failed, 1);
    assert.ok(r2.tasks[0].reason.includes('少于上一次的一半'));
    assert.equal(findChatEntry('沛霖内心')?.content, initial100, 'existing 100-char entry must NOT be overwritten');
    assert.ok(toastrCalls.error.length > errCountBefore, 'toastr.error should be notified');
    assert.ok(String(engine.getEngineState().lastError || '').includes('少于上一次的一半'), 'lastError should record guard error');

    const ok60 = '丙'.repeat(60);
    generateRawHandler = async () => ok60;
    const r3 = await engine.forceRun('task', '沛霖内心');
    assert.equal(r3.ok, true, '60-char write (>= 50) should succeed');
    assert.equal(findChatEntry('沛霖内心')?.content, ok60);
}

// 3. Pause / resume auto-scheduling
{
    engine.initEngine();
    assert.equal(engine.getEngineState().armed, true, 'engine should be armed');

    const paused = engine.setTasksPaused(true);
    assert.equal(paused, true);
    assert.equal(engine.getEngineState().paused, true);
    assert.equal(config.getUi().tasksPaused, true);

    const callsBeforePause = aiCalls;
    chat.push({ is_user: false, mes: '暂停期间的新回复' });
    eventSource.emit(eventTypes.MESSAGE_RECEIVED, chat.length - 1);
    await new Promise((r) => setTimeout(r, 1400));
    assert.equal(aiCalls, callsBeforePause, 'AI must NOT be called while tasksPaused is true');

    const resumed = engine.setTasksPaused(false);
    assert.equal(resumed, false);
    assert.equal(engine.getEngineState().paused, false);
    assert.equal(config.getUi().tasksPaused, false);
}

// 4. Abort running task & remaining queue
{
    let releaseTask1;
    let callCountInAbortTest = 0;
    generateRawHandler = async () => {
        callCountInAbortTest++;
        return await new Promise((resolve) => {
            releaseTask1 = () => resolve('应该被丢弃的输出');
        });
    };

    const batchPromise = engine.forceRun('task', '沛霖内心,沛霖生理');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(engine.getEngineState().running, true, 'engine should be running');
    const aborted = engine.abortRunningTasks();
    assert.equal(aborted, true, 'abortRunningTasks should return true while running');

    const result = await batchPromise;
    assert.equal(engine.getEngineState().running, false, 'engine should stop running promptly after abort');
    assert.equal(callCountInAbortTest, 1, 'second queued task must NOT start after abort');
    assert.equal(result.tasks.some((t) => t.aborted === true), true, 'aborted task should be marked aborted');
    assert.equal(findChatEntry('沛霖内心')?.content, '丙'.repeat(60), 'aborted task must NOT overwrite entry');
    assert.equal(findChatEntry('沛霖生理'), undefined, 'second task must NOT have created entry');

    // Also ensure aborting when idle returns false
    assert.equal(engine.abortRunningTasks(), false);
    // Avoid unused warning if promise settled via abort race
    if (releaseTask1) releaseTask1();
}

// 5. Direct ai.callModel abort via AbortSignal
{
    const ac = new AbortController();
    const p = ai.callModel({
        apiCfg: { provider: 'main' },
        genParams: {},
        messages: [{ role: 'user', content: 'hi' }],
        taskLabel: 'abort-test',
        signal: ac.signal,
    });
    generateRawHandler = async () => await new Promise(() => {});
    ac.abort('user_abort');
    await assert.rejects(p, (err) => err?.name === 'UserAbortError');
}

// 6. worldbook.setChatBookName switches chatMetadata binding & rolls back on save failure
{
    await assert.rejects(() => worldbook.setChatBookName('  '), /请选择要绑定的世界书/);

    const callsBefore = saveMetadataCalls;
    const switched = await worldbook.setChatBookName('目标世界书');
    assert.equal(switched, '目标世界书');
    assert.equal(chatMetadata.world_info, '目标世界书');
    assert.equal(saveMetadataCalls, callsBefore + 1);

    saveMetadataHandler = async () => { throw new Error('disk full'); };
    await assert.rejects(() => worldbook.setChatBookName('失败世界书'), /disk full/);
    assert.equal(chatMetadata.world_info, '目标世界书', 'binding must roll back on saveMetadata error');
    saveMetadataHandler = async () => {};
}

console.log('ALL PASS: test-write-guard-and-pause.mjs');
