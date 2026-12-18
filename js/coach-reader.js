/* Coach public reader: no private session or financial module. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const name = params.get('name'), note = params.get('note');

    // COACH - ADMIN PREVIEW MODE
    const adminPreview = params.has('admin');
    // INTERACTIVE PUBLICATION STORAGE

    let publicStorageKey = null;

    async function buildPublicStorageKey() {

        if (!note || !window.crypto?.subtle) {

            return null;

        }

        try {

            const bytes = new TextEncoder().encode(
                'coach:public:storage:v1:' + note
            );

            const digest = await crypto.subtle.digest(
                'SHA-256',
                bytes
            );

            return Array.from(
                new Uint8Array(digest),
                byte => byte.toString(16).padStart(2, '0')
            ).join('');

        } catch (_) {

            return null;

        }

    }

    const allowed = new Set(['getCoachSharedArticle', 'registerCoachVisit', 'updateCoachReadingTime', 'getCoachPublicComments', 'submitCoachComment']);
    const uuid = () => crypto.randomUUID();
    function identity(storage, key) {
        try { const s = window[storage]; let id = s.getItem(key); if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id || '')) { id = uuid(); s.setItem(key, id); } return id; } catch (_) { return uuid(); }
    }
    let ids, settings, offset = 0, pending = null, seconds = 0, sent = 0, registered = false, sending = false, lastActivity = performance.now(), lastTick = lastActivity, timer;
    async function call(action, payload = {}) {

        if (!allowed.has(action)) {
            throw Error('Unsupported request');
        }

        // Admin preview must remain read-only.
        if (
            adminPreview &&
            action !== 'getCoachSharedArticle' &&
            action !== 'getCoachPublicComments'
        ) {
            throw Error('Write request disabled in admin preview');
        }

        const r = await apiPost(action, {
            ...payload,
            name,
            note
        });

        if (!r.success) {
            throw Error('Publication request unavailable');
        }

        return r.data;

    }

        // =================================================
    // NORMALIZE PUBLICATION TEXT SPACES
    // =================================================

    function normalizeTextSpaces(root) {

        const walker = document.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT
        );

        let node;

        while ((node = walker.nextNode())) {

            const parent = node.parentElement;

            // Preserve whitespace in code blocks.
            if (parent && parent.closest('pre, code')) {
                continue;
            }

            node.nodeValue = node.nodeValue.replace(
                /(?<!\u00A0)\u00A0(?!\u00A0)/g,
                ' '
            );

        }

    }

    // =================================================
    // INTERACTIVE PUBLICATION RENDERING
    // =================================================

    function renderInteractive(a) {

        const host = $('content');

        if (typeof CoachInteractive === 'undefined') {

            throw Error(
                'Interactive publication engine unavailable'
            );

        }

        CoachInteractive.validate(a.content_html);

        CoachInteractive.destroy(host);

        host.replaceChildren();

        const height = Math.max(
            480,
            window.innerHeight - 180
        );

        CoachInteractive.mount(
            host,
            a.content_html,
            {
                title: a.title,
                height,
                autoHeight: true,

                storageMode:
                    adminPreview || !publicStorageKey
                        ? 'memory'
                        : 'persistent',

                storageKey:
                    adminPreview
                        ? null
                        : publicStorageKey
            }
        );

    }

    function render(a, metadataOnly = false) {

        const contentType =
            a.content_type || 'rich_text';

        if (
            !['rich_text', 'interactive_html']
                .includes(contentType)
        ) {

            throw Error(
                'Unsupported publication format'
            );

        }

        settings = a.settings;

        // =================================================
        // PUBLICATION LAYOUT MODE
        // =================================================

        document.body.classList.toggle(
            'coach-interactive-mode',
            contentType === 'interactive_html'
        );

        const title = $('title');

        title.textContent = a.title;

        // PUBLICATION TITLE VISIBILITY

        title.hidden = settings.show_title === false;

        const accentColor =
            typeof settings.title_color === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(settings.title_color)
                ? settings.title_color
                : '#6D28D9';

        document.documentElement.style.setProperty(
            '--coach-reader-accent',
            accentColor
        );
        $('brand').hidden = settings.show_brand !== true;
        const meta = $('metadata'); meta.replaceChildren();
        const add = (flag, value, label) => { if (settings[flag] === true && value != null) { const span = document.createElement('span'); span.textContent = label(value); meta.append(span); } };
        add('show_views', a.access_count, v => `${v} views`); add('show_unique', a.unique_count, v => `${v} unique visitors`); add('show_reading_time', a.estimated_minutes, v => `${v} min read`);
        const date = v => new Date(v).toLocaleDateString('en', { timeZone: 'America/Bogota' });
        add('show_created_at', a.created_at, v => 'Created: ' + date(v)); add('show_updated_at', a.updated_at, v => 'Updated: ' + date(v));
        // =================================================
        // PUBLICATION CONTENT RENDERING
        // =================================================

        if (!metadataOnly) {

            if (contentType === 'interactive_html') {

                renderInteractive(a);

            } else {

                // Preserve the original Rich Text renderer.

                const host = $('content');

                if (typeof CoachInteractive !== 'undefined') {

                    CoachInteractive.destroy(host);

                }

                const fragment = DOMPurify.sanitize(
                    a.content_html,
                    {
                        RETURN_DOM_FRAGMENT: true,

                        ALLOW_DATA_ATTR: false,

                        ALLOWED_TAGS: [
                            'p', 'div', 'span', 'br', 'hr',
                            'strong', 'b', 'em', 'i',
                            'u', 's', 'strike',
                            'h1', 'h2', 'h3',
                            'h4', 'h5', 'h6',
                            'ul', 'ol', 'li',
                            'blockquote', 'pre',
                            'code', 'a', 'img'
                        ],

                        ALLOWED_ATTR: [
                            'class',
                            'style',
                            'href',
                            'data-list',
                            'src',
                            'alt',
                            'width',
                            'loading',
                            'referrerpolicy'
                        ]
                    }
                );

                fragment
                    .querySelectorAll('img')
                    .forEach(img => {

                        const src =
                            img.getAttribute('src') || '';

                        if (
                            !/^https:\/\/thisfor90s\.github\.io\/cdn_images_for90s\/[A-Za-z0-9_./%-]+$/.test(src) ||
                            /(?:\.\.|%)/.test(src)
                        ) {

                            img.remove();

                            return;

                        }

                        img.referrerPolicy = 'no-referrer';

                        img.loading = 'lazy';

                    });

                fragment
                    .querySelectorAll('a')
                    .forEach(a => {

                        a.target = '_blank';

                        a.rel = 'noopener noreferrer';

                    });

                // Normalize publication text.

                normalizeTextSpaces(fragment);

                host.replaceChildren(fragment);

            }

        }

        // Complete the loading state.

        $('status').classList.remove('is-loading');
        $('status').setAttribute('aria-busy', 'false');
        $('status').hidden = true;

        $('publication').hidden = false;

        // COACH - ADMIN PREVIEW INDICATOR
        if (adminPreview) {

            const indicator = document.createElement('span');

            indicator.id = 'admin-preview-indicator';
            indicator.textContent =
                'Admin preview · Tracking disabled';

            indicator.style.color =
                'var(--coach-reader-accent, #6D28D9)';

            indicator.style.fontWeight = '600';

            meta.append(indicator);

        }

        // Preserve public comments in read-only preview.
        $('comments').hidden = !(
            settings.show_comments ||
            (!adminPreview && settings.allow_comments)
        );

        $('comment-form').hidden =
            adminPreview || !settings.allow_comments;
    }
    async function comments(reset = false) {
        if (!settings.show_comments) return;
        if (reset) { offset = 0; $('comment-list').replaceChildren(); }
        const d = await call('getCoachPublicComments', { offset, limit: 20 });
        for (const c of d.items) { const el = document.createElement('div'); el.className = 'comment'; const head = document.createElement('small'); head.textContent = 'Anonymous · ' + new Date(c.created_at).toLocaleString(); el.append(head, document.createTextNode(c.comment_text)); $('comment-list').append(el); }
        offset += d.items.length; $('more').hidden = offset >= d.total;
    }
    async function flush() { if (!registered || sending || Math.floor(seconds) <= sent) return; sending = true; try { const d = await call('updateCoachReadingTime', { ...ids, reading_seconds: Math.floor(seconds) }); if (d.verified) sent = d.reading_seconds; } catch (_) {/* Retry cumulative value on next interval. */ } finally { sending = false; } }
    function tick() { const now = performance.now(); if (!document.hidden && document.hasFocus() && now - lastActivity < 60000) seconds = Math.min(14400, seconds + Math.min(1.5, (now - lastTick) / 1000)); lastTick = now; }
    async function start() {
        if (params.getAll('note').length !== 1 || params.getAll('name').length !== 1 || ! /^[A-Za-z0-9]{16}$/.test(note || '') || ! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name || '') || name.length > 120) throw Error('Invalid link');
        const d = await call('getCoachSharedArticle');

        // Initialize public interactive persistence.

        if (
            !adminPreview &&
            d.article.content_type === 'interactive_html'
        ) {

            publicStorageKey =
                await buildPublicStorageKey();

        }

        render(d.article);


        // =================================================
        // COACH - ADMIN PREVIEW WITHOUT ANALYTICS
        // =================================================

        if (adminPreview) {

            console.info(
                '[COACH READER] Admin preview - Tracking disabled'
            );

            try {

                await comments(true);

            } catch (_) {

                $('comment-status').textContent =
                    'Comments temporarily unavailable.';

            }

            return;

        }
        ids = { visitor_id: identity('localStorage', 'neptuno_coach_visitor'), session_id: identity('sessionStorage', 'neptuno_coach_session'), visit_id: uuid() };
        try {

            const v = await call(
                'registerCoachVisit',
                ids
            );

            registered = v.verified === true;

            if (registered) {

                lastTick = lastActivity = performance.now();

                timer = setInterval(tick, 1000);

                setInterval(flush, 30000);

                if (
                    settings.show_views ||
                    settings.show_unique
                ) {

                    const fresh = await call(
                        'getCoachSharedArticle'
                    );

                    render(
                        fresh.article,
                        d.article.content_type === 'interactive_html'
                    );

                }

            }

        } catch (_) {

            $('status').textContent =
                'Reading statistics temporarily unavailable.';

            $('status').hidden = false;

        }
        try { await comments(true); } catch (_) { $('comment-status').textContent = 'Comments temporarily unavailable.'; }
    }
    // Register activity listeners only for regular readers.
    if (!adminPreview) {

        for (const e of [
            'pointerdown',
            'pointermove',
            'keydown',
            'scroll',
            'touchstart'
        ]) {

            window.addEventListener(e, () => {

                lastActivity = performance.now();

            }, { passive: true });

        }

        document.addEventListener('visibilitychange', () => {

            lastTick = performance.now();

            if (document.hidden) {

                flush();

            } else {

                lastActivity = lastTick;

            }

        });

        window.addEventListener('pagehide', () => {

            clearInterval(timer);

            flush();

        });

    }
    $('more').onclick = async () => { $('more').disabled = true; try { await comments(); } catch (_) { $('comment-status').textContent = 'Could not load comments.'; } finally { $('more').disabled = false; } };
    $('comment-form').onsubmit = async e => { e.preventDefault(); if (!ids || !settings.allow_comments) return; const button = e.currentTarget.querySelector('button'); if (button.disabled) return; const text = $('comment').value.trim(); if (!text || text.length > 1000) return; if (!pending || pending.comment_text !== text) pending = { comment_id: uuid(), comment_text: text }; button.disabled = true; try { const d = await call('submitCoachComment', { ...pending, visitor_id: ids.visitor_id }); if (!d.verified) throw Error(); pending = null; $('comment').value = ''; $('comment-status').textContent = d.status === 'pending' ? 'Submitted for approval.' : 'Comment submitted.'; try { await comments(true); } catch (_) { } } catch (_) { $('comment-status').textContent = 'Comment could not be confirmed. Please retry later.'; } finally { button.disabled = false; } };
window.coachReaderStarted = true;

start().catch(error => {

    console.error('[COACH READER]', error);

    if (typeof CoachInteractive !== 'undefined') {

        CoachInteractive.destroy(
            $('content')
        );

    }

    $('publication').hidden = true;
    $('comments').hidden = true;
    $('brand').hidden = true;

    const status = $('status');

    status.classList.remove('is-loading');
    status.setAttribute('aria-busy', 'false');
    status.hidden = false;

    status.textContent =
        'This publication is unavailable or the link has expired.';

});

})();
