// Zero-dependency DOM simulation test harness for tiktok_automation.js (Engine v2)
// Run with: node tests/automation_dom_test.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_PATH = path.resolve(__dirname, '../src/TiktokStreakSaver/Resources/Raw/tiktok_automation.js');
const AUTOMATION_SCRIPT = fs.readFileSync(SCRIPT_PATH, 'utf8');

// ── Minimal CSS Selector Matcher (supports common tags, #id, .cls, [attr], *=, i) ──

function splitSelectors(selectorList) {
    const out = [];
    let cur = '';
    let bracketDepth = 0;
    let quote = null;
    for (let i = 0; i < selectorList.length; i++) {
        const ch = selectorList[i];
        if (quote) {
            cur += ch;
            if (ch === quote && selectorList[i - 1] !== '\\') quote = null;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            cur += ch;
            continue;
        }
        if (ch === '[') bracketDepth++;
        if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        if (ch === ',' && bracketDepth === 0) {
            if (cur.trim()) out.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

function matchesSimple(el, part) {
    if (!el || el.nodeType !== 1) return false;
    let s = part.trim();
    if (!s || s === '*') return true;

    // Extract attribute selectors [...]
    const attrs = [];
    s = s.replace(/\[([^\]]+)\]/g, (_, inner) => {
        attrs.push(inner.trim());
        return '';
    });

    // Extract id
    let id = null;
    s = s.replace(/#([a-zA-Z0-9_-]+)/g, (_, m) => {
        id = m;
        return '';
    });

    // Extract classes
    const classes = [];
    s = s.replace(/\.([a-zA-Z0-9_-]+)/g, (_, m) => {
        classes.push(m);
        return '';
    });

    const tag = s.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    if (id !== null && el.getAttribute('id') !== id) return false;
    for (const c of classes) {
        const elClasses = (el.getAttribute('class') || '').split(/\s+/);
        if (!elClasses.includes(c)) return false;
    }

    for (const rawAttr of attrs) {
        const m = rawAttr.match(/^([a-zA-Z0-9_-]+)(?:\s*(\*=|\^=|\$=|=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+(i|I))?)?$/);
        if (!m) return false;
        const name = m[1];
        const op = m[2];
        const expected = m[3] ?? m[4] ?? m[5] ?? '';
        const caseInsensitive = Boolean(m[6]);
        const actual = el.getAttribute(name);
        if (actual === null || actual === undefined) return false;
        if (!op) continue;
        const a = caseInsensitive ? String(actual).toLowerCase() : String(actual);
        const e = caseInsensitive ? String(expected).toLowerCase() : String(expected);
        if (op === '=' && a !== e) return false;
        if (op === '*=' && !a.includes(e)) return false;
        if (op === '^=' && !a.startsWith(e)) return false;
        if (op === '$=' && !a.endsWith(e)) return false;
    }

    return true;
}

function splitDescendantCombinators(selector) {
    const out = [];
    let cur = '';
    let bracketDepth = 0;
    let quote = null;
    for (let i = 0; i < selector.length; i++) {
        const ch = selector[i];
        if (quote) {
            cur += ch;
            if (ch === quote && selector[i - 1] !== '\\') quote = null;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            cur += ch;
            continue;
        }
        if (ch === '[') bracketDepth++;
        if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        if (/\s/.test(ch) && bracketDepth === 0) {
            if (cur.trim()) out.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

function matchesSelector(el, selector) {
    const groups = splitSelectors(selector);
    for (const g of groups) {
        const parts = splitDescendantCombinators(g);
        if (parts.length === 0) continue;
        if (!matchesSimple(el, parts[parts.length - 1])) continue;
        let cur = el.parentElement;
        let idx = parts.length - 2;
        while (cur && idx >= 0) {
            if (matchesSimple(cur, parts[idx])) idx--;
            cur = cur.parentElement;
        }
        if (idx < 0) return true;
    }
    return false;
}

// ── Minimal Fake DOM ─────────────────────────────────────────────────────────

class FakeEvent {
    constructor(type, init = {}) {
        this.type = type;
        this.bubbles = Boolean(init.bubbles);
        this.cancelable = Boolean(init.cancelable);
        this.defaultPrevented = false;
        Object.assign(this, init);
    }
    preventDefault() {
        if (this.cancelable) this.defaultPrevented = true;
    }
}

class FakeElement {
    constructor(tagName, attrs = {}, rect = { left: 0, top: 0, width: 100, height: 40 }) {
        this.nodeType = 1;
        this.tagName = tagName.toUpperCase();
        this.attrs = {};
        for (const [k, v] of Object.entries(attrs)) {
            this.attrs[k.toLowerCase()] = String(v);
        }
        this.children = [];
        this.parentElement = null;
        this._rect = {
            left: rect.left ?? 0,
            top: rect.top ?? 0,
            width: rect.width ?? 100,
            height: rect.height ?? 40
        };
        this._text = '';
        this._value = '';
        this._display = 'block';
        this._visibility = 'visible';
        this._opacity = '1';
        this._listeners = {};
        this.scrollTop = 0;
        this.scrollHeight = this._rect.height;
        this.clientHeight = this._rect.height;
        this.onClick = null;
    }

    appendChild(child) {
        child.parentElement = this;
        this.children.push(child);
        return child;
    }

    removeChild(child) {
        this.children = this.children.filter(c => c !== child);
        child.parentElement = null;
    }

    getAttribute(name) {
        const v = this.attrs[name.toLowerCase()];
        return v === undefined ? null : v;
    }

    setAttribute(name, val) {
        this.attrs[name.toLowerCase()] = String(val);
    }

    get textContent() {
        if (this._text) return this._text;
        return this.children.map(c => c.textContent).join(' ');
    }

    set textContent(val) {
        this._text = String(val ?? '');
    }

    get innerText() {
        return this.textContent;
    }

    get value() {
        return this._value;
    }

    set value(v) {
        this._value = String(v ?? '');
    }

    getBoundingClientRect() {
        return {
            left: this._rect.left,
            top: this._rect.top,
            width: this._rect.width,
            height: this._rect.height,
            right: this._rect.left + this._rect.width,
            bottom: this._rect.top + this._rect.height
        };
    }

    contains(other) {
        let cur = other;
        while (cur) {
            if (cur === this) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    matches(selector) {
        return matchesSelector(this, selector);
    }

    closest(selector) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
            if (matchesSelector(cur, selector)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }

    querySelectorAll(selector) {
        const results = [];
        const walk = (node) => {
            for (const ch of node.children) {
                if (matchesSelector(ch, selector)) results.push(ch);
                walk(ch);
            }
        };
        walk(this);
        return results;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn) {
        if (!this._listeners[type]) this._listeners[type] = [];
        this._listeners[type].push(fn);
    }

    dispatchEvent(ev) {
        let cur = this;
        while (cur) {
            const list = cur._listeners[ev.type] || [];
            for (const fn of list) fn.call(cur, ev);
            if (ev.type === 'click' && cur.onClick) cur.onClick(ev);
            if (!ev.bubbles) break;
            cur = cur.parentElement;
        }
        return !ev.defaultPrevented;
    }

    click() {
        this.dispatchEvent(new FakeEvent('click', { bubbles: true, cancelable: true }));
    }

    focus() { }
    scrollIntoView() { }
}

// ── Deterministic Virtual Timer Harness ──────────────────────────────────────

function createEnv({ url = 'https://www.tiktok.com/messages?lang=en', target, config = null, viewportWidth = 1920, viewportHeight = 1080, setupDom }) {
    const body = new FakeElement('body', {}, { left: 0, top: 0, width: viewportWidth, height: viewportHeight });
    const logs = [];
    let result = null;

    let now = 0;
    let nextTimerId = 1;
    const timers = [];

    const setTimeoutFake = (fn, delay = 0) => {
        const id = nextTimerId++;
        timers.push({ id, at: now + Math.max(0, delay), fn, cancelled: false });
        return id;
    };
    const clearTimeoutFake = (id) => {
        const t = timers.find(x => x.id === id);
        if (t) t.cancelled = true;
    };

    const document = {
        readyState: 'complete',
        title: 'TikTok Messages',
        body,
        documentElement: body,
        activeElement: null,
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        querySelector: (sel) => body.querySelector(sel),
        createRange: () => ({ selectNodeContents() { }, collapse() { } }),
        execCommand: (cmd, _show, val) => {
            if (cmd === 'insertText' && document.activeElement) {
                document.activeElement.textContent += val;
                return true;
            }
            return false;
        }
    };

    class FakeDataTransfer {
        constructor() { this.store = {}; }
        setData(k, v) { this.store[k] = v; }
        getData(k) { return this.store[k] || ''; }
    }

    class FakeClipboardEvent extends FakeEvent {
        constructor(type, init = {}) {
            super(type, init);
            this.clipboardData = init.clipboardData;
        }
    }

    const windowObj = {
        location: { href: url },
        innerWidth: viewportWidth,
        innerHeight: viewportHeight,
        screen: { width: viewportWidth, height: viewportHeight },
        document,
        Event: FakeEvent,
        PointerEvent: FakeEvent,
        MouseEvent: FakeEvent,
        KeyboardEvent: FakeEvent,
        InputEvent: FakeEvent,
        ClipboardEvent: FakeClipboardEvent,
        DataTransfer: FakeDataTransfer,
        getComputedStyle: (el) => ({
            display: el._display,
            visibility: el._visibility,
            opacity: el._opacity
        }),
        getSelection: () => ({ removeAllRanges() { }, addRange() { } }),
        __STREAK_TARGET__: target,
        __STREAK_CONFIG__: config
    };

    // Hook focus to track activeElement for execCommand simulation
    const origFocus = FakeElement.prototype.focus;
    FakeElement.prototype.focus = function () {
        document.activeElement = this;
        origFocus.call(this);
    };

    const hooks = setupDom({ body, document, window: windowObj, setTimeoutFake });

    const sandbox = {
        window: windowObj,
        document,
        navigator: { userAgent: 'Chrome/135', platform: 'Win32' },
        screen: windowObj.screen,
        console: { log: () => { } },
        Event: FakeEvent,
        PointerEvent: FakeEvent,
        MouseEvent: FakeEvent,
        KeyboardEvent: FakeEvent,
        InputEvent: FakeEvent,
        ClipboardEvent: FakeClipboardEvent,
        DataTransfer: FakeDataTransfer,
        setTimeout: setTimeoutFake,
        clearTimeout: clearTimeoutFake,
        StreakApp: {
            log: (m) => logs.push(m),
            onMessageSent: (u, ok, err) => {
                result = { username: u, success: ok, error: err };
            }
        }
    };

    vm.createContext(sandbox);
    vm.runInContext(AUTOMATION_SCRIPT, sandbox, { filename: 'tiktok_automation.js' });

    // Pump virtual timers until completion or maxMs
    let ticks = 0;
    while (!result && ticks < 2000) {
        const active = timers.filter(t => !t.cancelled);
        if (active.length === 0) break;
        active.sort((a, b) => a.at - b.at);
        const next = active[0];
        if (next.at > 45000) break;
        next.cancelled = true;
        now = next.at;
        next.fn();
        ticks++;
    }

    return { result, logs, hooks, body };
}

// ── Test Suite ───────────────────────────────────────────────────────────────

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('Scenario 1: 2026 Broken DOM (side-nav self ID + 125 nested nodes + no ChatHeader + Lexical clear verify)', () => {
    const clickedRows = [];
    const sentMessages = [];

    const { result, logs } = createEnv({
        target: { userName: 'coldcoldicebear', message: 'Hey streak!', isGroup: false },
        setupDom: ({ body }) => {
            // Left side-nav rail with logged-in numeric profile link (user's exact bug: 7685000957340025877)
            const sideNav = new FakeElement('div', { 'data-e2e': 'side-nav-container', class: 'css-nav1' }, { left: 0, top: 0, width: 220, height: 1080 });
            const selfLink = new FakeElement('a', { href: '/@7685000957340025877', 'data-e2e': 'side-nav-profile' }, { left: 16, top: 400, width: 180, height: 40 });
            sideNav.appendChild(selfLink);
            body.appendChild(sideNav);

            // Conversation list wrapper containing 25 rows, EACH with 4 nested [data-e2e*="conversation"] elements (= 125 raw nodes!)
            const listWrap = new FakeElement('div', { 'data-e2e': 'conversation-list', class: 'css-list' }, { left: 220, top: 0, width: 320, height: 900 });
            listWrap.scrollHeight = 1600;
            listWrap.clientHeight = 900;
            body.appendChild(listWrap);

            // Right pane with NO ChatHeader class or data-e2e at all!
            const rightPane = new FakeElement('div', { class: 'css-19x8z' }, { left: 540, top: 0, width: 1380, height: 1080 });
            const obfuscatedTopBar = new FakeElement('div', { class: 'css-top99' }, { left: 560, top: 16, width: 1300, height: 64 });
            const activeHeaderLink = new FakeElement('a', { href: '/@initial_user' }, { left: 620, top: 32, width: 160, height: 28 });
            obfuscatedTopBar.appendChild(activeHeaderLink);
            rightPane.appendChild(obfuscatedTopBar);

            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox', 'data-lexical-editor': 'true' }, { left: 580, top: 960, width: 1100, height: 44 });
            const sendBtn = new FakeElement('button', { 'aria-label': 'Send message' }, { left: 1710, top: 964, width: 48, height: 36 });
            sendBtn.onClick = () => {
                if (composer.textContent.trim().length > 0) {
                    const txt = composer.textContent.trim();
                    sentMessages.push(txt);
                    composer.textContent = ''; // Simulate TikTok clearing input on successful send
                    const bubble = new FakeElement('div', { 'data-e2e': 'message-item' }, { left: 900, top: 700, width: 300, height: 40 });
                    bubble.textContent = txt;
                    rightPane.appendChild(bubble);
                }
            };
            rightPane.appendChild(composer);
            rightPane.appendChild(sendBtn);
            body.appendChild(rightPane);

            for (let i = 1; i <= 25; i++) {
                const top = i * 60;
                const rowHandle = i === 6 ? 'coldcoldicebear' : `friend_${i}`;
                const row = new FakeElement('div', { 'data-e2e': 'conversation-item-wrapper', class: 'css-row' }, { left: 224, top, width: 300, height: 56 });
                const inner1 = new FakeElement('div', { 'data-e2e': 'conversation-inner-a' }, { left: 224, top, width: 290, height: 54 });
                const inner2 = new FakeElement('div', { 'data-e2e': 'conversation-inner-b' }, { left: 224, top, width: 280, height: 50 });
                const inner3 = new FakeElement('span', { 'data-e2e': 'conversation-title' }, { left: 280, top: top + 6, width: 200, height: 30 });
                inner3.textContent = `User ${i}`;
                inner2.appendChild(inner3);
                inner1.appendChild(inner2);
                row.appendChild(inner1);
                row.onClick = () => {
                    clickedRows.push(i);
                    activeHeaderLink.setAttribute('href', `/@${rowHandle}`);
                };
                listWrap.appendChild(row);
            }
            return {};
        }
    });

    assert.equal(result.success, true, `Expected success, got: ${JSON.stringify(result)}\nLogs:\n${logs.join('\n')}`);
    assert.deepEqual(sentMessages, ['Hey streak!']);
    assert.ok(logs.some(l => l.includes('Excluding logged-in handle(s): 7685000957340025877')), 'Self handle should be excluded');
    assert.ok(logs.some(l => l.includes('25 rows') && l.includes('deduped')), 'Should deduplicate nested conversation nodes to 25 rows');
    assert.ok(logs.some(l => l.includes('tier2-geo-header-link')), 'Should resolve header geometrically without ChatHeader class');
    assert.ok(clickedRows.includes(6), 'Should click row 6');
    assert.equal(clickedRows.length, 6, 'Should stop right after matching row 6');
});

test('Scenario 2: React Fiber pre-click fast-path jumps directly to row #18 and sends via Draft.js _onPaste', () => {
    const clickedRows = [];
    let draftUsed = false;

    const { result, logs } = createEnv({
        target: { userName: 'icethetict', message: 'yo streak', isGroup: false },
        setupDom: ({ body }) => {
            const listWrap = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-list' }, { left: 220, top: 0, width: 320, height: 1200 });
            body.appendChild(listWrap);

            const rightPane = new FakeElement('div', {}, { left: 540, top: 0, width: 1380, height: 1080 });
            const headerLink = new FakeElement('a', { href: '/@nobody' }, { left: 600, top: 24, width: 180, height: 30 });
            rightPane.appendChild(headerLink);

            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 1000, height: 40 });
            composer['__reactFiber$draft'] = {
                stateNode: {
                    editor: {},
                    focus: () => { },
                    _onPaste: (ev) => {
                        draftUsed = true;
                        composer.textContent = ev.clipboardData.getData('text/plain');
                    }
                },
                return: null
            };
            const sendBtn = new FakeElement('button', { 'data-e2e': 'message-send' }, { left: 1650, top: 960, width: 44, height: 40 });
            sendBtn.onClick = () => {
                const txt = composer.textContent.trim();
                composer.textContent = '';
                const bubble = new FakeElement('div', { 'data-e2e': 'message-item' }, { left: 900, top: 700, width: 300, height: 40 });
                bubble.textContent = txt;
                rightPane.appendChild(bubble);
            };
            rightPane.appendChild(composer);
            rightPane.appendChild(sendBtn);
            body.appendChild(rightPane);

            for (let i = 1; i <= 20; i++) {
                const handle = i === 18 ? 'icethetict' : `other_${i}`;
                const row = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-item' }, { left: 224, top: i * 52, width: 300, height: 50 });
                row['__reactFiber$row'] = {
                    memoizedProps: { conversation: { peerUser: { uniqueId: handle }, isGroup: false } },
                    return: null
                };
                row.onClick = () => {
                    clickedRows.push(i);
                    headerLink.setAttribute('href', `/@${handle}`);
                };
                listWrap.appendChild(row);
            }
            return {};
        }
    });

    assert.equal(result.success, true, `Expected success, got: ${JSON.stringify(result)}`);
    assert.deepEqual(clickedRows, [18], 'Should jump directly to row 18 without clicking rows 1..17');
    assert.equal(draftUsed, true, 'Should send via Draft.js _onPaste');
    assert.ok(logs.some(l => l.includes('[PRE-CLICK] MATCH @icethetict')));
});

test('Scenario 3: Skeleton loader (side-nav-skeleton) clears after 5.5s, adaptive polling waits and succeeds', () => {
    let sent = false;

    const { result, logs } = createEnv({
        target: { userName: 'patientfriend', message: 'Streak!', isGroup: false },
        setupDom: ({ body, setTimeoutFake }) => {
            const skeleton = new FakeElement('div', { 'data-e2e': 'side-nav-skeleton' }, { left: 0, top: 0, width: 220, height: 1080 });
            body.appendChild(skeleton);

            // Simulate slow 4G hydration finishing at 5500ms
            setTimeoutFake(() => {
                skeleton._display = 'none';
                const listWrap = new FakeElement('div', { 'data-e2e': 'chat-list' }, { left: 220, top: 0, width: 320, height: 900 });
                const row = new FakeElement('div', { 'data-e2e': 'conversation-item' }, { left: 224, top: 60, width: 300, height: 56 });
                const rightHeader = new FakeElement('div', { 'data-e2e': 'chat-header' }, { left: 560, top: 20, width: 900, height: 60 });
                const link = new FakeElement('a', { href: '/@someone_else' }, { left: 600, top: 30, width: 120, height: 24 });
                rightHeader.appendChild(link);

                const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 900, height: 40 });
                const sendBtn = new FakeElement('button', { 'aria-label': 'Send' }, { left: 1520, top: 960, width: 44, height: 40 });
                sendBtn.onClick = () => {
                    const txt = composer.textContent.trim();
                    sent = txt === 'Streak!';
                    composer.textContent = '';
                    const bubble = new FakeElement('div', { 'data-e2e': 'message-item' }, { left: 900, top: 700, width: 300, height: 40 });
                    bubble.textContent = txt;
                    body.appendChild(bubble);
                };

                row.onClick = () => {
                    link.setAttribute('href', '/@patientfriend');
                };

                listWrap.appendChild(row);
                body.appendChild(listWrap);
                body.appendChild(rightHeader);
                body.appendChild(composer);
                body.appendChild(sendBtn);
            }, 5500);

            return {};
        }
    });

    assert.equal(result.success, true, `Expected success after skeleton, got: ${JSON.stringify(result)}`);
    assert.equal(sent, true);
    assert.ok(logs.some(l => l.includes('skeleton=true')));
});

test('Scenario 4: Group chat matching skips DMs and matches substring "Squad 🔥"', () => {
    const clicked = [];
    let sent = '';

    const { result } = createEnv({
        target: { userName: 'Squad 🔥', message: 'Daily fire', isGroup: true },
        setupDom: ({ body }) => {
            const listWrap = new FakeElement('div', {}, { left: 220, top: 0, width: 320, height: 900 });
            const dmRow = new FakeElement('div', { 'data-e2e': 'conversation-item' }, { left: 224, top: 60, width: 300, height: 56 });
            dmRow.appendChild(new FakeElement('a', { href: '/@regular_dm' }, { left: 230, top: 64, width: 200, height: 30 }));
            const grpRow = new FakeElement('div', { 'data-e2e': 'conversation-item' }, { left: 224, top: 120, width: 300, height: 56 });
            grpRow.textContent = 'Our Squad 🔥';

            const header = new FakeElement('div', { 'data-e2e': 'chat-header' }, { left: 560, top: 16, width: 1000, height: 60 });
            header.appendChild(new FakeElement('img', {}, { left: 570, top: 20, width: 32, height: 32 }));
            header.appendChild(new FakeElement('img', {}, { left: 590, top: 20, width: 32, height: 32 }));
            const titleEl = new FakeElement('span', {}, { left: 640, top: 26, width: 240, height: 24 });
            header.appendChild(titleEl);

            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 900, height: 40 });
            const sendBtn = new FakeElement('button', { 'aria-label': 'Send' }, { left: 1500, top: 960, width: 44, height: 40 });
            sendBtn.onClick = () => {
                sent = composer.textContent.trim();
                composer.textContent = '';
                const bubble = new FakeElement('div', { 'data-e2e': 'message-item' }, { left: 900, top: 700, width: 300, height: 40 });
                bubble.textContent = sent;
                body.appendChild(bubble);
            };

            dmRow.onClick = () => clicked.push('dm');
            grpRow.onClick = () => {
                clicked.push('group');
                titleEl.textContent = 'Our Squad 🔥 5 members';
            };

            listWrap.appendChild(dmRow);
            listWrap.appendChild(grpRow);
            body.appendChild(listWrap);
            body.appendChild(header);
            body.appendChild(composer);
            body.appendChild(sendBtn);
            return {};
        }
    });

    assert.equal(result.success, true, `Expected group success, got: ${JSON.stringify(result)}`);
    assert.deepEqual(clicked, ['group'], 'DM row should be skipped in group mode');
    assert.equal(sent, 'Daily fire');
});

