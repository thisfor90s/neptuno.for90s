/* NEPTUNO FZ - COACH SECURE SHARE V1.0 */
// 01. Configuration and contracts
const CS_SCHEMAS = Object.freeze({
    Coach_Shares: 'idx article_id slug token_hash created_at expires_at revoked revoked_at last_access_at access_count unique_count reading_seconds reading_samples show_brand show_views show_unique show_reading_time show_comments allow_comments moderate_comments updated_at show_created_at show_updated_at title_color share_url show_title'.split(' '),
    Coach_Visits: 'idx share_id visitor_hash session_hash started_at last_seen_at reading_seconds is_unique article_id'.split(' '),
    Coach_Comments: 'idx share_id visitor_hash comment_text created_at updated_at status admin_read admin_read_at'.split(' ')
});
const CS_SETTINGS = Object.freeze({
    show_brand: true,
    show_title: true,
    show_views: true,
    show_unique: false,
    show_reading_time: true,
    show_comments: true,
    allow_comments: true,
    moderate_comments: false,
    show_created_at: false,
    show_updated_at: false,
    title_color: '#6D28D9'
});
const CS_PUBLIC = ['getCoachSharedArticle', 'registerCoachVisit', 'updateCoachReadingTime', 'submitCoachComment', 'getCoachPublicComments'];
const CS_PRIVATE = [
    'createCoachShare',
    'updateCoachShareSettings',
    'getCoachShareStatus',
    'revokeCoachShare',
    'getCoachShareInsights',
    'getCoachShareVisits',
    'getCoachShareComments',
    'moderateCoachComment',
    'setCoachCommentRead',
    'markCoachCommentsRead',
    'getCoachNotifications'
];
function csRequire_(ok, message) {
    if (!ok)
        throw new Error(message || 'Invalid share request');
}
function csHash_(s) {
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}
function csToken_(s) {
    csRequire_(typeof s === 'string' && /^[A-Za-z0-9]{16}$/.test(s));
    return s;
}
function csSlug_(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120).replace(/-+$/g, '') || 'article';
}
function csId_(s) {
    return coachValidateId_(s);
}
function csNewId_() {
    return Utilities.getUuid().toLowerCase();
}
function csNow_() {
    return new Date().toISOString();
}
function csActive_(s, now) {
    return s.revoked === false && (s.expires_at === '' || Date.parse(s.expires_at) > now);
}
function csExpiration_(days, now) {
    csRequire_([0, 1, 7, 30].includes(days));
    return days === 0 ? '' : new Date(now + days * 86400000).toISOString();
}
function csTitleColor_(value) {
    csRequire_(typeof value === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(value), 'Invalid title color');
    return value.toUpperCase();
}
function csSettings_(input, base) {
    csRequire_(input &&
        typeof input === 'object' &&
        !Array.isArray(input));
    const out = { ...base };
    Object.keys(input).forEach(k => {
        csRequire_(Object.prototype.hasOwnProperty.call(CS_SETTINGS, k));
        if (k === 'title_color') {
            out[k] = csTitleColor_(input[k]);
            return;
        }
        csRequire_(typeof input[k] === 'boolean');
        out[k] = input[k];
    });
    return out;
}
function csSettingsOf_(s) {
    const out = {};
    Object.keys(CS_SETTINGS).forEach(k => out[k] = s[k]);
    return out;
}
// 02. Storage. Visit rows are authoritative; counters in Shares are derived snapshots.
function csRead_(name) {
    const h = CS_SCHEMAS[name];
    const end = String.fromCharCode(64 + h.length);
    const rows = Sheets.Spreadsheets.Values.get(COACH_SHEET_ID, "'" + name + "'!A:" + end, { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
    csRequire_(rows.length && rows[0].length === h.length && h.every((k, i) => rows[0][i] === k), 'Invalid share schema');
    const ids = new Set();
    return rows.slice(1).flatMap((r, i) => {
        if (!r.some(v => v !== '' && v != null))
            return [];
        if (name === 'Coach_Shares') {

            csRequire_(
                r.length >= 23 &&
                r.length <= h.length,
                'Invalid share row'
            );

            if (r[23] === undefined || r[23] === '') {

                r[23] = CS_SETTINGS.title_color;

            }

            if (r[24] === undefined) {

                r[24] = '';

            }

            // Backward compatibility for existing publications.

            if (r[25] === undefined || r[25] === '') {

                r[25] = true;

            }

            csRequire_(
                typeof r[25] === 'boolean',
                'Invalid publication title visibility'
            );

        }
        if (name === 'Coach_Comments') {
            csNormalizeCommentReadRow_(r);
        }
        csRequire_(r.length === h.length, 'Invalid share row');
        const o = { _row: i + 2 };
        h.forEach((k, j) => o[k] = r[j]);
        csId_(o.idx);
        csRequire_(!ids.has(o.idx), 'Duplicate share row');
        ids.add(o.idx);
        return [o];
    });
}
function csNormalizeCommentReadRow_(r) {
    csRequire_(r.length >= 7 && r.length <= 9, 'Invalid comment row');
    if (r[7] === undefined || r[7] === '') {
        csRequire_(!r[8], 'Invalid comment read state');
        r[7] = true;
    }
    if (r[8] === undefined) {
        r[8] = '';
    }
    csRequire_(typeof r[7] === 'boolean', 'Invalid comment read state');
    csRequire_(typeof r[8] === 'string' && (r[8] === '' || Number.isFinite(Date.parse(r[8]))), 'Invalid comment read date');
    csRequire_(r[7] || r[8] === '', 'Invalid comment read state');
    return r;
}
function csCells_(name, o) {
    return { values: CS_SCHEMAS[name].map(k => {
            const v = o[k];
            csRequire_(['string', 'number', 'boolean'].includes(typeof v));
            return { userEnteredValue: typeof v === 'boolean' ? { boolValue: v } : typeof v === 'number' ? { numberValue: v } : { stringValue: v } };
        }) };
}
function csCommit_(changes) {
    const meta = Sheets.Spreadsheets.get(COACH_SHEET_ID, { fields: 'sheets(properties(sheetId,title))' }).sheets || [];
    const requests = changes.map(({ name, row }) => {
        const sheet = meta.find(s => s.properties.title === name);
        csRequire_(sheet, 'Share sheet unavailable');
        const sheetId = sheet.properties.sheetId;
        const rows = [csCells_(name, row)];
        return row._row ? { updateCells: { start: { sheetId, rowIndex: row._row - 1, columnIndex: 0 }, rows, fields: 'userEnteredValue' } } : { appendCells: { sheetId, rows, fields: 'userEnteredValue' } };
    });
    Sheets.Spreadsheets.batchUpdate({ requests }, COACH_SHEET_ID);
    const checked = {};
    changes.forEach(({ name, row }) => {
        if (!checked[name])
            checked[name] = csRead_(name);
        const actual = checked[name].find(x => x.idx === row.idx);
        csRequire_(actual && CS_SCHEMAS[name].every(k => actual[k] === row[k]), 'Share write unconfirmed');
    });
}
function csArticle_(id, owner) {
    return coachFindArticle_(coachReadRows_(), csId_(id), owner).row;
}
function csPublicArticle_(id) {
    const a = coachReadRows_().filter(r => r[0] === id);
    csRequire_(a.length === 1 && a[0][8] === 'h', 'Shared article unavailable');
    return a[0];
}
function csShares_() {
    const rows = csRead_('Coach_Shares');
    const hashes = new Set();
    const active = new Set();
    rows.forEach(s => {
        csId_(s.article_id);
        csRequire_(typeof s.token_hash === 'string' && /^[a-f0-9]{64}$/.test(s.token_hash) && !hashes.has(s.token_hash));
        hashes.add(s.token_hash);
        csRequire_(typeof s.revoked === 'boolean' && (s.expires_at === '' || Number.isFinite(Date.parse(s.expires_at))));
        Object.keys(CS_SETTINGS).forEach(k => {
            if (k === 'title_color') {
                csTitleColor_(s[k]);
                return;
            }
            csRequire_(typeof s[k] === 'boolean');
        });
        if (csActive_(s, Date.now())) {
            csRequire_(!active.has(s.article_id));
            active.add(s.article_id);
        }
    });
    return rows;
}
function csResolve_(p) {
    const hash = csHash_(csToken_(p.note));
    csRequire_(typeof p.name === 'string' && p.name.length <= 120 && csSlug_(p.name) === p.name);
    const s = csShares_().find(x => x.token_hash === hash && x.slug === p.name && csActive_(x, Date.now()));
    csRequire_(s, 'Shared article unavailable');
    return { s, a: csPublicArticle_(s.article_id) };
}
function csOwned_(p, owner) {
    const a = csArticle_(p.article_id, owner);
    const shares = csShares_().filter(s => s.article_id === a[0]);
    return { a, shares, s: shares.find(s => s.idx === p.share_id) };
}
function csStatus_(s) {
    const { token_hash, share_url, _row, ...out } = s;
    return { ...out, active: csActive_(s, Date.now()) };
}
// Validate canonical URL against the server-derived slug and token.
function csShareUrl_(value, slug, token) {
    csRequire_(typeof value === 'string' && value.length <= 2048, 'Invalid share URL');
    const match = /^(https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?|http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?)(\/[A-Za-z0-9_./~-]*)\?name=([a-z0-9-]+)&note=([A-Za-z0-9]{16})$/.exec(value);
    csRequire_(match && match[3] === slug && match[4] === token && !/(?:^|\/)\.{1,2}(?:\/|$)/.test(match[2]), 'Invalid share URL');
    return value;
}
function csRecoverUrl_(s) {
    if (!s || !csActive_(s, Date.now()) || !s.share_url)
        return '';
    const token = s.share_url.slice(-16);
    csShareUrl_(s.share_url, s.slug, csToken_(token));
    csRequire_(csHash_(token) === s.token_hash, 'Invalid share URL');
    return s.share_url;
}
// 03. Links and settings
function csCreate_(p, owner) {
    const { a, shares } = csOwned_(p, owner);
    const all = csShares_();
    const hash = csHash_(csToken_(p.share_token));
    const now = Date.now();
    const stamp = new Date(now).toISOString();
    const expiration = csExpiration_(p.expiration_days, now);
    const settings = csSettings_(p.settings || {}, CS_SETTINGS);
    const old = shares.find(s => csActive_(s, now));
    const same = all.find(s => s.token_hash === hash);
    if (same) {
        csRequire_(old && old.idx === same.idx, 'Share token already used');
        if (p.share_url !== undefined) {
            const url = csShareUrl_(p.share_url, same.slug, p.share_token);
            if (!same.share_url) {
                const next = { ...same, share_url: url };
                csCommit_([{ name: 'Coach_Shares', row: next }]);
                return { verified: true, replayed: true, share: csStatus_(next), share_url: csRecoverUrl_(next) };
            }
        }
        return { verified: true, replayed: true, share: csStatus_(same), share_url: csRecoverUrl_(same) };
    }
    if (old)
        csRequire_(p.replace === true && p.expected_share_id === old.idx, 'Active share already exists');
    const s = { idx: csNewId_(), article_id: a[0], slug: csSlug_(a[1]), token_hash: hash, created_at: stamp, expires_at: expiration, revoked: false, revoked_at: '', last_access_at: '', access_count: 0, unique_count: 0, reading_seconds: 0, reading_samples: 0, updated_at: stamp, ...settings, share_url: p.share_url === undefined ? '' : csShareUrl_(p.share_url, csSlug_(a[1]), p.share_token) };
    const changes = [];
    if (old)
        changes.push({ name: 'Coach_Shares', row: { ...old, share_url: '', revoked: true, revoked_at: stamp, updated_at: coachTimestamp_(old.updated_at) } });
    changes.push({ name: 'Coach_Shares', row: s });
    csCommit_(changes);
    return { verified: true, share: csStatus_(s), share_url: csRecoverUrl_(s) };
}
function csUpdate_(p, s) {
    csRequire_(s && csActive_(s, Date.now()), 'Share unavailable');
    csRequire_(p.expected_updated_at === s.updated_at, 'Share configuration changed');
    const next = { ...s, ...csSettings_(p.settings, csSettingsOf_(s)), updated_at: coachTimestamp_(s.updated_at) };
    if (p.expiration_days !== undefined)
        next.expires_at = csExpiration_(p.expiration_days, Date.now());
    csCommit_([{ name: 'Coach_Shares', row: next }]);
    return { verified: true, share: csStatus_(next) };
}
function csRevoke_(s) {
    csRequire_(s, 'Share unavailable');
    if (s.revoked)
        return { verified: true, share: csStatus_(s) };
    const next = { ...s, share_url: '', revoked: true, revoked_at: csNow_(), updated_at: coachTimestamp_(s.updated_at) };
    csCommit_([{ name: 'Coach_Shares', row: next }]);
    return { verified: true, share: csStatus_(next) };
}
// 04. Analytics. Identifiers are scoped to the article, not to the whole site.
function csIdentity_(article, id) {
    return csHash_(article + ':' + csId_(id));
}
function csMetrics_(visits) {
    return { access_count: visits.length, unique_count: new Set(visits.map(v => v.visitor_hash)).size, reading_seconds: visits.reduce((n, v) => n + v.reading_seconds, 0), reading_samples: visits.filter(v => v.reading_seconds > 0).length, last_access_at: visits.reduce((s, v) => v.started_at > s ? v.started_at : s, '') };
}
function csVisits_(article) {
    return csRead_('Coach_Visits').filter(v => v.article_id === article);
}
function csVisit_(p, s) {
    const id = csId_(p.visit_id), visitor = csIdentity_(s.article_id, p.visitor_id), session = csIdentity_(s.article_id, p.session_id);
    const all = csRead_('Coach_Visits');
    const existing = all.find(v => v.idx === id);
    if (existing) {
        csRequire_(existing.share_id === s.idx && existing.visitor_hash === visitor && existing.session_hash === session);
        return { verified: true, visit_id: id, replayed: true };
    }
    const visits = all.filter(v => v.article_id === s.article_id);
    const stamp = csNow_();
    const v = { idx: id, share_id: s.idx, visitor_hash: visitor, session_hash: session, started_at: stamp, last_seen_at: stamp, reading_seconds: 0, is_unique: !visits.some(x => x.visitor_hash === visitor), article_id: s.article_id };
    const metrics = csMetrics_([...visits.filter(x => x.share_id === s.idx), v]);
    csCommit_([{ name: 'Coach_Visits', row: v }, { name: 'Coach_Shares', row: { ...s, ...metrics } }]);
    return { verified: true, visit_id: id, is_unique: v.is_unique };
}
function csReading_(p, s) {
    const visits = csVisits_(s.article_id);
    const v = visits.find(x => x.idx === csId_(p.visit_id) && x.share_id === s.idx && x.visitor_hash === csIdentity_(s.article_id, p.visitor_id) && x.session_hash === csIdentity_(s.article_id, p.session_id));
    csRequire_(v, 'Visit unavailable');
    const seconds = p.reading_seconds;
    csRequire_(Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 14400);
    if (seconds <= v.reading_seconds)
        return { verified: true, reading_seconds: v.reading_seconds };
    const now = Date.now();
    csRequire_(seconds <= Math.floor((now - Date.parse(v.started_at)) / 1000) + 2 && seconds - v.reading_seconds <= Math.ceil((now - Date.parse(v.last_seen_at)) / 1000) + 2, 'Invalid reading time');
    const next = { ...v, reading_seconds: seconds, last_seen_at: new Date(now).toISOString() };
    const metrics = csMetrics_(visits.filter(x => x.share_id === s.idx).map(x => x.idx === v.idx ? next : x));
    csCommit_([{ name: 'Coach_Visits', row: next }, { name: 'Coach_Shares', row: { ...s, ...metrics } }]);
    return { verified: true, reading_seconds: seconds };
}
function csPage_(rows, p) {
    const offset = p.offset === undefined ? 0 : p.offset;
    const limit = p.limit === undefined ? 50 : p.limit;
    csRequire_(Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(limit) && limit >= 1 && limit <= 100);
    return { total: rows.length, items: rows.slice(offset, offset + limit).map(({ _row, ...r }) => r) };
}
// 05. Anonymous comments
function csComments_(shareIds) {
    return csRead_('Coach_Comments').filter(c => shareIds.includes(c.share_id));
}
function csComment_(p, s) {
    csRequire_(s.allow_comments, 'Comments disabled');
    const id = csId_(p.comment_id);
    const visitor = csIdentity_(s.article_id, p.visitor_id);
    csRequire_(typeof p.comment_text === 'string');
    const text = p.comment_text.trim();
    csRequire_(text.length >= 1 && text.length <= 1000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text));
    const all = csRead_('Coach_Comments');
    const old = all.find(c => c.idx === id);
    if (old) {
        csRequire_(old.share_id === s.idx && old.visitor_hash === visitor && old.comment_text === text);
        return { verified: true, status: old.status };
    }
    const now = Date.now();
    const recent = all.filter(c => c.share_id === s.idx && now - Date.parse(c.created_at) < 60000);
    csRequire_(recent.length < 20 && !recent.some(c => c.visitor_hash === visitor), 'Comment rate limit');
    const stamp = new Date(now).toISOString();
    const c = { idx: id, share_id: s.idx, visitor_hash: visitor, comment_text: text, created_at: stamp, updated_at: stamp, status: s.moderate_comments ? 'pending' : 'approved', admin_read: false, admin_read_at: '' };
    csCommit_([{ name: 'Coach_Comments', row: c }]);
    return { verified: true, status: c.status };
}
function csPublicComments_(p, s) {
    if (!s.show_comments)
        return { total: 0, items: [] };
    const rows = csComments_([s.idx]).filter(c => c.status === 'approved').sort((a, b) => b.created_at.localeCompare(a.created_at)).map(c => ({ idx: c.idx, comment_text: c.comment_text, created_at: c.created_at }));
    return csPage_(rows, p);
}
function csModerate_(p, shares) {
    const c = csComments_(shares.map(s => s.idx)).find(x => x.idx === csId_(p.comment_id));
    csRequire_(c && c.status !== 'deleted', 'Comment unavailable');
    csRequire_(['approved', 'rejected', 'deleted'].includes(p.status));
    csRequire_(p.expected_updated_at === c.updated_at, 'Comment changed');
    const next = { ...c, status: p.status, updated_at: coachTimestamp_(c.updated_at) };
    csCommit_([{ name: 'Coach_Comments', row: next }]);
    return { verified: true, status: next.status, updated_at: next.updated_at };
}
// Administrative read state is independent of moderation.
function csCommentReadNext_(c, read, stamp) {
    csRequire_(c && c.status !== 'deleted', 'Comment unavailable');
    csRequire_(typeof read === 'boolean');
    if (c.admin_read === read) {
        return c;
    }
    return { ...c, admin_read: read, admin_read_at: read ? stamp : '' };
}
function csSetCommentRead_(p, shares) {
    const id = csId_(p.comment_id);
    const c = csComments_(shares.map(s => s.idx)).find(x => x.idx === id);
    const next = csCommentReadNext_(c, p.admin_read, csNow_());
    if (next !== c) {
        csCommit_([{ name: 'Coach_Comments', row: next }]);
    }
    return { verified: true, comment_id: id, admin_read: next.admin_read, admin_read_at: next.admin_read_at };
}
function csMarkCommentsRead_(p, shares) {
    // Only explicitly supplied IDs are acknowledged; concurrent arrivals remain unread.
    csRequire_(Array.isArray(p.comment_ids) && p.comment_ids.length >= 1 && p.comment_ids.length <= 100);
    const ids = new Set(p.comment_ids.map(csId_));
    const rows = csComments_(shares.map(s => s.idx));
    const stamp = csNow_();
    const changes = [];
    ids.forEach(id => {
        const c = rows.find(x => x.idx === id);
        const next = csCommentReadNext_(c, true, stamp);
        if (next !== c) {
            changes.push({ name: 'Coach_Comments', row: next });
        }
    });
    if (changes.length) {
        csCommit_(changes);
    }
    return { verified: true, marked_count: changes.length };
}
// 06. Public reader. Hidden fields are omitted server-side.
function csReader_(s, a) {

    const contentType =
        coachValidateContentType_(a[12]);

    const interactive =
        contentType === COACH_CONTENT_TYPES.INTERACTIVE_HTML;

    csRequire_(
        !interactive || COACH_INTERACTIVE_ENABLED,
        'Interactive publication unavailable'
    );

    const html = interactive

        ? coachValidateInteractiveHtml_(a[3])

        : coachValidateHtml_(a[3]);

    const out = {

        title: a[1],

        topic: a[2],

        content_type: contentType,

        content_html: html.html,

        settings: csSettingsOf_(s)

    };
    if (s.show_created_at)
        out.created_at = a[9];
    if (s.show_updated_at)
        out.updated_at = a[10];
    if (s.show_reading_time && html.wordCount > 0)
        out.estimated_minutes = Math.ceil(html.wordCount / 200);
    if (s.show_views || s.show_unique) {
        const m = csMetrics_(csVisits_(s.article_id));
        if (s.show_views)
            out.access_count = m.access_count;
        if (s.show_unique)
            out.unique_count = m.unique_count;
    }
    return { article: out };
}

// =====================================================
// COACH - CENTRALIZED NOTIFICATION ENGINE
// =====================================================

function csBuildNotifications_(articles, shares, comments, owner) {

    // Identify articles belonging to the authenticated owner.
    // Archived articles remain eligible.

    const articleMap = new Map();
    const articleIds = new Set();

    articles.forEach(row => {

        csRequire_(
            !articleIds.has(row[0]),
            'Duplicate article'
        );

        articleIds.add(row[0]);

        if (
            row[8] !== 'h' ||
            row[11] !== owner
        ) {
            return;
        }

        articleMap.set(row[0], {
            article_id: row[0],
            title: row[1]
        });

    });

    // Associate all historical shares with owned articles.
    // Expired and revoked shares remain eligible.

    const shareMap = new Map();

    shares.forEach(share => {

        if (!articleMap.has(share.article_id)) {
            return;
        }

        shareMap.set(
            share.idx,
            share.article_id
        );

    });

    // Aggregate unread comments by article.

    const notifications = new Map();

    let totalUnread = 0;

    comments.forEach(comment => {

        if (
            comment.admin_read !== false ||
            comment.status === 'deleted'
        ) {
            return;
        }

        const articleId = shareMap.get(
            comment.share_id
        );

        if (!articleId) {
            return;
        }

        if (!notifications.has(articleId)) {

            const article = articleMap.get(articleId);

            notifications.set(articleId, {
                article_id: article.article_id,
                title: article.title,
                unread_count: 0,
                last_comment_at: ''
            });

        }

        const item = notifications.get(articleId);

        item.unread_count += 1;

        totalUnread += 1;

        if (
            comment.created_at >
            item.last_comment_at
        ) {

            item.last_comment_at =
                comment.created_at;

        }

    });

    // Most recent notifications first.

    const items = Array.from(
        notifications.values()
    ).sort((a, b) => {

        return b.last_comment_at.localeCompare(
            a.last_comment_at
        );

    });

    return {
        total_unread: totalUnread,
        articles_with_unread: items.length,
        articles: items
    };

}

// =====================================================
// COACH - ARTICLE ENGAGEMENT SUMMARY
// =====================================================

function csBuildPublicationSummary_(
    articles,
    shares,
    visits,
    owner,
    now = Date.now()
) {

    // Identify articles belonging to the authenticated owner.

    const ownedIds = new Set(
        articles
            .filter(row =>
                row[8] === 'h' &&
                row[11] === owner
            )
            .map(row => row[0])
    );

    const publications = new Map();

    // Include only articles with an active publication.

    shares.forEach(share => {

        if (
            !ownedIds.has(share.article_id) ||
            !csActive_(share, now)
        ) {
            return;
        }

        publications.set(share.article_id, {
            article_id: share.article_id,
            access_count: 0,
            last_access_at: ''
        });

    });

    // Aggregate historical visits across all publication links.

    visits.forEach(visit => {

        const item = publications.get(
            visit.article_id
        );

        if (!item) return;

        item.access_count++;

        if (
            visit.started_at >
            item.last_access_at
        ) {

            item.last_access_at =
                visit.started_at;

        }

    });

    return Array.from(
        publications.values()
    );

}


// =====================================================
// COACH - NOTIFICATION SERVICE
// =====================================================

function csNotifications_(owner) {

    csRequire_(
        typeof owner === 'string' &&
        owner.trim() !== '',
        'Authorization required'
    );

    const articles = coachReadRows_();

    const shares = csShares_();

    const comments = csRead_('Coach_Comments');

    const visits = csRead_('Coach_Visits');

    const notifications = csBuildNotifications_(
        articles,
        shares,
        comments,
        owner
    );

    const publications = csBuildPublicationSummary_(
        articles,
        shares,
        visits,
        owner
    );

    return {
        ...notifications,
        publications
    };

}

// 07. Dispatcher. Same script lock as Coach mutations; no nested locks.
function coachShareDispatch_(action, payload) {
    const pub = CS_PUBLIC.includes(action);
    let lock, locked = false;
    try {
        csRequire_(pub || CS_PRIVATE.includes(action));
        const p = payload;
        csRequire_(p && typeof p === 'object' && !Array.isArray(p));
        if (pub) {
            csToken_(p.note);
            csRequire_(typeof p.name === 'string' && p.name.length <= 120 && csSlug_(p.name) === p.name);
        }
        else
            coachRequireSession_(p);
        lock = LockService.getScriptLock();
        lock.waitLock(10000);
        locked = true;
        let result;
        if (pub) {
            const { s, a } = csResolve_(p);
            switch (action) {
                case 'getCoachSharedArticle':
                    result = csReader_(s, a);
                    break;
                case 'registerCoachVisit':
                    result = csVisit_(p, s);
                    break;
                case 'updateCoachReadingTime':
                    result = csReading_(p, s);
                    break;
                case 'submitCoachComment':
                    result = csComment_(p, s);
                    break;
                case 'getCoachPublicComments':
                    result = csPublicComments_(p, s);
                    break;
            }
        }
        else {

            const owner = coachRequireSession_(p).owner;

            if (action === 'getCoachNotifications') {

                result = csNotifications_(owner);

            } else if (action === 'createCoachShare') {

                result = csCreate_(p, owner);

            } else {

                const { a, shares, s } = csOwned_(p, owner);
                switch (action) {
                    case 'updateCoachShareSettings':
                        result = csUpdate_(p, s);
                        break;
                    case 'revokeCoachShare':
                        result = csRevoke_(s);
                        break;
                    case 'getCoachShareStatus': {
                        const active = shares.find(x => csActive_(x, Date.now()));
                        result = { active: active ? csStatus_(active) : null, history: shares.map(csStatus_), share_url: csRecoverUrl_(active) };
                        break;
                    }
                    case 'getCoachShareInsights': {
                        const visits = csVisits_(a[0]);
                        const m = csMetrics_(visits);
                        const comments = csComments_(shares.map(x => x.idx));
                        result = { ...m, average_reading_seconds: m.reading_samples ? Math.round(m.reading_seconds / m.reading_samples) : 0, estimated_minutes: a[5] > 0 ? Math.ceil(a[5] / 200) : null, approved_comments: comments.filter(c => c.status === 'approved').length, pending_comments: comments.filter(c => c.status === 'pending').length };
                        break;
                    }
                    case 'getCoachShareVisits':
                        result = csPage_(csVisits_(a[0]).sort((x, y) => y.started_at.localeCompare(x.started_at)), p);
                        break;
                    case 'getCoachShareComments':
                        result = csPage_(csComments_(shares.map(x => x.idx)).sort((x, y) => y.created_at.localeCompare(x.created_at)), p);
                        break;
                    case 'setCoachCommentRead':
                        result = csSetCommentRead_(p, shares);
                        break;
                    case 'markCoachCommentsRead':
                        result = csMarkCommentsRead_(p, shares);
                        break;
                    case 'moderateCoachComment':
                        result = csModerate_(p, shares);
                        break;
                }
            }
        }
        return apiSuccess(result);
    }
    catch (e) {
        const safe = ['Authorization required', 'Session expired or unavailable', 'Invalid session', 'Invalid share request', 'Share unavailable', 'Active share already exists', 'Share token already used', 'Share configuration changed', 'Comment changed', 'Comment unavailable', 'Invalid share URL'];
        return apiError(pub ? 'Shared publication request rejected' : safe.includes(e.message) ? e.message : 'Share request rejected or storage unavailable');
    }
    finally {
        if (locked)
            lock.releaseLock();
    }
}
// 08. Non-destructive Apps Script tests
function csAssert_(ok, label) {
    if (!ok)
        throw new Error('[FAIL] ' + label);
    Logger.log('[PASS] ' + label);
}
function csReject_(fn, label) {
    let rejected = false;
    try {
        fn();
    }
    catch (e) {
        rejected = true;
    }
    csAssert_(rejected, label);
}
function testCoachShareUnit() {
    const now = Date.now();
    csAssert_(csSlug_('Ética y superación') === 'etica-y-superacion', 'Spanish slug');
    csAssert_(csSlug_("L’importanza della felicità") === 'limportanza-della-felicita', 'Italian slug');
    csAssert_(csToken_('K7mP2xR9vT4nQ8aB').length === 16, 'Token length');
    csReject_(() => csToken_('short'), 'Invalid token');
    csAssert_(csHash_('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256');
    csAssert_(csExpiration_(0, now) === '' && !csActive_({ revoked: false, expires_at: new Date(now).toISOString() }, now), 'Expiration');
    csReject_(() => csSettings_({ show_brand: 'true' }, CS_SETTINGS), 'Strict boolean');
    csAssert_(csMetrics_([{ visitor_hash: 'a', reading_seconds: 20, started_at: '2026-01-01' }, { visitor_hash: 'a', reading_seconds: 0, started_at: '2026-01-02' }]).unique_count === 1, 'Unique visitor');
    Logger.log('RESULT: UNIT TESTS PASSED');
}
function testCoachShareConfiguration() {
    Object.keys(CS_SCHEMAS).forEach(n => csAssert_(Array.isArray(csRead_(n)), n + ' schema'));
    csAssert_(Array.isArray(coachReadRows_()), 'Coach source');
    Logger.log('RESULT: CONFIGURATION VALIDATED');
}
function testCoachShareSecurity() {
    CS_PRIVATE.forEach(a => csAssert_(coachShareDispatch_(a, {}).success === false, 'Unauthorized ' + a));
    CS_PUBLIC.forEach(a => csAssert_(coachShareDispatch_(a, { note: 'bad' }).success === false, 'Malformed ' + a));
    csAssert_(!('token_hash' in csStatus_({ token_hash: 'secret', revoked: false, expires_at: '' })), 'Hash excluded');
    Logger.log('RESULT: SECURITY TESTS PASSED');
}
function testCoachShareTitleColor() {
    csAssert_(CS_SETTINGS.title_color === '#6D28D9', 'Default title color');
    csAssert_(csTitleColor_('#013362') === '#013362', 'Custom title color');
    csAssert_(csTitleColor_('#6d28d9') === '#6D28D9', 'Color normalization');
    csReject_(() => csTitleColor_('red'), 'Invalid color name');
    csReject_(() => csTitleColor_('#123'), 'Invalid short hexadecimal');
    csReject_(() => csTitleColor_('url(example)'), 'Invalid CSS expression');
    csReject_(() => csSettings_({ show_brand: 'true' }, CS_SETTINGS), 'Strict boolean preserved');
    csAssert_(csSettings_({ title_color: '#013362' }, CS_SETTINGS).title_color === '#013362', 'Custom setting preserved');
    Logger.log('RESULT: TITLE COLOR TESTS PASSED');
}
function testCoachSharePersistentUrl() {
    const token = 'K7mP2xR9vT4nQ8aB';
    const slug = 'test-article';
    const url = 'https://example.com/?name=' + slug + '&note=' + token;
    const row = { slug, token_hash: csHash_(token), share_url: url, revoked: false, expires_at: '' };
    csAssert_(csShareUrl_(url, slug, token) === url, 'Valid URL');
    csAssert_(csRecoverUrl_(row) === url, 'Recover active URL');
    csAssert_(csRecoverUrl_({ ...row, revoked: true }) === '', 'Revoked URL hidden');
    csAssert_(csRecoverUrl_({ ...row, expires_at: '2000-01-01T00:00:00Z' }) === '', 'Expired URL hidden');
    csAssert_(csRecoverUrl_({ ...row, share_url: '' }) === '', 'Legacy URL absent');
    csAssert_(!('share_url' in csStatus_(row)), 'URL excluded from ordinary status');
    csReject_(() => csShareUrl_(url, 'other', token), 'Wrong slug');
    csReject_(() => csShareUrl_(url, slug, 'AAAAAAAAAAAAAAAA'), 'Wrong token');
    csReject_(() => csRecoverUrl_({ ...row, token_hash: csHash_('other') }), 'Hash mismatch');
    csReject_(() => csShareUrl_(url + '&note=' + token, slug, token), 'Duplicate parameter');
    Logger.log('RESULT: PERSISTENT URL TESTS PASSED');
}

function testCoachCommentReadState() {
    const stamp = '2026-11-29T12:00:00.000Z';
    const legacy = csNormalizeCommentReadRow_(Array(7).fill('x'));
    csAssert_(legacy[7] === true && legacy[8] === '', 'Legacy comment read');
    const fresh = csNormalizeCommentReadRow_([...Array(7).fill('x'), false]);
    csAssert_(fresh[7] === false && fresh[8] === '', 'New unread row');
    const c = { status: 'pending', admin_read: false, admin_read_at: '', updated_at: stamp };
    const read = csCommentReadNext_(c, true, stamp);
    csAssert_(read.admin_read && read.admin_read_at === stamp, 'Mark read');
    csAssert_(read.status === c.status && read.updated_at === c.updated_at, 'Moderation unchanged');
    csAssert_(csCommentReadNext_(read, true, stamp) === read, 'Idempotent read');
    const unread = csCommentReadNext_(read, false, stamp);
    csAssert_(!unread.admin_read && unread.admin_read_at === '', 'Mark unread');
    csReject_(() => csCommentReadNext_(c, 'true', stamp), 'Strict boolean');
    csReject_(() => csCommentReadNext_({ ...c, status: 'deleted' }, true, stamp), 'Deleted rejected');
    csReject_(() => csCommentReadNext_(null, true, stamp), 'Missing comment rejected');
    csReject_(() => csNormalizeCommentReadRow_([...Array(7).fill('x'), 'false']), 'Invalid stored state');
    Logger.log('RESULT: COMMENT READ TESTS PASSED');
}


// =====================================================
// TEST - COACH NOTIFICATION ENGINE
// =====================================================

function testCoachNotifications() {

    const owner = 'test-owner';

    const otherOwner = 'another-owner';

    const makeArticle = (id, title, status, articleOwner) => {

        const row = new Array(12).fill('');

        row[0] = id;
        row[1] = title;
        row[8] = status;
        row[11] = articleOwner;

        return row;

    };

    const articles = [
        makeArticle('a1', 'Article One', 'h', owner),
        makeArticle('a2', 'Article Two', 'h', owner),
        makeArticle('a3', 'Private Article', 'h', otherOwner),
        makeArticle('a4', 'Deleted Article', 'n', owner)
    ];

    const shares = [
        {
            idx: 's1',
            article_id: 'a1',
            revoked: false
        },
        {
            idx: 's2',
            article_id: 'a1',
            revoked: true
        },
        {
            idx: 's3',
            article_id: 'a2',
            revoked: false
        },
        {
            idx: 's4',
            article_id: 'a3'
        },
        {
            idx: 's5',
            article_id: 'a4'
        }
    ];

    const makeComment = (shareId, read, status, date) => {

        return {
            share_id: shareId,
            admin_read: read,
            status: status,
            created_at: date
        };

    };

    const comments = [

        makeComment(
            's1', false, 'pending',
            '2026-11-29T10:00:00.000Z'
        ),

        makeComment(
            's2', false, 'approved',
            '2026-11-29T11:00:00.000Z'
        ),

        makeComment(
            's3', false, 'approved',
            '2026-11-29T12:00:00.000Z'
        ),

        makeComment(
            's1', true, 'approved',
            '2026-11-29T13:00:00.000Z'
        ),

        makeComment(
            's1', false, 'deleted',
            '2026-11-29T14:00:00.000Z'
        ),

        makeComment(
            's4', false, 'pending',
            '2026-11-29T15:00:00.000Z'
        ),

        makeComment(
            's5', false, 'pending',
            '2026-11-29T16:00:00.000Z'
        )

    ];

    const result = csBuildNotifications_(
        articles,
        shares,
        comments,
        owner
    );

    csAssert_(
        result.total_unread === 3,
        'Total unread comments'
    );

    csAssert_(
        result.articles_with_unread === 2,
        'Articles with notifications'
    );

    const first = result.articles.find(
        a => a.article_id === 'a1'
    );

    csAssert_(
        first && first.unread_count === 2,
        'Historical shares included'
    );

    csAssert_(
        first.last_comment_at ===
            '2026-11-29T11:00:00.000Z',
        'Read and deleted comments excluded'
    );

    csAssert_(
        !result.articles.some(
            a => a.article_id === 'a3'
        ),
        'Other owner excluded'
    );

    csAssert_(
        !result.articles.some(
            a => a.article_id === 'a4'
        ),
        'Deleted article excluded'
    );

    csAssert_(
        result.articles[0].article_id === 'a2',
        'Most recent notification first'
    );

    const empty = csBuildNotifications_(
        articles,
        shares,
        [],
        owner
    );

    csAssert_(
        empty.total_unread === 0 &&
        empty.articles_with_unread === 0 &&
        empty.articles.length === 0,
        'Empty notification state'
    );

    csAssert_(
        result.articles.every(item =>
            Object.keys(item).sort().join(',') ===
            'article_id,last_comment_at,title,unread_count'
        ),
        'Notification response fields restricted'
    );

    csAssert_(
        coachShareDispatch_(
            'getCoachNotifications',
            {}
        ).success === false,
        'Unauthorized notification request'
    );

    Logger.log(
        'RESULT: NOTIFICATION TESTS PASSED'
    );

}


// =====================================================
// TEST - COACH ARTICLE ENGAGEMENT SUMMARY
// =====================================================

function testCoachPublicationSummary() {

    const owner = 'test-owner';

    const now = Date.parse(
        '2026-12-05T15:00:00.000Z'
    );

    const makeArticle = (id, status, articleOwner) => {

        const row = new Array(12).fill('');

        row[0] = id;
        row[8] = status;
        row[11] = articleOwner;

        return row;

    };

    const articles = [
        makeArticle('a1', 'h', owner),
        makeArticle('a2', 'h', owner),
        makeArticle('a3', 'h', owner),
        makeArticle('a4', 'h', owner),
        makeArticle('a5', 'h', 'another-owner'),
        makeArticle('a6', 'n', owner),
        makeArticle('a7', 'h', owner)
    ];

    const shares = [

        {
            idx: 's1',
            article_id: 'a1',
            revoked: false,
            expires_at: ''
        },
        {
            idx: 's2',
            article_id: 'a1',
            revoked: true,
            expires_at: ''
        },
        {
            idx: 's3',
            article_id: 'a2',
            revoked: false,
            expires_at: ''
        },
        {
            idx: 's4',
            article_id: 'a4',
            revoked: true,
            expires_at: ''
        },
        {
            idx: 's5',
            article_id: 'a5',
            revoked: false,
            expires_at: ''
        },
        {
            idx: 's6',
            article_id: 'a6',
            revoked: false,
            expires_at: ''
        },
        {
            idx: 's7',
            article_id: 'a7',
            revoked: false,
            expires_at: '2026-12-01T00:00:00.000Z'
        }

    ];

    const visits = [

        {
            article_id: 'a1',
            share_id: 's1',
            started_at: '2026-12-05T12:00:00.000Z'
        },
        {
            article_id: 'a1',
            share_id: 's2',
            started_at: '2026-12-01T10:00:00.000Z'
        },
        {
            article_id: 'a1',
            share_id: 's1',
            started_at: '2026-12-05T14:00:00.000Z'
        },
        {
            article_id: 'a5',
            share_id: 's5',
            started_at: '2026-12-05T13:00:00.000Z'
        }

    ];

    const result = csBuildPublicationSummary_(
        articles,
        shares,
        visits,
        owner,
        now
    );

    const first = result.find(
        item => item.article_id === 'a1'
    );

    const second = result.find(
        item => item.article_id === 'a2'
    );

    csAssert_(
        result.length === 2,
        'Only owned articles with active publications'
    );

    csAssert_(
        first && first.access_count === 3,
        'Historical visits preserved'
    );

    csAssert_(
        first.last_access_at ===
        '2026-12-05T14:00:00.000Z',
        'Most recent visit identified'
    );

    csAssert_(
        second && second.access_count === 0,
        'Published article without visits'
    );

    csAssert_(
        second.last_access_at === '',
        'No date when no visits exist'
    );

    csAssert_(
        !result.some(item => item.article_id === 'a3'),
        'Unpublished article excluded'
    );

    csAssert_(
        !result.some(item => item.article_id === 'a4'),
        'Revoked publication excluded'
    );

    csAssert_(
        !result.some(item => item.article_id === 'a5'),
        'Other owner excluded'
    );

    csAssert_(
        !result.some(item => item.article_id === 'a6'),
        'Deleted article excluded'
    );

    csAssert_(
        !result.some(item => item.article_id === 'a7'),
        'Expired publication excluded'
    );

    csAssert_(
        result.every(item =>
            Object.keys(item).sort().join(',') ===
            'access_count,article_id,last_access_at'
        ),
        'Publication response fields restricted'
    );

    Logger.log(
        'RESULT: PUBLICATION SUMMARY TESTS PASSED'
    );

}

// =====================================================
// TEST - PUBLICATION DISPLAY SETTINGS
// =====================================================

function testCoachShareDisplaySettings() {

    csAssert_(
        CS_SCHEMAS.Coach_Shares.length === 26 &&
        CS_SCHEMAS.Coach_Shares[25] === 'show_title',
        'Publication title schema'
    );

    csAssert_(
        CS_SETTINGS.show_title === true,
        'Title visible by default'
    );

    csAssert_(
        CS_SETTINGS.allow_comments === true,
        'Anonymous comments enabled by default'
    );

    csAssert_(
        CS_SETTINGS.moderate_comments === false,
        'Approval disabled by default'
    );

    const hidden = csSettings_(
        { show_title: false },
        CS_SETTINGS
    );

    csAssert_(
        hidden.show_title === false,
        'Title visibility can be disabled'
    );

    const visible = csSettings_(
        { show_title: true },
        hidden
    );

    csAssert_(
        visible.show_title === true,
        'Title visibility can be restored'
    );

    csReject_(
        () => csSettings_(
            { show_title: 'false' },
            CS_SETTINGS
        ),
        'Strict title visibility boolean'
    );

    csAssert_(
        csSettingsOf_(hidden).show_title === false,
        'Title visibility included in reader settings'
    );

    Logger.log(
        'RESULT: DISPLAY SETTINGS TESTS PASSED'
    );

}