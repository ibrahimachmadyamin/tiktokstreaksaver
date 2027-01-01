// TikTok Streak Saver — Automation Engine v4
// Multi-layered, CSS-pixel-accurate, strict IM-send/bubble-verified DOM + React Fiber automation script for TikTok Web DM.
// NOTE: Compatible with remote hot-patching via window.__STREAK_TARGET__ and window.__STREAK_CONFIG__.

(function () {
    'use strict';

    var ENGINE_VERSION = 4;
    var runId = (window.__STREAK_RUN_ID__ || 0) + 1;
    window.__STREAK_RUN_ID__ = runId;

    var isStaleRun = function () {
        return window.__STREAK_RUN_ID__ !== runId;
    };

    var safeTimeout = function (fn, delay) {
        return setTimeout(function () {
            if (isStaleRun()) return;
            try {
                fn();
            } catch (e) {
                reportError('Runtime exception: ' + (e && e.message ? e.message : String(e)));
            }
        }, delay);
    };

    // ── Target & Config Resolution ───────────────────────────────────────────

    var targetObj = (window.__STREAK_TARGET__ && typeof window.__STREAK_TARGET__ === 'object')
        ? window.__STREAK_TARGET__
        : null;

    var rawUserName = targetObj && typeof targetObj.userName === 'string'
        ? targetObj.userName
        : '[UserName]';
    var message = targetObj && typeof targetObj.message === 'string'
        ? targetObj.message
        : '[Message]';
    var isGroup = targetObj
        ? Boolean(targetObj.isGroup)
        : ('[IsGroup]' === 'true');

    // Clear target immediately so a subsequent manual call never reuses stale data.
    try { window.__STREAK_TARGET__ = null; } catch (e) { }

    var userName = String(rawUserName || '').trim();
    if (userName.charAt(0) === '@') {
        userName = userName.substring(1);
    }

    var DEFAULT_CONFIG = {
        readyPollMs: 750,
        readyTimeoutMs: 22000,
        loginGraceMs: 4000,
        chatSwitchPollMs: 250,
        chatSwitchTimeoutMs: 2500,
        maxScrollAttempts: 50,
        scrollWaitMs: 1800,
        sendVerifyPollMs: 300,
        sendVerifyTimeoutMs: 7500,
        sendSettleMs: 2200,
        nativeClickFallbackDelayMs: 600,
        enterFallbackDelayMs: 1200,
        composerButtonProximityY: 260,
        leftNavMaxX: 200,
        listPaneMaxX: 900,
        headerMaxY: 260,
        rowMinHeight: 28,
        rowMaxHeight: 220,
        rowMinWidth: 110,
        rowDedupeBandY: 10,
        rowSelectorsPrimary: [
            '[data-e2e="dm-new-conversation-item"]',
            '[data-e2e="conversation-item"]',
            '[data-e2e="chat-list-item"]',
            'li[data-e2e*="conversation"]',
            '[role="listitem"][data-e2e*="conversation"]'
        ],
        rowSelectorsFallback: [
            '[data-e2e*="dm-new-conversation"]',
            '[data-e2e*="conversation-item"]',
            '[data-e2e*="chat-list-item"]',
            '[data-e2e*="conversation"]',
            '[data-e2e*="chat-item"]',
            'a[href*="/messages/"]',
            '[class*="ConversationItem"]',
            '[class*="LiInboxItem"]'
        ],
        headerSelectors: [
            '[data-e2e="chat-header"]',
            '[data-e2e*="chat-header"]',
            '[data-e2e*="message-header"]',
            '[class*="ChatHeader"]',
            '[class*="chatHeader"]',
            '[class*="DivChatHeader"]'
        ],
        composerSelectors: [
            '[data-e2e*="input"] [contenteditable="true"]',
            '[data-e2e*="message-input"] [contenteditable="true"]',
            '[data-e2e*="chat-input"] [contenteditable="true"]',
            '[data-lexical-editor="true"]',
            '[class*="DraftEditor-editorContainer"] [contenteditable="true"]',
            '[class*="DraftEditor-root"] [contenteditable="true"]',
            'div[contenteditable="true"][role="textbox"]',
            'div[contenteditable="true"]',
            'textarea[data-e2e*="input"]',
            'textarea'
        ],
        sendButtonSelectors: [
            '[data-e2e="message-send"]',
            '[data-e2e*="send-btn"]',
            '[data-e2e*="send-button"]',
            '[data-e2e*="send"]',
            '[data-e2e*="Send"]',
            'button[aria-label*="Send"]',
            'button[aria-label*="send"]',
            '[role="button"][aria-label*="Send"]',
            '[role="button"][aria-label*="send"]',
            'button[type="submit"]'
        ],
        captchaSelectors: [
            '#captcha-verify-image',
            '.captcha_verify_container',
            '[id*="captcha"]',
            '[class*="captcha_verify"]',
            'iframe[src*="captcha"]'
        ],
        loginModalSelectors: [
            '[data-e2e*="login-modal"]',
            '#loginContainer',
            '[class*="LoginContainer"]'
        ],
        skeletonSelectors: [
            '[data-e2e*="skeleton"]',
            '[class*="Skeleton"]',
            '[class*="skeleton"]'
        ],
        selfNavSelectors: [
            '[data-e2e*="side-nav"]',
            '[data-e2e*="nav-"]',
            '[data-e2e="profile-icon"]',
            'nav'
        ]
    };

    var mergeConfig = function (base, override) {
        var out = {};
        var key;
        for (key in base) {
            if (Object.prototype.hasOwnProperty.call(base, key)) {
                out[key] = base[key];
            }
        }
        if (override && typeof override === 'object') {
            for (key in override) {
                if (Object.prototype.hasOwnProperty.call(override, key) && override[key] !== undefined && override[key] !== null) {
                    out[key] = override[key];
                }
            }
        }
        return out;
    };

    var CFG = mergeConfig(DEFAULT_CONFIG, window.__STREAK_CONFIG__);

    var reported = false;
    var found = false;
    var chatItems = [];
    var chatIndex = 0;
    var scrollAttempts = 0;
    var checkedUsernames = {};
    var checkedRowKeys = {};
    var selfHandles = {};
    var newItemsFound = 0;
    var rightPaneLeft = 480;
    var lastOpenedSignature = '';
    var listContainerCache = null;

    // ── Non-Invasive Outbound IM Send & WebSocket Tracker ────────────────────

    var ensureNetworkTracker = function () {
        var existing = window.__STREAK_NET_TRACKER__;
        if (existing && existing.version === 4) return existing;
        // Re-wrap cleanly if an older Engine v3 tracker was installed on this page session.
        var tracker = existing || {
            httpPostCount: 0,
            wsSentCount: 0,
            inFlightCount: 0,
            hardFailures: [],
            events: []
        };
        tracker.version = 4;
        tracker.imSendPostCount = tracker.imSendPostCount || 0;
        tracker.wsSendActiveWindow = false;
        window.__STREAK_NET_TRACKER__ = tracker;

        var isNoiseEndpoint = function (url) {
            return /monitor_browser|mcs[-.]|mon[-.]|mssdk|get_by_user|screen_time|app_open_times|popup\/display|eligibility|collect\/batch|web\/report/i.test(String(url || ''));
        };

        var isImSendEndpoint = function (url) {
            var u = String(url || '');
            if (isNoiseEndpoint(u)) return false;
            return /(im-api[^/]*\/v\d+\/message\/send|\/api\/im\/.*send|\/im\/.*send|\/message\/send|send_message)/i.test(u);
        };

        var pushEvent = function (msg) {
            tracker.events.push(msg);
            if (tracker.events.length > 40) tracker.events.shift();
            log(msg);
        };

        if (!window.__STREAK_NET_WRAPPED_V4__) {
            window.__STREAK_NET_WRAPPED_V4__ = true;

            try {
                if (typeof window.fetch === 'function') {
                    var origFetch = window.fetch.__streakOrig || window.fetch;
                    var wrappedFetch = function () {
                        var args = arguments;
                        var req = args[0];
                        var opts = args[1] || {};
                        var url = typeof req === 'string' ? req : (req && req.url ? req.url : '');
                        var method = String((opts && opts.method) || (req && req.method) || 'GET').toUpperCase();
                        var trackIt = (method === 'POST' || method === 'PUT') && isImSendEndpoint(url);

                        if (trackIt) {
                            tracker.httpPostCount++;
                            tracker.imSendPostCount++;
                            tracker.inFlightCount++;
                            pushEvent('[NET] im-send fetch start ' + method + ' ' + String(url).substring(0, 80));
                        }

                        var promise = origFetch.apply(this, args);
                        if (trackIt && promise && typeof promise.then === 'function') {
                            promise.then(function (resp) {
                                tracker.inFlightCount = Math.max(0, tracker.inFlightCount - 1);
                                var status = resp && typeof resp.status === 'number' ? resp.status : 0;
                                if (status >= 400) {
                                    tracker.hardFailures.push('HTTP ' + status + ' ' + String(url).substring(0, 60));
                                    pushEvent('[NET] im-send fetch fail HTTP ' + status);
                                } else {
                                    pushEvent('[NET] im-send fetch done HTTP ' + status);
                                    try {
                                        if (resp && typeof resp.clone === 'function') {
                                            resp.clone().json().then(function (json) {
                                                if (json && typeof json.status_code === 'number' && json.status_code !== 0) {
                                                    tracker.hardFailures.push('status_code=' + json.status_code);
                                                    pushEvent('[NET] im-send error status_code=' + json.status_code);
                                                }
                                            }).catch(function () { });
                                        }
                                    } catch (e) { }
                                }
                            }, function (err) {
                                tracker.inFlightCount = Math.max(0, tracker.inFlightCount - 1);
                                tracker.hardFailures.push('Network error: ' + (err && err.message ? err.message : 'fetch rejected'));
                                pushEvent('[NET] im-send fetch rejected');
                            });
                        }
                        return promise;
                    };
                    wrappedFetch.__streakOrig = origFetch;
                    window.fetch = wrappedFetch;
                }
            } catch (e) { }

            try {
                if (typeof window.XMLHttpRequest === 'function' && window.XMLHttpRequest.prototype) {
                    var origOpen = window.XMLHttpRequest.prototype.open.__streakOrig || window.XMLHttpRequest.prototype.open;
                    var origSend = window.XMLHttpRequest.prototype.send.__streakOrig || window.XMLHttpRequest.prototype.send;
                    var wrappedOpen = function (method, url) {
                        this.__streakMethod = String(method || 'GET').toUpperCase();
                        this.__streakUrl = String(url || '');
                        return origOpen.apply(this, arguments);
                    };
                    var wrappedSend = function () {
                        var xhr = this;
                        var method = xhr.__streakMethod || 'GET';
                        var url = xhr.__streakUrl || '';
                        var trackIt = (method === 'POST' || method === 'PUT') && isImSendEndpoint(url);
                        if (trackIt) {
                            tracker.httpPostCount++;
                            tracker.imSendPostCount++;
                            tracker.inFlightCount++;
                            pushEvent('[NET] im-send xhr start ' + method + ' ' + url.substring(0, 80));
                            var onDone = function () {
                                tracker.inFlightCount = Math.max(0, tracker.inFlightCount - 1);
                                if (xhr.status >= 400) {
                                    tracker.hardFailures.push('XHR HTTP ' + xhr.status);
                                    pushEvent('[NET] im-send xhr fail HTTP ' + xhr.status);
                                } else {
                                    pushEvent('[NET] im-send xhr done HTTP ' + xhr.status);
                                }
                            };
                            if (typeof xhr.addEventListener === 'function') {
                                xhr.addEventListener('loadend', onDone, { once: true });
                            }
                        }
                        return origSend.apply(this, arguments);
                    };
                    wrappedOpen.__streakOrig = origOpen;
                    wrappedSend.__streakOrig = origSend;
                    window.XMLHttpRequest.prototype.open = wrappedOpen;
                    window.XMLHttpRequest.prototype.send = wrappedSend;
                }
            } catch (e) { }

            try {
                if (typeof window.WebSocket === 'function' && window.WebSocket.prototype && typeof window.WebSocket.prototype.send === 'function') {
                    var origWsSend = window.WebSocket.prototype.send.__streakOrig || window.WebSocket.prototype.send;
                    var wrappedWsSend = function () {
                        if (tracker.wsSendActiveWindow) {
                            tracker.wsSentCount++;
                            pushEvent('[NET] ws frame sent during send window (#' + tracker.wsSentCount + ')');
                        }
                        return origWsSend.apply(this, arguments);
                    };
                    wrappedWsSend.__streakOrig = origWsSend;
                    window.WebSocket.prototype.send = wrappedWsSend;
                }
            } catch (e) { }
        }

        return tracker;
    };

    var setWsSendWindow = function (active) {
        ensureNetworkTracker().wsSendActiveWindow = Boolean(active);
    };

    var snapshotNetTracker = function () {
        var t = ensureNetworkTracker();
        return {
            imSendPostCount: t.imSendPostCount,
            wsSentCount: t.wsSentCount,
            hardFailureCount: t.hardFailures.length
        };
    };

    var getImHttpSendDelta = function (baseline) {
        return ensureNetworkTracker().imSendPostCount - baseline.imSendPostCount;
    };

    var getWsSendDelta = function (baseline) {
        return ensureNetworkTracker().wsSentCount - baseline.wsSentCount;
    };

    var getInFlightCount = function () {
        return ensureNetworkTracker().inFlightCount;
    };

    var hasImHardFailure = function (baseline) {
        var t = ensureNetworkTracker();
        return t.hardFailures.length > baseline.hardFailureCount;
    };

    // ── Logging & Result Reporting ───────────────────────────────────────────

    var log = function (msg) {
        if (typeof StreakApp === 'undefined' || !StreakApp.log) {
            if (typeof console !== 'undefined' && console.log) {
                console.log(msg);
            }
            return;
        }
        StreakApp.log(msg);
    };

    var reportSuccess = function () {
        if (reported || isStaleRun()) return;
        reported = true;
        log('[RESULT] SUCCESS — Message sent to ' + userName);
        if (typeof StreakApp !== 'undefined' && StreakApp.onMessageSent) {
            StreakApp.onMessageSent(userName, true, '');
        }
    };

    var reportError = function (errorMessage) {
        if (reported || isStaleRun()) return;
        reported = true;
        log('[RESULT] FAIL — ' + errorMessage);
        if (typeof StreakApp !== 'undefined' && StreakApp.onMessageSent) {
            StreakApp.onMessageSent(userName, false, errorMessage);
        }
    };

    // ── Safe DOM & Geometry Helpers ──────────────────────────────────────────

    var safeQueryAll = function (selector, root) {
        try {
            return (root || document).querySelectorAll(selector) || [];
        } catch (e) {
            return [];
        }
    };

    var safeClosest = function (el, selector) {
        if (!el) return null;
        try {
            if (el.closest) return el.closest(selector);
        } catch (e) { }
        var cur = el;
        while (cur && cur.nodeType === 1) {
            try {
                if (cur.matches && cur.matches(selector)) return cur;
            } catch (e) { }
            cur = cur.parentElement;
        }
        return null;
    };

    var getRect = function (el) {
        if (!el || !el.getBoundingClientRect) {
            return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
        }
        var r = el.getBoundingClientRect();
        return {
            left: r.left || 0,
            top: r.top || 0,
            right: (typeof r.right === 'number' ? r.right : ((r.left || 0) + (r.width || 0))),
            bottom: (typeof r.bottom === 'number' ? r.bottom : ((r.top || 0) + (r.height || 0))),
            width: r.width || 0,
            height: r.height || 0
        };
    };

    var isVisible = function (el) {
        if (!el || el.nodeType !== 1) return false;
        var rect = getRect(el);
        if (rect.width <= 0 || rect.height <= 0) return false;
        try {
            if (typeof window.getComputedStyle === 'function') {
                var style = window.getComputedStyle(el);
                if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
                    return false;
                }
            }
        } catch (e) { }
        return true;
    };

    var containsNode = function (parent, child) {
        if (!parent || !child || parent === child) return false;
        try {
            if (parent.contains) return parent.contains(child);
        } catch (e) { }
        var cur = child.parentElement;
        while (cur) {
            if (cur === parent) return true;
            cur = cur.parentElement;
        }
        return false;
    };

    var extractHandleFromHref = function (href) {
        if (!href) return '';
        var match = String(href).match(/\/@([^/?#]+)/);
        return match && match[1] ? match[1].trim() : '';
    };

    var normalizeText = function (text) {
        return String(text || '').replace(/\s+/g, ' ').trim();
    };

    var simulateRealClick = function (el) {
        if (!el) return;
        var clickTarget = safeClosest(el, 'button, [role="button"], a') || el;
        try {
            if (clickTarget.scrollIntoView) {
                clickTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        } catch (e) { }

        var rect = getRect(clickTarget);
        var cx = rect.left + (rect.width / 2);
        var cy = rect.top + (rect.height / 2);
        var common = { bubbles: true, cancelable: true, clientX: cx, clientY: cy };

        var fire = function (CtorName, type) {
            try {
                var Ctor = window[CtorName] || window.Event;
                if (!Ctor) return null;
                var ev = new Ctor(type, common);
                clickTarget.dispatchEvent(ev);
                return ev;
            } catch (e) {
                return null;
            }
        };

        fire('PointerEvent', 'pointerover');
        fire('MouseEvent', 'mouseover');
        fire('PointerEvent', 'pointerdown');
        fire('MouseEvent', 'mousedown');
        fire('PointerEvent', 'pointerup');
        fire('MouseEvent', 'mouseup');
        var clickEv = fire('MouseEvent', 'click');

        if (!clickEv && typeof clickTarget.click === 'function') {
            try {
                clickTarget.click();
            } catch (e) { }
        }
        return clickTarget;
    };

    var getRowSignature = function (el) {
        if (!el) return '';
        var rect = getRect(el);
        var txt = normalizeText(el.textContent).substring(0, 60);
        return Math.round(rect.top) + '|' + txt;
    };

    // ── Diagnostics ──────────────────────────────────────────────────────────

    var dumpEnvironment = function () {
        log('[ENV] Engine v' + ENGINE_VERSION + ' | URL: ' + window.location.href);
        log('[ENV] Viewport: ' + window.innerWidth + 'x' + window.innerHeight + ' | Ready: ' + document.readyState);
        log('[ENV] DOM elements: ' + safeQueryAll('*').length + ' | data-e2e: ' + safeQueryAll('[data-e2e]').length);
    };

    var dumpDataE2eSummary = function () {
        var nodes = safeQueryAll('[data-e2e]');
        var seen = {};
        var keys = [];
        for (var i = 0; i < nodes.length; i++) {
            var v = nodes[i].getAttribute && nodes[i].getAttribute('data-e2e');
            if (v && !seen[v]) {
                seen[v] = true;
                keys.push(v);
            }
        }
        log('[DATA-E2E] Elements: ' + nodes.length + ', Unique: ' + keys.length);
        if (keys.length > 0) {
            log('[DATA-E2E] Sample: ' + keys.slice(0, 60).join(', '));
        }
    };

    var dumpFullDiagnostics = function () {
        dumpEnvironment();
        dumpDataE2eSummary();
        var bodyText = normalizeText((document.body && document.body.innerText) || '');
        log('[PAGE] Body text length: ' + bodyText.length);
        if (bodyText.length < 250 && bodyText.length > 0) {
            log('[PAGE] Text: ' + bodyText.substring(0, 200));
        }
        var selfKeys = Object.keys(selfHandles);
        if (selfKeys.length > 0) {
            log('[SELF] Excluded handles: ' + selfKeys.join(', '));
        }
    };

    // ── Self-Handle Exclusion ────────────────────────────────────────────────

    var addSelfHandle = function (value) {
        if (!value) return false;
        var clean = String(value).trim();
        if (clean.charAt(0) === '@') clean = clean.substring(1);
        if (!clean || clean.length < 2) return false;
        var key = clean.toLowerCase();
        if (selfHandles[key]) return false;
        selfHandles[key] = true;
        return true;
    };

    var isSelfHandle = function (value) {
        if (!value) return false;
        var clean = String(value).trim().toLowerCase();
        if (clean.charAt(0) === '@') clean = clean.substring(1);
        return Boolean(selfHandles[clean]);
    };

    var harvestSelfHandles = function () {
        var addedAny = false;
        // 1. Scan explicit left-nav / side-nav containers and links strictly inside the left rail.
        var navSel = CFG.selfNavSelectors.join(', ');
        var excludeSel = '[data-e2e*="conversation"], [data-e2e*="chat-list"], [data-e2e*="chat-item"], [data-e2e*="inbox"]';
        var profileLinks = safeQueryAll('a[href*="/@"]');
        for (var i = 0; i < profileLinks.length; i++) {
            var link = profileLinks[i];
            // Never treat friend links inside conversation lists or notification drawers as self.
            if (safeClosest(link, excludeSel)) continue;

            var href = link.getAttribute ? link.getAttribute('href') : '';
            var handle = extractHandleFromHref(href);
            if (!handle) continue;

            var rect = getRect(link);
            var inNav = Boolean(safeClosest(link, navSel));
            var inLeftRail = rect.left >= 0 && rect.width > 0 && rect.right <= CFG.leftNavMaxX;

            if (inNav || inLeftRail) {
                if (addSelfHandle(handle)) addedAny = true;
            }
        }

        // 2. Scan TikTok rehydration payloads if present (safe try/catch).
        try {
            var univ = window.__UNIVERSAL_DATA_FOR_REHYDRATION__;
            var defaultScope = univ && univ.__DEFAULT_SCOPE__;
            var appCtx = defaultScope && defaultScope['webapp.app-context'];
            var u = appCtx && appCtx.user;
            if (u) {
                if (addSelfHandle(u.uniqueId)) addedAny = true;
                if (addSelfHandle(u.uid)) addedAny = true;
                if (addSelfHandle(u.id)) addedAny = true;
            }
        } catch (e) { }

        try {
            var sigi = window.SIGI_STATE;
            var mod = sigi && sigi.AppContext && sigi.AppContext.appContext;
            var su = mod && mod.user;
            if (su) {
                if (addSelfHandle(su.uniqueId)) addedAny = true;
                if (addSelfHandle(su.uid)) addedAny = true;
                if (addSelfHandle(su.id)) addedAny = true;
            }
        } catch (e) { }

        if (addedAny) {
            log('[SELF] Excluding logged-in handle(s): ' + Object.keys(selfHandles).join(', '));
        }
    };

    // ── Terminal Blocker Detection (Detect & Abort Only) ─────────────────────

    var isCaptchaVisible = function () {
        for (var i = 0; i < CFG.captchaSelectors.length; i++) {
            var nodes = safeQueryAll(CFG.captchaSelectors[i]);
            for (var j = 0; j < nodes.length; j++) {
                if (isVisible(nodes[j])) {
                    return true;
                }
            }
        }
        return false;
    };

    var isLoginRequired = function () {
        var href = String(window.location.href || '').toLowerCase();
        if (href.indexOf('/login') !== -1) return true;

        for (var i = 0; i < CFG.loginModalSelectors.length; i++) {
            var nodes = safeQueryAll(CFG.loginModalSelectors[i]);
            for (var j = 0; j < nodes.length; j++) {
                if (isVisible(nodes[j])) return true;
            }
        }
        return false;
    };

    var hasVisibleSkeleton = function () {
        for (var i = 0; i < CFG.skeletonSelectors.length; i++) {
            var nodes = safeQueryAll(CFG.skeletonSelectors[i]);
            for (var j = 0; j < nodes.length; j++) {
                if (isVisible(nodes[j])) return true;
            }
        }
        return false;
    };

    // ── Deduplicated Chat Row Discovery ──────────────────────────────────────

    var normalizeChatRows = function (rawNodes, isExactSelector) {
        var candidates = [];
        var i, j;

        // Filter to visible elements inside the conversation list pane using true CSS pixels.
        for (i = 0; i < rawNodes.length; i++) {
            var el = rawNodes[i];
            if (!el || el.nodeType !== 1) continue;
            if (safeClosest(el, CFG.selfNavSelectors.join(', '))) continue;
            if (!isVisible(el)) continue;

            var rect = getRect(el);
            if (isExactSelector) {
                if (rect.height < 24 || rect.height > 260) continue;
                if (rect.width < 90) continue;
            } else {
                if (rect.height < CFG.rowMinHeight || rect.height > CFG.rowMaxHeight) continue;
                if (rect.width < CFG.rowMinWidth) continue;
                if (rect.left >= CFG.listPaneMaxX) continue;
            }

            // Avoid adding exact duplicate element references.
            var dupRef = false;
            for (j = 0; j < candidates.length; j++) {
                if (candidates[j].el === el) {
                    dupRef = true;
                    break;
                }
            }
            if (!dupRef) {
                candidates.push({ el: el, rect: rect });
            }
        }

        if (candidates.length === 0) return [];

        // Drop outer wrapper containers that enclose 2+ other valid row candidates.
        var nonWrappers = [];
        for (i = 0; i < candidates.length; i++) {
            var childCount = 0;
            for (j = 0; j < candidates.length; j++) {
                if (i !== j && containsNode(candidates[i].el, candidates[j].el)) {
                    childCount++;
                    if (childCount >= 2) break;
                }
            }
            if (childCount < 2) {
                nonWrappers.push(candidates[i]);
            }
        }

        // For nested single-row pairs (A contains B), keep the outermost single-row container A.
        var outermost = [];
        for (i = 0; i < nonWrappers.length; i++) {
            var isNestedChild = false;
            for (j = 0; j < nonWrappers.length; j++) {
                if (i !== j && containsNode(nonWrappers[j].el, nonWrappers[i].el)) {
                    isNestedChild = true;
                    break;
                }
            }
            if (!isNestedChild) {
                outermost.push(nonWrappers[i]);
            }
        }

        // Sort top-to-bottom and deduplicate rows sharing virtually the same vertical band.
        outermost.sort(function (a, b) {
            return a.rect.top - b.rect.top;
        });

        var deduped = [];
        for (i = 0; i < outermost.length; i++) {
            var item = outermost[i];
            var sameBand = false;
            for (j = 0; j < deduped.length; j++) {
                var prev = deduped[j];
                if (Math.abs(prev.rect.top - item.rect.top) < CFG.rowDedupeBandY && Math.abs(prev.rect.left - item.rect.left) < 40) {
                    sameBand = true;
                    break;
                }
            }
            if (!sameBand) {
                deduped.push(item);
            }
        }

        var result = [];
        for (i = 0; i < deduped.length; i++) {
            result.push(deduped[i].el);
        }
        return result;
    };

    var findGeometricChatRows = function () {
        var all = safeQueryAll('div, section, ul, ol');
        var bestContainer = null;
        var bestChildren = [];

        for (var i = 0; i < all.length; i++) {
            var c = all[i];
            if (!isVisible(c)) continue;
            var rect = getRect(c);
            if (rect.left < 40 || rect.left >= CFG.listPaneMaxX - 100) continue;
            if (rect.width < 180 || rect.width > 560) continue;
            if (rect.height < 200) continue;
            if (safeClosest(c, CFG.selfNavSelectors.join(', '))) continue;

            var children = c.children || [];
            if (children.length < 2) continue;

            var validRows = [];
            for (var j = 0; j < children.length; j++) {
                var ch = children[j];
                if (!isVisible(ch)) continue;
                var cr = getRect(ch);
                if (cr.height < 36 || cr.height > 180 || cr.width < 160) continue;
                var hasAvatar = safeQueryAll('img', ch).length > 0;
                var hasText = normalizeText(ch.textContent).length > 0;
                if (hasAvatar || hasText) {
                    validRows.push(ch);
                }
            }

            if (validRows.length >= 2 && validRows.length > bestChildren.length) {
                bestContainer = c;
                bestChildren = validRows;
            }
        }

        if (bestContainer) {
            listContainerCache = bestContainer;
            updateRightPaneBoundary(bestContainer);
        }
        return bestChildren;
    };

    var updateRightPaneBoundary = function (container) {
        if (!container) return;
        var rect = getRect(container);
        var minBoundary = 250;
        if (rect.right > minBoundary && rect.right < window.innerWidth - 150) {
            rightPaneLeft = Math.max(minBoundary, rect.right - 16);
        }
    };

    var findChatListContainer = function (rows) {
        var list = rows || chatItems;
        var minBoundary = 250;
        if (list && list.length > 0) {
            var parent = list[0].parentElement;
            while (parent && parent !== document.body) {
                if ((parent.scrollHeight || 0) > (parent.clientHeight || 0) + 10) {
                    updateRightPaneBoundary(parent);
                    listContainerCache = parent;
                    return parent;
                }
                parent = parent.parentElement;
            }
            // Still compute boundary from first row if list doesn't overflow yet.
            var rowRect = getRect(list[0]);
            if (rowRect.right > minBoundary && rowRect.right < window.innerWidth - 150) {
                rightPaneLeft = Math.max(minBoundary, rowRect.right - 16);
            }
        }

        var candidates = safeQueryAll('[class*="ChatList"], [class*="chatList"], [class*="conversation-list"], [data-e2e*="conversation-list"]');
        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i];
            if ((c.scrollHeight || 0) > (c.clientHeight || 0) + 10) {
                updateRightPaneBoundary(c);
                listContainerCache = c;
                return c;
            }
        }

        return listContainerCache;
    };

    var warnRejectedRowsOnce = {};
    var findChatItems = function () {
        var i, raw, rows;

        // Tier 1: Exact primary selectors (never dropped by listPaneMaxX)
        for (i = 0; i < CFG.rowSelectorsPrimary.length; i++) {
            raw = safeQueryAll(CFG.rowSelectorsPrimary[i]);
            if (raw.length > 0) {
                rows = normalizeChatRows(raw, true);
                if (rows.length > 0) {
                    if (raw.length !== rows.length) {
                        log('[FIND] ' + rows.length + ' rows via primary (deduped from ' + raw.length + '): ' + CFG.rowSelectorsPrimary[i]);
                    } else {
                        log('[FIND] ' + rows.length + ' rows via primary: ' + CFG.rowSelectorsPrimary[i]);
                    }
                    findChatListContainer(rows);
                    return rows;
                } else if (!warnRejectedRowsOnce[CFG.rowSelectorsPrimary[i]]) {
                    warnRejectedRowsOnce[CFG.rowSelectorsPrimary[i]] = true;
                    var sr = getRect(raw[0]);
                    log('[FIND-WARN] Selector matched ' + raw.length + ' raw nodes but 0 passed geometry (sample rect=' + Math.round(sr.left) + ',' + Math.round(sr.top) + ',' + Math.round(sr.width) + 'x' + Math.round(sr.height) + ')');
                }
            }
        }

        // Tier 2: Broad fallback selectors (still strictly deduplicated!)
        for (i = 0; i < CFG.rowSelectorsFallback.length; i++) {
            raw = safeQueryAll(CFG.rowSelectorsFallback[i]);
            if (raw.length > 0) {
                rows = normalizeChatRows(raw, false);
                if (rows.length > 0) {
                    log('[FIND] ' + rows.length + ' rows via fallback (deduped from ' + raw.length + '): ' + CFG.rowSelectorsFallback[i]);
                    findChatListContainer(rows);
                    return rows;
                }
            }
        }

        // Tier 3: Zero-selector geometric discovery
        rows = normalizeChatRows(findGeometricChatRows(), false);
        if (rows.length > 0) {
            log('[FIND] ' + rows.length + ' rows via geometric fallback');
            findChatListContainer(rows);
            return rows;
        }

        return [];
    };

    // ── React Fiber Metadata Extraction ──────────────────────────────────────

    var getReactObjectsForElement = function (el) {
        var foundObjs = [];
        if (!el) return foundObjs;
        var keys;
        try {
            keys = Object.keys(el);
        } catch (e) {
            return foundObjs;
        }
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k.indexOf('__reactFiber$') === 0 ||
                k.indexOf('__reactInternalInstance$') === 0 ||
                k.indexOf('__reactProps$') === 0) {
                if (el[k]) foundObjs.push({ key: k, value: el[k] });
            }
        }
        return foundObjs;
    };

    var scanObjectForIdentity = function (rootObj, maxDepth, maxNodes) {
        var result = {
            username: '',
            groupName: '',
            displayName: '',
            isGroup: null
        };
        if (!rootObj || typeof rootObj !== 'object') return result;

        var queue = [{ obj: rootObj, depth: 0 }];
        var visited = [];
        var nodesVisited = 0;

        var hasVisited = function (o) {
            for (var v = 0; v < visited.length; v++) {
                if (visited[v] === o) return true;
            }
            return false;
        };

        while (queue.length > 0 && nodesVisited < maxNodes) {
            var current = queue.shift();
            var obj = current.obj;
            var depth = current.depth;
            if (!obj || typeof obj !== 'object' || hasVisited(obj)) continue;
            visited.push(obj);
            nodesVisited++;

            if (Array.isArray(obj)) {
                if (depth < maxDepth) {
                    var lim = Math.min(obj.length, 6);
                    for (var a = 0; a < lim; a++) {
                        if (obj[a] && typeof obj[a] === 'object') {
                            queue.push({ obj: obj[a], depth: depth + 1 });
                        }
                    }
                }
                continue;
            }

            var keys;
            try {
                keys = Object.keys(obj);
            } catch (e) {
                continue;
            }

            for (var i = 0; i < keys.length; i++) {
                var k = keys[i];
                // Skip React DOM / circular internals
                if (k === 'return' || k === 'child' || k === 'sibling' || k === 'stateNode' || k === 'children' || k === '_owner' || k === 'alternate') {
                    continue;
                }
                var val;
                try {
                    val = obj[k];
                } catch (e) {
                    continue;
                }
                if (val === null || val === undefined) continue;

                var kl = k.toLowerCase();
                if (typeof val === 'string') {
                    var trimmed = val.trim();
                    if (!trimmed) continue;
                    if ((kl === 'uniqueid' || kl === 'username' || kl === 'user_name') && !isSelfHandle(trimmed)) {
                        if (!result.username) result.username = trimmed;
                    } else if (kl === 'groupname' || kl === 'conversationname' || kl === 'group_name' || kl === 'conversation_name') {
                        if (!result.groupName) result.groupName = trimmed;
                        result.isGroup = true;
                    } else if (kl === 'nickname' || kl === 'displayname' || kl === 'display_name') {
                        if (!result.displayName) result.displayName = trimmed;
                    } else if (kl === 'conversationtype' || kl === 'chattype') {
                        if (trimmed.toLowerCase().indexOf('group') !== -1) result.isGroup = true;
                    }
                } else if (typeof val === 'boolean') {
                    if (kl === 'isgroup' || kl === 'isgroupchat' || kl === 'groupchat') {
                        result.isGroup = val;
                    }
                } else if (typeof val === 'object' && depth < maxDepth) {
                    if (kl === 'user' || kl === 'peeruser' || kl === 'targetuser' || kl === 'member' ||
                        kl === 'participants' || kl === 'conversation' || kl === 'chat' || kl === 'item' ||
                        kl === 'data' || kl === 'info' || kl === 'profile' || kl === 'conv' || kl === 'group') {
                        queue.push({ obj: val, depth: depth + 1 });
                    }
                }
            }

            if (result.username && result.isGroup === false) break;
            if (result.groupName && result.isGroup === true) break;
        }

        return result;
    };

    var extractFiberIdentity = function (el, maxParentHops) {
        var combined = { username: '', groupName: '', displayName: '', isGroup: null };
        var hops = maxParentHops || 10;
        var reactObjs = getReactObjectsForElement(el);

        for (var r = 0; r < reactObjs.length; r++) {
            var entry = reactObjs[r];
            if (entry.key.indexOf('__reactProps$') === 0) {
                var pMeta = scanObjectForIdentity(entry.value, 3, 80);
                if (pMeta.username && !combined.username) combined.username = pMeta.username;
                if (pMeta.groupName && !combined.groupName) combined.groupName = pMeta.groupName;
                if (pMeta.displayName && !combined.displayName) combined.displayName = pMeta.displayName;
                if (pMeta.isGroup !== null && combined.isGroup === null) combined.isGroup = pMeta.isGroup;
            } else {
                var fiber = entry.value;
                var depth = 0;
                while (fiber && depth < hops) {
                    if (fiber.memoizedProps) {
                        var mMeta = scanObjectForIdentity(fiber.memoizedProps, 3, 80);
                        if (mMeta.username && !combined.username) combined.username = mMeta.username;
                        if (mMeta.groupName && !combined.groupName) combined.groupName = mMeta.groupName;
                        if (mMeta.displayName && !combined.displayName) combined.displayName = mMeta.displayName;
                        if (mMeta.isGroup !== null && combined.isGroup === null) combined.isGroup = mMeta.isGroup;
                        if ((combined.username && !isGroup) || (combined.groupName && isGroup)) {
                            return combined;
                        }
                    }
                    fiber = fiber.return;
                    depth++;
                }
            }
        }
        return combined;
    };

    var extractRowMetadata = function (rowEl) {
        var meta = {
            username: '',
            groupName: '',
            displayName: '',
            isGroup: null,
            text: normalizeText(rowEl && rowEl.textContent)
        };
        if (!rowEl) return meta;

        // 1. Inline profile link
        var links = safeQueryAll('a[href*="/@"]', rowEl);
        for (var i = 0; i < links.length; i++) {
            var h = extractHandleFromHref(links[i].getAttribute && links[i].getAttribute('href'));
            if (h && !isSelfHandle(h)) {
                meta.username = h;
                meta.isGroup = false;
                break;
            }
        }

        // 2. React Fiber metadata on the row
        var fMeta = extractFiberIdentity(rowEl, 10);
        if (!meta.username && fMeta.username) meta.username = fMeta.username;
        if (fMeta.groupName) meta.groupName = fMeta.groupName;
        if (fMeta.displayName) meta.displayName = fMeta.displayName;
        if (meta.isGroup === null && fMeta.isGroup !== null) meta.isGroup = fMeta.isGroup;

        return meta;
    };

    // ── Target Matching ──────────────────────────────────────────────────────

    var isTargetMatch = function (candidateName) {
        if (!candidateName || !userName) return false;
        var a = normalizeText(candidateName).toLowerCase();
        var b = normalizeText(userName).toLowerCase();
        if (isGroup) {
            return a.indexOf(b) !== -1;
        }
        if (a.charAt(0) === '@') a = a.substring(1);
        return a === b;
    };

    // ── 4-Tier Active Chat Identity Resolution ───────────────────────────────

    var cleanHeaderGroupText = function (raw) {
        var txt = normalizeText(raw);
        if (!txt) return '';
        return txt.replace(/\b\d+\s*members?\b/ig, '').trim();
    };

    var isGroupHeaderElement = function (headerEl, headerText) {
        if (!headerEl) return false;
        if (safeQueryAll('[class*="group"], [class*="Group"], [class*="member"], [class*="Member"], [data-e2e*="group"]', headerEl).length > 0) {
            return true;
        }
        if (/\d+\s*member/i.test(headerText || '')) {
            return true;
        }
        if (safeQueryAll('img', headerEl).length > 1) {
            return true;
        }
        return false;
    };

    var resolveActiveChatIdentity = function () {
        var result = {
            username: '',
            groupName: '',
            isGroup: false,
            tier: 'none',
            signature: ''
        };
        var i, j;

        // Tier 1: Explicit header selectors located in the right chat pane
        for (i = 0; i < CFG.headerSelectors.length; i++) {
            var headers = safeQueryAll(CFG.headerSelectors[i]);
            for (j = 0; j < headers.length; j++) {
                var h = headers[j];
                if (!isVisible(h)) continue;
                var hRect = getRect(h);
                if (hRect.left < rightPaneLeft - 30) continue;

                var hLinks = safeQueryAll('a[href*="/@"]', h);
                for (var l = 0; l < hLinks.length; l++) {
                    var handle = extractHandleFromHref(hLinks[l].getAttribute && hLinks[l].getAttribute('href'));
                    if (handle && !isSelfHandle(handle)) {
                        result.username = handle;
                        result.isGroup = false;
                        result.tier = 'tier1-header-link';
                        result.signature = 'dm:' + handle.toLowerCase();
                        return result;
                    }
                }

                var hText = normalizeText(h.textContent);
                if (hText) {
                    var hFiber = extractFiberIdentity(h, 8);
                    if (hFiber.username && !isSelfHandle(hFiber.username) && !isGroupHeaderElement(h, hText)) {
                        result.username = hFiber.username;
                        result.isGroup = false;
                        result.tier = 'tier1-header-fiber';
                        result.signature = 'dm:' + hFiber.username.toLowerCase();
                        return result;
                    }
                    result.groupName = hFiber.groupName || cleanHeaderGroupText(hText) || hText;
                    result.isGroup = true;
                    result.tier = 'tier1-header-text';
                    result.signature = 'grp:' + result.groupName.toLowerCase();
                    return result;
                }
            }
        }

        // Tier 2: Geometric top-of-right-pane header zone (works even with obfuscated classes & no data-e2e!)
        var allLinks = safeQueryAll('a[href*="/@"]');
        var headerZoneLinks = [];
        for (i = 0; i < allLinks.length; i++) {
            var al = allLinks[i];
            if (!isVisible(al)) continue;
            if (safeClosest(al, CFG.selfNavSelectors.join(', '))) continue;
            var alRect = getRect(al);
            if (alRect.left >= rightPaneLeft - 20 && alRect.top >= 0 && alRect.top <= CFG.headerMaxY) {
                var alHandle = extractHandleFromHref(al.getAttribute && al.getAttribute('href'));
                if (alHandle && !isSelfHandle(alHandle)) {
                    headerZoneLinks.push({ handle: alHandle, top: alRect.top, el: al });
                }
            }
        }
        if (headerZoneLinks.length > 0) {
            headerZoneLinks.sort(function (a, b) { return a.top - b.top; });
            result.username = headerZoneLinks[0].handle;
            result.isGroup = false;
            result.tier = 'tier2-geo-header-link';
            result.signature = 'dm:' + result.username.toLowerCase();
            return result;
        }

        // Tier 2b: Geometric group header text in top of right pane (when no profile link exists)
        var composer = findMessageInput();
        var topZoneNodes = safeQueryAll('header, [role="banner"], h1, h2, h3, h4, div, span');
        var groupTitleCandidate = '';
        var bestTop = 9999;
        for (i = 0; i < topZoneNodes.length; i++) {
            var tn = topZoneNodes[i];
            if (!isVisible(tn)) continue;
            if (safeClosest(tn, CFG.selfNavSelectors.join(', '))) continue;
            if (composer && (tn === composer || containsNode(tn, composer))) continue;
            var tr = getRect(tn);
            if (tr.left < rightPaneLeft - 20 || tr.top < 0 || tr.top > CFG.headerMaxY) continue;
            if (tr.height > 120) continue;
            var tText = normalizeText(tn.textContent);
            if (!tText || tText.length > 120) continue;
            if (tr.top < bestTop) {
                bestTop = tr.top;
                groupTitleCandidate = tText;
            }
        }

        // Tier 3: React Fiber on composer ancestors or right-pane header zone
        var fiberAnchors = [];
        if (composer) fiberAnchors.push(composer);
        if (allLinks.length === 0 && !composer) {
            var rightBlocks = safeQueryAll('main, section, [role="main"]');
            for (i = 0; i < rightBlocks.length; i++) {
                if (getRect(rightBlocks[i]).left >= rightPaneLeft - 20) {
                    fiberAnchors.push(rightBlocks[i]);
                }
            }
        }
        for (i = 0; i < fiberAnchors.length; i++) {
            var fId = extractFiberIdentity(fiberAnchors[i], 14);
            if (fId.username && !isSelfHandle(fId.username) && !isGroup) {
                result.username = fId.username;
                result.isGroup = false;
                result.tier = 'tier3-fiber';
                result.signature = 'dm:' + fId.username.toLowerCase();
                return result;
            }
            if (fId.groupName && isGroup) {
                result.groupName = fId.groupName;
                result.isGroup = true;
                result.tier = 'tier3-fiber-group';
                result.signature = 'grp:' + fId.groupName.toLowerCase();
                return result;
            }
        }

        // Tier 4: Right-pane profile links outside sidebar, nav, and message bubbles
        var rightLinks = [];
        for (i = 0; i < allLinks.length; i++) {
            var rl = allLinks[i];
            if (!isVisible(rl)) continue;
            if (safeClosest(rl, CFG.selfNavSelectors.join(', '))) continue;
            if (safeClosest(rl, '[data-e2e*="conversation"], [data-e2e*="chat-list"], [data-e2e*="message-item"]')) continue;
            var rlRect = getRect(rl);
            if (rlRect.left < rightPaneLeft) continue;
            var rlHandle = extractHandleFromHref(rl.getAttribute && rl.getAttribute('href'));
            if (rlHandle && !isSelfHandle(rlHandle)) {
                rightLinks.push({ handle: rlHandle, top: rlRect.top });
            }
        }
        if (rightLinks.length > 0 && !isGroup) {
            rightLinks.sort(function (a, b) { return a.top - b.top; });
            result.username = rightLinks[0].handle;
            result.isGroup = false;
            result.tier = 'tier4-right-pane-link';
            result.signature = 'dm:' + result.username.toLowerCase();
            return result;
        }

        if (isGroup && groupTitleCandidate) {
            result.groupName = cleanHeaderGroupText(groupTitleCandidate) || groupTitleCandidate;
            result.isGroup = true;
            result.tier = 'tier2-geo-group-text';
            result.signature = 'grp:' + result.groupName.toLowerCase();
            return result;
        }

        return result;
    };

    var identityMatchesTarget = function (id) {
        if (!id) return false;
        if (isGroup) {
            return Boolean(id.isGroup && id.groupName && isTargetMatch(id.groupName));
        }
        return Boolean(!id.isGroup && id.username && isTargetMatch(id.username));
    };

    var waitForChatSwitch = function (prevSignature, callback) {
        var elapsed = 0;
        var poll = function () {
            var id = resolveActiveChatIdentity();
            var changed = Boolean(id.signature && id.signature !== prevSignature);
            if (identityMatchesTarget(id) || changed || elapsed >= CFG.chatSwitchTimeoutMs) {
                callback(id);
                return;
            }
            elapsed += CFG.chatSwitchPollMs;
            safeTimeout(poll, CFG.chatSwitchPollMs);
        };
        safeTimeout(poll, CFG.chatSwitchPollMs);
    };

    // ── Composer Discovery, Multi-Strategy Typing & Verified Send ────────────

    var findMessageInput = function () {
        var i, j, nodes, el, rect;
        for (i = 0; i < CFG.composerSelectors.length; i++) {
            nodes = safeQueryAll(CFG.composerSelectors[i]);
            for (j = 0; j < nodes.length; j++) {
                el = nodes[j];
                if (!isVisible(el)) continue;
                rect = getRect(el);
                if (rect.left >= rightPaneLeft - 60 || nodes.length === 1) {
                    return el;
                }
            }
        }
        return null;
    };

    var getComposerText = function (input) {
        if (!input) return '';
        if (input.tagName && (input.tagName.toUpperCase() === 'TEXTAREA' || input.tagName.toUpperCase() === 'INPUT')) {
            return String(input.value || '');
        }
        return String(input.textContent || input.innerText || '');
    };

    var findDraftEditor = function (messageInput) {
        if (!messageInput) return null;
        var keys;
        try {
            keys = Object.keys(messageInput);
        } catch (e) {
            return null;
        }
        var key = null;
        for (var i = 0; i < keys.length; i++) {
            if (keys[i].indexOf('__reactFiber$') === 0 || keys[i].indexOf('__reactInternalInstance$') === 0) {
                key = keys[i];
                break;
            }
        }
        if (!key) return null;

        var current = messageInput[key];
        var depth = 0;
        while (current && depth < 30) {
            depth++;
            if (current.stateNode && current.stateNode.editor && typeof current.stateNode._onPaste === 'function') {
                return current.stateNode;
            }
            current = current.return;
        }
        return null;
    };

    var createPasteEvent = function (text) {
        try {
            if (typeof DataTransfer !== 'undefined' && typeof ClipboardEvent !== 'undefined') {
                var dt = new DataTransfer();
                dt.setData('text/plain', text);
                return new ClipboardEvent('paste', {
                    bubbles: true,
                    cancelable: true,
                    clipboardData: dt
                });
            }
        } catch (e) { }
        return null;
    };

    var focusAndPlaceCaret = function (input) {
        try {
            if (input.click) input.click();
            if (input.focus) input.focus();
            if (typeof window.getSelection === 'function' && typeof document.createRange === 'function') {
                var sel = window.getSelection();
                var range = document.createRange();
                range.selectNodeContents(input);
                range.collapse(false);
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(range);
                }
            }
        } catch (e) { }
    };

    var typeMessage = function (messageInput, callback) {
        var isFormField = messageInput.tagName &&
            (messageInput.tagName.toUpperCase() === 'TEXTAREA' || messageInput.tagName.toUpperCase() === 'INPUT');

        // Strategy 1: Native value setter for <textarea>/<input>
        if (isFormField) {
            log('[TYPE] Using native form setter');
            focusAndPlaceCaret(messageInput);
            try {
                var proto = messageInput.tagName.toUpperCase() === 'TEXTAREA'
                    ? (window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype)
                    : (window.HTMLInputElement && window.HTMLInputElement.prototype);
                var setter = proto && Object.getOwnPropertyDescriptor(proto, 'value');
                if (setter && setter.set) {
                    setter.set.call(messageInput, message);
                } else {
                    messageInput.value = message;
                }
                messageInput.dispatchEvent(new Event('input', { bubbles: true }));
                messageInput.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (e) {
                log('[TYPE] Form setter error: ' + e.message);
            }
            safeTimeout(function () { callback(getComposerText(messageInput).trim().length > 0); }, 250);
            return;
        }

        // Strategy 2: Draft.js internal _onPaste
        var draftEditor = findDraftEditor(messageInput);
        if (draftEditor) {
            log('[TYPE] Strategy: Draft.js _onPaste');
            try {
                if (draftEditor.focus) draftEditor.focus();
            } catch (e) { }
            safeTimeout(function () {
                var ev = createPasteEvent(message);
                if (ev) {
                    try {
                        draftEditor._onPaste(ev);
                    } catch (e) {
                        log('[TYPE] Draft.js _onPaste error: ' + e.message);
                    }
                }
                safeTimeout(function () {
                    if (getComposerText(messageInput).trim().length > 0) {
                        log('[TYPE] Typed via Draft.js (len=' + getComposerText(messageInput).length + ')');
                        callback(true);
                    } else {
                        tryExecCommandInsert(messageInput, callback);
                    }
                }, 250);
            }, 150);
            return;
        }

        // Strategy 3: Lexical / Slate / Modern React contenteditable
        tryExecCommandInsert(messageInput, callback);
    };

    var tryExecCommandInsert = function (messageInput, callback) {
        log('[TYPE] Strategy: beforeinput + execCommand(insertText)');
        focusAndPlaceCaret(messageInput);
        safeTimeout(function () {
            try {
                if (typeof window.InputEvent === 'function') {
                    messageInput.dispatchEvent(new InputEvent('beforeinput', {
                        bubbles: true,
                        cancelable: true,
                        inputType: 'insertText',
                        data: message
                    }));
                }
            } catch (e) { }

            try {
                if (typeof document.execCommand === 'function') {
                    document.execCommand('insertText', false, message);
                }
            } catch (e) {
                log('[TYPE] execCommand error: ' + e.message);
            }

            try {
                messageInput.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (e) { }

            safeTimeout(function () {
                if (getComposerText(messageInput).trim().length > 0) {
                    log('[TYPE] Typed via execCommand (len=' + getComposerText(messageInput).length + ')');
                    callback(true);
                } else {
                    tryDirectPaste(messageInput, callback);
                }
            }, 250);
        }, 150);
    };

    var tryDirectPaste = function (messageInput, callback) {
        log('[TYPE] Strategy: direct ClipboardEvent(paste)');
        focusAndPlaceCaret(messageInput);
        var ev = createPasteEvent(message);
        if (ev) {
            try {
                messageInput.dispatchEvent(ev);
            } catch (e) {
                log('[TYPE] direct paste error: ' + e.message);
            }
        }
        safeTimeout(function () {
            var ok = getComposerText(messageInput).trim().length > 0;
            if (!ok) {
                // Final fallback: set textContent + input event
                try {
                    messageInput.textContent = message;
                    messageInput.dispatchEvent(new Event('input', { bubbles: true }));
                    ok = getComposerText(messageInput).trim().length > 0;
                } catch (e) { }
            }
            log('[TYPE] Fallback typed ok=' + ok + ' (len=' + getComposerText(messageInput).length + ')');
            callback(ok);
        }, 250);
    };

    var isExcludedActionLabel = function (el) {
        var meta = (
            (el.getAttribute && el.getAttribute('aria-label') || '') + ' ' +
            (el.getAttribute && el.getAttribute('data-e2e') || '') + ' ' +
            (el.textContent || '')
        ).toLowerCase();
        return /emoji|sticker|gif|image|photo|upload|attach|voice|mic|record|like|heart/.test(meta);
    };

    var findSendButton = function (messageInput) {
        if (!messageInput) return null;
        var inRect = getRect(messageInput);
        var maxDistY = CFG.composerButtonProximityY;
        var minLeft = rightPaneLeft - 60;
        var i, j, nodes, el, br, target;

        for (i = 0; i < CFG.sendButtonSelectors.length; i++) {
            nodes = safeQueryAll(CFG.sendButtonSelectors[i]);
            for (j = 0; j < nodes.length; j++) {
                el = nodes[j];
                if (!isVisible(el)) continue;
                if (isExcludedActionLabel(el)) continue;
                br = getRect(el);
                // Strictly require send button to be in the right pane AND near the composer bar.
                if (br.left < minLeft) continue;
                if (Math.abs(br.top - inRect.top) > maxDistY) continue;
                target = safeClosest(el, 'button, [role="button"]') || el;
                return target;
            }
        }

        // Geometric fallback: clickable button right of the composer on roughly the same row.
        var buttons = safeQueryAll('button, [role="button"], svg');
        var best = null;
        var bestRight = -1;
        for (i = 0; i < buttons.length; i++) {
            el = buttons[i];
            if (!isVisible(el)) continue;
            if (isExcludedActionLabel(el)) continue;
            br = getRect(el);
            if (br.left >= inRect.right - 100 && Math.abs(br.top - inRect.top) <= 120 && br.width <= 100) {
                if (br.right > bestRight) {
                    bestRight = br.right;
                    best = safeClosest(el, 'button, [role="button"]') || el;
                }
            }
        }
        return best;
    };

    var countMatchingChatBubbles = function (messageInput, targetText) {
        var needle = normalizeText(targetText).toLowerCase();
        if (!needle || !messageInput) return 0;

        var inRect = getRect(messageInput);
        var minLeft = rightPaneLeft - 20;
        var minTop = 80;
        var maxBottom = inRect.top + 30;
        var nodes = safeQueryAll('p, span, div');
        var matches = [];

        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!isVisible(el)) continue;
            if (el === messageInput || containsNode(el, messageInput) || containsNode(messageInput, el)) continue;
            var r = getRect(el);
            if (r.left < minLeft || r.top < minTop || r.bottom > maxBottom) continue;
            var txt = normalizeText(el.textContent).toLowerCase();
            if (!txt || txt.indexOf(needle) === -1) continue;
            matches.push(el);
        }

        // Keep only leaf-most matching nodes so 1 outgoing bubble counts as 1.
        var count = 0;
        for (var a = 0; a < matches.length; a++) {
            var hasMatchingChild = false;
            for (var b = 0; b < matches.length; b++) {
                if (a !== b && containsNode(matches[a], matches[b])) {
                    hasMatchingChild = true;
                    break;
                }
            }
            if (!hasMatchingChild) count++;
        }
        return count;
    };

    var hasVisibleSendFailureBadge = function (messageInput) {
        var inRect = getRect(messageInput);
        var failSelectors = [
            '[data-e2e*="fail"]',
            '[data-e2e*="retry"]',
            '[data-e2e*="error"]',
            '[aria-label*="Failed"]',
            '[aria-label*="Resend"]',
            '[aria-label*="Try again"]'
        ];
        for (var i = 0; i < failSelectors.length; i++) {
            var nodes = safeQueryAll(failSelectors[i]);
            for (var j = 0; j < nodes.length; j++) {
                var el = nodes[j];
                if (!isVisible(el)) continue;
                var r = getRect(el);
                if (r.left >= rightPaneLeft && r.top >= 80 && r.bottom <= inRect.top + 40) {
                    return true;
                }
            }
        }
        return false;
    };

    var dispatchEnterKey = function (messageInput) {
        var keyInit = {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true
        };
        try {
            messageInput.dispatchEvent(new KeyboardEvent('keydown', keyInit));
            messageInput.dispatchEvent(new KeyboardEvent('keypress', keyInit));
            messageInput.dispatchEvent(new KeyboardEvent('keyup', keyInit));
        } catch (e) { }
    };

    var describeElement = function (el) {
        if (!el) return 'null';
        var r = getRect(el);
        var e2e = (el.getAttribute && el.getAttribute('data-e2e')) || '';
        var aria = (el.getAttribute && el.getAttribute('aria-label')) || '';
        return '<' + String(el.tagName || '').toLowerCase() +
            (e2e ? ' data-e2e="' + e2e + '"' : '') +
            (aria ? ' aria-label="' + aria + '"' : '') +
            ' rect=(' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + 'x' + Math.round(r.height) + ')>';
    };

    var sendMessageAndVerify = function (messageInput) {
        var bubblesBefore = countMatchingChatBubbles(messageInput, message);
        var netBaseline = snapshotNetTracker();
        setWsSendWindow(true);

        var sendBtn = findSendButton(messageInput);
        var clickedTarget = null;

        if (sendBtn) {
            log('[SEND] Button: ' + describeElement(sendBtn));
            clickedTarget = simulateRealClick(sendBtn);
        } else {
            log('[SEND] Send button not found in composer zone, pressing Enter...');
            dispatchEnterKey(messageInput);
        }

        var elapsed = 0;
        var nativeClickTried = false;
        var enterTried = !sendBtn;
        var clearedAtElapsed = -1;

        var finishWithError = function (msg) {
            setWsSendWindow(false);
            reportError(msg);
        };

        var finishWithSuccess = function () {
            setWsSendWindow(false);
            reportSuccess();
        };

        var verifyPoll = function () {
            var remaining = getComposerText(messageInput).trim();
            var composerCleared = remaining.length === 0;
            var newBubbles = countMatchingChatBubbles(messageInput, message) - bubblesBefore;
            var imHttpDelta = getImHttpSendDelta(netBaseline);
            var wsDelta = getWsSendDelta(netBaseline);
            var inFlight = getInFlightCount();

            // Require an actual outgoing chat bubble OR an explicit IM message/send HTTP POST.
            // Idle WebSocket heartbeats alone must NOT be treated as send confirmation!
            var hasStrongSignal = newBubbles > 0 || imHttpDelta > 0;

            if (!composerCleared && clickedTarget && !nativeClickTried && elapsed >= CFG.nativeClickFallbackDelayMs) {
                nativeClickTried = true;
                if (typeof clickedTarget.click === 'function') {
                    log('[SEND] Composer still has text, trying native button.click()...');
                    try { clickedTarget.click(); } catch (e) { }
                }
            }

            if ((!composerCleared || !hasStrongSignal) && !enterTried && elapsed >= CFG.enterFallbackDelayMs) {
                enterTried = true;
                log('[SEND] No delivery signal yet, focusing composer and pressing Enter...');
                focusAndPlaceCaret(messageInput);
                dispatchEnterKey(messageInput);
            }

            if (composerCleared && hasStrongSignal) {
                if (clearedAtElapsed < 0) {
                    clearedAtElapsed = elapsed;
                    log('[SEND] Composer cleared with signal (newBubbles=' + newBubbles + ', imHttp=' + imHttpDelta + ', ws=' + wsDelta + ', inFlight=' + inFlight + ') — waiting for settle...');
                }
                var settledMs = elapsed - clearedAtElapsed;
                if (settledMs >= CFG.sendSettleMs && (inFlight === 0 || elapsed >= CFG.sendVerifyTimeoutMs - 500 || settledMs >= 4000)) {
                    if (hasVisibleSendFailureBadge(messageInput) || hasImHardFailure(netBaseline)) {
                        finishWithError('TikTok failed to deliver message (send error indicator detected)');
                        return;
                    }
                    log('[SEND] Delivery confirmed (newBubbles=' + newBubbles + ', imHttp=' + imHttpDelta + ', ws=' + wsDelta + ', settleMs=' + settledMs + ')');
                    finishWithSuccess();
                    return;
                }
            }

            var maxTimeout = clearedAtElapsed >= 0
                ? Math.min(11500, Math.max(CFG.sendVerifyTimeoutMs, clearedAtElapsed + 4000))
                : CFG.sendVerifyTimeoutMs;

            if (elapsed >= maxTimeout) {
                if (!composerCleared) {
                    finishWithError('Send not confirmed — message remained in input box');
                } else {
                    finishWithError('Send not confirmed — composer cleared without outgoing bubble or IM send request (ws=' + wsDelta + ')');
                }
                return;
            }

            elapsed += CFG.sendVerifyPollMs;
            safeTimeout(verifyPoll, CFG.sendVerifyPollMs);
        };

        safeTimeout(verifyPoll, CFG.sendVerifyPollMs);
    };

    var typeAndSendInCurrentChat = function () {
        var messageInput = findMessageInput();
        if (!messageInput) {
            reportError('Message input not found');
            return;
        }
        log('[CHAT] Found composer, typing...');
        typeMessage(messageInput, function (typedOk) {
            if (!typedOk) {
                reportError('Failed to type message into composer');
                return;
            }
            sendMessageAndVerify(messageInput);
        });
    };

    // ── Scrolling & Chat Row Scanning ────────────────────────────────────────

    var scrollAndRetry = function () {
        scrollAttempts++;
        if (scrollAttempts > CFG.maxScrollAttempts) {
            log('[SCROLL] Max scroll attempts reached (' + CFG.maxScrollAttempts + ')');
            reportError('User not found in chat list');
            return;
        }
        var container = findChatListContainer(chatItems);
        if (!container) {
            log('[SCROLL] No scrollable chat container found');
            reportError('User not found in chat list');
            return;
        }
        var prevScrollTop = container.scrollTop || 0;
        var step = Math.max(300, (container.clientHeight || 600) * 2.5);
        container.scrollTop = prevScrollTop + step;
        log('[SCROLL] Scrolling attempt ' + scrollAttempts + '/' + CFG.maxScrollAttempts + '...');

        safeTimeout(function () {
            var newScrollTop = container.scrollTop || 0;
            chatItems = findChatItems();
            if (newScrollTop <= prevScrollTop) {
                log('[SCROLL] End of list reached');
                reportError('User not found in chat list');
                return;
            }
            newItemsFound = 0;
            chatIndex = 0;
            preScanAndProcess();
        }, CFG.scrollWaitMs);
    };

    var preScanAndProcess = function () {
        if (found || reported) return;

        // Fast-path: check metadata (inline href, React Fiber, group text) BEFORE clicking anything.
        for (var i = 0; i < chatItems.length; i++) {
            var row = chatItems[i];
            var meta = extractRowMetadata(row);
            if (!isGroup && meta.username && isTargetMatch(meta.username)) {
                log('[PRE-CLICK] MATCH @' + meta.username + ' at row ' + (i + 1) + '/' + chatItems.length);
                var prevSig = resolveActiveChatIdentity().signature;
                simulateRealClick(row);
                waitForChatSwitch(prevSig, function (activeId) {
                    if (activeId.username && !isTargetMatch(activeId.username)) {
                        log('[PRE-CLICK] Header mismatch after click (' + activeId.username + '), falling back to scan');
                        checkNextChat();
                        return;
                    }
                    found = true;
                    typeAndSendInCurrentChat();
                });
                return;
            }
            if (isGroup && meta.isGroup === true && (isTargetMatch(meta.groupName) || isTargetMatch(meta.displayName))) {
                log('[PRE-CLICK] MATCH GROUP "' + (meta.groupName || meta.displayName) + '" at row ' + (i + 1) + '/' + chatItems.length);
                var prevGrpSig = resolveActiveChatIdentity().signature;
                simulateRealClick(row);
                waitForChatSwitch(prevGrpSig, function () {
                    found = true;
                    typeAndSendInCurrentChat();
                });
                return;
            }
        }

        checkNextChat();
    };

    var checkNextChat = function () {
        if (found || reported) return;

        if (isCaptchaVisible()) {
            reportError('[TERMINAL:CAPTCHA] TikTok verification/CAPTCHA detected');
            return;
        }

        if (chatIndex >= chatItems.length) {
            log('[CHAT] Exhausted ' + chatItems.length + ' rows (' + newItemsFound + ' new), scrolling...');
            scrollAndRetry();
            return;
        }

        var row = chatItems[chatIndex];
        var rowKey = getRowSignature(row);
        if (checkedRowKeys[rowKey]) {
            chatIndex++;
            safeTimeout(checkNextChat, 10);
            return;
        }

        var meta = extractRowMetadata(row);
        // Unambiguously skip DMs known NOT to match before clicking.
        if (!isGroup && meta.username && !isTargetMatch(meta.username)) {
            checkedUsernames[meta.username.toLowerCase()] = true;
            checkedRowKeys[rowKey] = true;
            chatIndex++;
            safeTimeout(checkNextChat, 10);
            return;
        }
        if (isGroup && meta.isGroup === false) {
            checkedRowKeys[rowKey] = true;
            chatIndex++;
            safeTimeout(checkNextChat, 10);
            return;
        }

        var prevSig = lastOpenedSignature || resolveActiveChatIdentity().signature;
        log('[CHAT] Clicking item ' + (chatIndex + 1) + '/' + chatItems.length);
        checkedRowKeys[rowKey] = true;
        simulateRealClick(row);

        waitForChatSwitch(prevSig, function (activeId) {
            if (isCaptchaVisible()) {
                reportError('[TERMINAL:CAPTCHA] TikTok verification/CAPTCHA detected');
                return;
            }

            if (activeId.signature) {
                lastOpenedSignature = activeId.signature;
            }

            var displayFound = activeId.isGroup ? activeId.groupName : activeId.username;
            log('[CHAT] Active (' + activeId.tier + '): "' + (displayFound || 'unknown') + '" (target: "' + userName + '")');

            if (identityMatchesTarget(activeId)) {
                found = true;
                log('[CHAT] MATCH — ' + (isGroup ? 'group' : 'user') + ' "' + displayFound + '"');
                typeAndSendInCurrentChat();
                return;
            }

            if (displayFound) {
                var key = displayFound.toLowerCase();
                if (!checkedUsernames[key]) {
                    checkedUsernames[key] = true;
                    newItemsFound++;
                }
            }

            chatIndex++;
            checkNextChat();
        });
    };

    // ── Adaptive Readiness Polling & Init ────────────────────────────────────

    var init = function () {
        if (!userName) {
            reportError('Target username/group name is empty');
            return;
        }

        dumpEnvironment();
        ensureNetworkTracker();
        harvestSelfHandles();
        log('[INIT] Target (' + (isGroup ? 'group' : 'dm') + '): ' + userName);

        // Pre-check: if target chat is already open from previous step in same SPA session.
        var preId = resolveActiveChatIdentity();
        if (identityMatchesTarget(preId)) {
            log('[INIT] Target already open (' + preId.tier + ')');
            found = true;
            safeTimeout(typeAndSendInCurrentChat, 300);
            return;
        }

        var elapsed = 0;
        var loginDetectedAt = -1;

        var waitForInboxReady = function () {
            if (reported || found) return;

            if (isCaptchaVisible()) {
                reportError('[TERMINAL:CAPTCHA] TikTok verification/CAPTCHA detected');
                return;
            }

            harvestSelfHandles();

            var rows = findChatItems();
            if (rows.length > 0) {
                chatItems = rows;
                chatIndex = 0;
                log('[READY] Inbox ready after ' + elapsed + 'ms (' + rows.length + ' rows)');
                preScanAndProcess();
                return;
            }

            if (isLoginRequired()) {
                if (loginDetectedAt < 0) loginDetectedAt = elapsed;
                if (elapsed - loginDetectedAt >= CFG.loginGraceMs) {
                    reportError('[TERMINAL:LOGIN_REQUIRED] TikTok session expired or login required');
                    return;
                }
            } else {
                loginDetectedAt = -1;
            }

            if (elapsed >= CFG.readyTimeoutMs) {
                dumpFullDiagnostics();
                if (isLoginRequired()) {
                    reportError('[TERMINAL:LOGIN_REQUIRED] TikTok session expired or login required');
                } else {
                    reportError('No chat items found after ' + Math.round(CFG.readyTimeoutMs / 1000) + 's wait');
                }
                return;
            }

            if (elapsed === 0 || elapsed % 3000 === 0) {
                log('[READY] Waiting for inbox... (' + elapsed + 'ms, skeleton=' + hasVisibleSkeleton() + ')');
            }

            elapsed += CFG.readyPollMs;
            safeTimeout(waitForInboxReady, CFG.readyPollMs);
        };

        waitForInboxReady();
    };

    init();
})();