test('Scenario 5: Visible CAPTCHA overlay triggers immediate [TERMINAL:CAPTCHA] fast-abort', () => {
    let rowClicked = false;

    const { result } = createEnv({
        target: { userName: 'alice', message: 'hi', isGroup: false },
        setupDom: ({ body }) => {
            const captcha = new FakeElement('div', { id: 'captcha-verify-image', class: 'captcha_verify_container' }, { left: 500, top: 200, width: 350, height: 300 });
            const row = new FakeElement('div', { 'data-e2e': 'conversation-item' }, { left: 224, top: 60, width: 300, height: 56 });
            row.onClick = () => { rowClicked = true; };
            body.appendChild(captcha);
            body.appendChild(row);
            return {};
        }
    });

    assert.equal(result.success, false);
    assert.ok(result.error.includes('[TERMINAL:CAPTCHA]'), `Expected terminal captcha marker, got: ${result.error}`);
    assert.equal(rowClicked, false, 'Must NOT click rows when CAPTCHA is visible');
});

test('Scenario 6: Unconfirmed send (composer stays populated) reports failure instead of false-positive success', () => {
    const { result } = createEnv({
        target: { userName: 'bob', message: 'stuck message', isGroup: false },
        setupDom: ({ body }) => {
            const listWrap = new FakeElement('div', {}, { left: 220, top: 0, width: 320, height: 900 });
            const row = new FakeElement('div', { 'data-e2e': 'conversation-item' }, { left: 224, top: 60, width: 300, height: 56 });
            row.appendChild(new FakeElement('a', { href: '/@bob' }, { left: 230, top: 64, width: 120, height: 30 }));
            const header = new FakeElement('div', { 'data-e2e': 'chat-header' }, { left: 560, top: 16, width: 900, height: 60 });
            header.appendChild(new FakeElement('a', { href: '/@bob' }, { left: 600, top: 28, width: 120, height: 24 }));
            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 900, height: 40 });
            const sendBtn = new FakeElement('button', { 'aria-label': 'Send' }, { left: 1500, top: 960, width: 44, height: 40 });
            // Intentionally do NOT clear composer text on click or Enter!

            listWrap.appendChild(row);
            body.appendChild(listWrap);
            body.appendChild(header);
            body.appendChild(composer);
            body.appendChild(sendBtn);
            return {};
        }
    });

    assert.equal(result.success, false, 'Must fail when composer does not clear');
    assert.ok(result.error.toLowerCase().includes('not confirmed'), `Unexpected error: ${result.error}`);
});

