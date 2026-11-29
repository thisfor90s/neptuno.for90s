/* NEPTUNO FZ - COACH SECURE SHARE V1.0 */
// 01. Configuration and contracts
const CS_SCHEMAS = Object.freeze({
    Coach_Shares: 'idx article_id slug token_hash created_at expires_at revoked revoked_at last_access_at access_count unique_count reading_seconds reading_samples show_brand show_views show_unique show_reading_time show_comments allow_comments moderate_comments updated_at show_created_at show_updated_at title_color share_url'.split(' '),
    Coach_Visits: 'idx share_id visitor_hash session_hash started_at last_seen_at reading_seconds is_unique article_id'.split(' '),
    Coach_Comments: 'idx share_id visitor_hash comment_text created_at updated_at status'.split(' ')
});
const CS_SETTINGS = Object.freeze({
    show_brand: true,
    show_views: true,
    show_unique: false,
    show_reading_time: true,
    show_comments: true,
    allow_comments: false,
    moderate_comments: true,
    show_created_at: false,
    show_updated_at: false,
    title_color: '#6D28D9'
});
const CS_PUBLIC = ['getCoachSharedArticle', 'registerCoachVisit', 'updateCoachReadingTime', 'submitCoachComment', 'getCoachPublicComments'];
const CS_PRIVATE = ['createCoachShare', 'updateCoachShareSettings', 'getCoachShareStatus', 'revokeCoachShare', 'getCoachShareInsights', 'getCoachShareVisits', 'getCoachShareComments', 'moderateCoachComment'];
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
            csRequire_(r.length >= 23 && r.length <= h.length, 'Invalid share row');
            if (r[23] === undefined || r[23] === '')
                r[23] = CS_SETTINGS.title_color;
            if (r[24] === undefined)
                r[24] = '';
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
    const c = { idx: id, share_id: s.idx, visitor_hash: visitor, comment_text: text, created_at: stamp, updated_at: stamp, status: s.moderate_comments ? 'pending' : 'approved' };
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
// 06. Public reader. Hidden fields are omitted server-side.
function csReader_(s, a) {
    const html = coachValidateHtml_(a[3]);
    const out = { title: a[1], topic: a[2], content_html: html.html, settings: csSettingsOf_(s) };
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
            if (action === 'createCoachShare')
                result = csCreate_(p, owner);
            else {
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