test('Scenario 7: High-DPI 5400x3037 CSS-pixel rows (304px wide) + inbox exclusion + telemetry/WS noise guard', () => {
    const { result, logs } = createEnv({
        viewportWidth: 5400,
        viewportHeight: 3037,
        target: { userName: 'ngapajal', message: 'Hey! Keeping our streak alive!', isGroup: false },
        setupDom: ({ body, window }) => {
            window.WebSocket = function () { };
            window.WebSocket.prototype.send = () => { };
            const ws = new window.WebSocket();
            window.fetch = () => ({ then: (cb) => { if (cb) cb({ status: 200 }); return { then: () => ({ catch: () => { } }) }; } });

            // Notification drawer link inside inbox-list-item MUST NOT be added to selfHandles!
            const inboxItem = new FakeElement('div', { 'data-e2e': 'inbox-list-item' }, { left: 80, top: 200, width: 280, height: 60 });
            inboxItem.appendChild(new FakeElement('a', { href: '/@lego_mlbb' }, { left: 100, top: 210, width: 120, height: 30 }));
            body.appendChild(inboxItem);

            // Real TikTok CSS pixel dimensions (SetInitialScale(100)): 304px wide conversation row even on 5400x3037!
            const listWrap = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-list' }, { left: 240, top: 0, width: 320, height: 900 });
            const row = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-item' }, { left: 248, top: 120, width: 304, height: 72 });
            const rightHeader = new FakeElement('div', {}, { left: 560, top: 20, width: 1200, height: 64 });
            const headerLink = new FakeElement('a', { href: '/@initial' }, { left: 600, top: 36, width: 200, height: 28 });
            rightHeader.appendChild(headerLink);

            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 900, height: 44 });
            const sendBtn = new FakeElement('button', { 'aria-label': 'Send' }, { left: 1500, top: 964, width: 44, height: 36 });
            // Simulate exact false-positive + telemetry noise: input clears, telemetry POST + WS ping fire, NO bubble, NO im send POST!
            sendBtn.onClick = () => {
                composer.textContent = '';
                window.fetch('https://mcs-sg.tiktokv.com/v1/list', { method: 'POST' });
                window.fetch('https://im-api-sg.tiktok.com/v2/message/get_by_user_init', { method: 'POST' });
                ws.send('heartbeat');
            };
            row.onClick = () => {
                headerLink.setAttribute('href', '/@ngapajal');
            };

            listWrap.appendChild(row);
            body.appendChild(listWrap);
            body.appendChild(rightHeader);
            body.appendChild(composer);
            body.appendChild(sendBtn);
            return {};
        }
    });

    assert.equal(result.success, false, `Must reject false-positive clear with only telemetry/WS noise! Logs:\n${logs.join('\n')}`);
    assert.ok(result.error.toLowerCase().includes('without outgoing bubble or im send request'), `Unexpected error: ${result.error}`);
    assert.ok(logs.some(l => l.includes('1 rows via primary: [data-e2e="dm-new-conversation-item"]')), `304px row on 5400px viewport must be found! Logs:\n${logs.join('\n')}`);
    assert.ok(!logs.some(l => l.includes('lego_mlbb')), 'Notification inbox link lego_mlbb must NOT be blacklisted as self');
});

test('Scenario 8: High-DPI 5400x3037 CSS-pixel rows + real IM send fetch + outgoing bubble confirms delivery', () => {
    let fetchFinishedAt = -1;
    let settledLogFound = false;

    const { result, logs } = createEnv({
        viewportWidth: 5400,
        viewportHeight: 3037,
        target: { userName: 'ngapajal', message: 'Hey! Keeping our streak alive! 🔥', isGroup: false },
        setupDom: ({ body, window, setTimeoutFake }) => {
            window.fetch = (url, opts) => {
                let onResolve;
                const p = {
                    then: (cb) => {
                        onResolve = cb;
                        return { then: () => ({ catch: () => { } }) };
                    }
                };
                // Simulate slow 1500ms ByteDance IM POST request
                setTimeoutFake(() => {
                    fetchFinishedAt = Date.now();
                    if (onResolve) onResolve({ status: 200, clone: () => ({ json: () => Promise.resolve({ status_code: 0 }) }) });
                }, 1500);
                return p;
            };

            const listWrap = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-list' }, { left: 240, top: 0, width: 320, height: 900 });
            const row = new FakeElement('div', { 'data-e2e': 'dm-new-conversation-item' }, { left: 248, top: 120, width: 304, height: 72 });
            const rightHeader = new FakeElement('div', {}, { left: 560, top: 20, width: 1200, height: 64 });
            const headerLink = new FakeElement('a', { href: '/@initial' }, { left: 600, top: 36, width: 200, height: 28 });
            rightHeader.appendChild(headerLink);

            const composer = new FakeElement('div', { contenteditable: 'true', role: 'textbox' }, { left: 580, top: 960, width: 900, height: 44 });
            composer['__reactFiber$draft'] = {
                stateNode: {
                    editor: {},
                    focus: () => { },
                    _onPaste: (ev) => {
                        composer.textContent = ev.clipboardData.getData('text/plain');
                    }
                },
                return: null
            };
            const sendBtn = new FakeElement('button', { 'aria-label': 'Send' }, { left: 1500, top: 964, width: 44, height: 36 });
            sendBtn.onClick = () => {
                const txt = composer.textContent.trim();
                composer.textContent = '';
                const bubble = new FakeElement('div', { 'data-e2e': 'message-item' }, { left: 900, top: 700, width: 320, height: 44 });
                bubble.textContent = txt;
                body.appendChild(bubble);
                window.fetch('https://im-api-sg.tiktok.com/v1/message/send', { method: 'POST' });
            };
            row.onClick = () => {
                headerLink.setAttribute('href', '/@ngapajal');
            };

            listWrap.appendChild(row);
            body.appendChild(listWrap);
            body.appendChild(rightHeader);
            body.appendChild(composer);
            body.appendChild(sendBtn);
            return {};
        }
    });

    settledLogFound = logs.some(l => l.includes('[SEND] Delivery confirmed') && l.includes('newBubbles=1') && l.includes('imHttp=1'));
    assert.equal(result.success, true, `Expected delivery success, got: ${JSON.stringify(result)}\nLogs:\n${logs.join('\n')}`);
    assert.ok(fetchFinishedAt > 0, 'Async fetch should have completed before reporting success');
    assert.ok(settledLogFound, `Expected bubble+IM HTTP confirmation log! Logs:\n${logs.join('\n')}`);
    assert.ok(logs.some(l => l.includes('[NET] im-send fetch done HTTP 200')), 'Tracker should log IM send HTTP 200 completion');
});

// ── Runner ───────────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
for (const t of tests) {
    try {
        t.fn();
        console.log(`PASS  ${t.name}`);
        passed++;
    } catch (err) {
        console.error(`FAIL  ${t.name}`);
        console.error(`      ${err.message}`);
        failed++;
    }
}

console.log(`\nSummary: ${passed}/${tests.length} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
