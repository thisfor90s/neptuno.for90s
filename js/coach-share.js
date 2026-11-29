/* NEPTUNO - Coach Publishing Studio: private share manager */
const CoachShareMixin = {
    data() { return { csPanel: null, csArticle: null, csActive: null, csHistory: [], csSettings: {}, csExpiry: 'keep', csLink: '', csBusy: false, csError: '', csNotice: '', csMetrics: null, csVisits: [], csComments: [], csVisitTotal: 0, csCommentTotal: 0, csVisitOffset: 0, csCommentOffset: 0, csTab: 'metrics', csGeneration: 0, csPendingToken: '' }; },
    watch: { activeView(v) { if (v !== 'coach') this.csClose(); }, coachEpoch() { this.csClose(); } },
    methods: {
        csDefaults() {
            return {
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
            };
        },
        csClose() { this.csGeneration++; this.csPanel = null; this.csArticle = null; this.csActive = null; this.csHistory = []; this.csSettings = {}; this.csLink = ''; this.csPendingToken = ''; this.csBusy = false; this.csError = ''; this.csNotice = ''; this.csMetrics = null; this.csVisits = []; this.csComments = []; },
        async csRun(fn) { if (this.csBusy || !this.csArticle || !this.coachSessionAlive()) return; const g = this.csGeneration; this.csBusy = true; this.csError = ''; this.csNotice = ''; try { await fn(g); } catch (e) { if (g === this.csGeneration) this.csError = e.message || 'Request failed'; } finally { if (g === this.csGeneration) this.csBusy = false; } },
        csCall(action, p = {}) { return this.coachCall(action, { ...p, article_id: this.csArticle.idx }); },
        csApply(s) {

            this.csActive = s;
            this.csSettings = this.csDefaults();

            if (s) {

                Object.keys(this.csSettings).forEach(k => {

                    if (k === 'title_color') {

                        this.csSettings[k] =
                            typeof s[k] === 'string' &&
                            /^#[0-9a-fA-F]{6}$/.test(s[k])
                                ? s[k].toUpperCase()
                                : '#6D28D9';

                        return;
                    }

                    if (typeof s[k] === 'boolean') {
                        this.csSettings[k] = s[k];
                    }

                });
            }

            this.csExpiry = s ? 'keep' : '0';
        },
                async csOpen(row, panel) {

            if (
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachForm ||
                this.coachPending
            ) return;

            this.csClose();

            this.csArticle = {
                idx: row.idx,
                title: row.title
            };

            this.csPanel = panel;
            this.csTab = 'metrics';

            this.csApply(null);

            await this.csRun(async g => {

                if (panel === 'share') {

                    const d = await this.csCall(
                        'getCoachShareStatus'
                    );

                    if (g !== this.csGeneration) return;

                    this.csHistory = d.history;

                    this.csApply(d.active);

                    this.csLink = d.active
                        ? (d.share_url || '')
                        : '';

                } else {

                    await this.csLoadInsights(g);

                }

            });

        },
        csBuildLink(title, token) {

            const slug = String(title)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/['\u2019]/g, '')
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 120)
                .replace(/-+$/g, '') || 'article';

            const url = new URL('./', location.href);

            url.searchParams.set('name', slug);
            url.searchParams.set('note', token);

            return url.href;

        },
        csToken() { const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; while (s.length < 16) { const b = crypto.getRandomValues(new Uint8Array(32)); for (const n of b) { if (n < 248 && s.length < 16) s += alphabet[n % 62]; } } return s; },
                async csGenerate() {

            if (
                !/^#[0-9a-fA-F]{6}$/.test(
                    this.csSettings.title_color || ''
                )
            ) {

                this.csError = 'Invalid title color';

                return;

            }

            if (
                this.csActive &&
                !this.csPendingToken &&
                !confirm(
                    'Replace the active link? ' +
                    'The previous link will stop working.'
                )
            ) return;

            await this.csRun(async g => {

                const token =
                    this.csPendingToken ||
                    this.csToken();

                this.csPendingToken = token;

                const shareUrl = this.csBuildLink(
                    this.csArticle.title,
                    token
                );

                const payload = {

                    share_token: token,

                    share_url: shareUrl,

                    settings: {
                        ...this.csSettings
                    },

                    expiration_days:
                        this.csExpiry === 'keep'
                            ? 0
                            : Number(this.csExpiry),

                    replace: !!this.csActive,

                    expected_share_id:
                        this.csActive?.idx

                };

                const d = await this.csCall(
                    'createCoachShare',
                    payload
                );

                if (g !== this.csGeneration) return;

                if (
                    !d.verified ||
                    !d.share?.active ||
                    !d.share_url
                ) {

                    throw Error(
                        'Publication URL not confirmed'
                    );

                }

                this.csLink = d.share_url;

                this.csPendingToken = '';

                this.csApply(d.share);

                this.csNotice =
                    'Link generated and saved successfully.';

            });

        },
        async csSaveSettings() {
                        if (
                !/^#[0-9a-fA-F]{6}$/.test(
                    this.csSettings.title_color || ''
                )
            ) {
                this.csError = 'Invalid title color';
                return;
            }
            await this.csRun(async g => { const p = { share_id: this.csActive.idx, expected_updated_at: this.csActive.updated_at, settings: { ...this.csSettings } }; if (this.csExpiry !== 'keep') p.expiration_days = Number(this.csExpiry); const d = await this.csCall('updateCoachShareSettings', p); if (g !== this.csGeneration) return; if (!d.verified) throw Error('Update not confirmed'); this.csApply(d.share); this.csNotice = 'Settings saved'; }); },
        async csRevoke() { if (!confirm('Revoke this link?')) return; await this.csRun(async g => { const d = await this.csCall('revokeCoachShare', { share_id: this.csActive.idx }); if (g !== this.csGeneration) return; if (!d.verified || !d.share.revoked) throw Error('Revocation not confirmed'); this.csLink = ''; this.csPendingToken = ''; this.csApply(null); this.csNotice = 'Link revoked'; }); },
                async csCopy() {

            if (
                !this.coachSessionAlive() ||
                !this.csActive ||
                !this.csLink ||
                this.csBusy
            ) return;

            if (
                this.csActive.expires_at &&
                Date.parse(this.csActive.expires_at) <= Date.now()
            ) {

                this.csLink = '';

                this.csError = 'This link has expired.';

                return;

            }

            try {

                await navigator.clipboard.writeText(
                    this.csLink
                );

                if (this.csPanel === 'share') {

                    this.csNotice = 'Link copied';

                }

            } catch (error) {

                this.csError =
                    'Copy the link manually.';

            }

        },
        async csLoadInsights(g) { const d = await this.csCall('getCoachShareInsights'); if (g === this.csGeneration) this.csMetrics = d; },
        async csSelectTab(tab, offset = 0) { this.csTab = tab; await this.csRun(async g => { if (tab === 'metrics') return this.csLoadInsights(g); const d = await this.csCall(tab === 'visits' ? 'getCoachShareVisits' : 'getCoachShareComments', { offset, limit: 20 }); if (g !== this.csGeneration) return; if (tab === 'visits') { this.csVisits = d.items; this.csVisitTotal = d.total; this.csVisitOffset = offset; } else { this.csComments = d.items; this.csCommentTotal = d.total; this.csCommentOffset = offset; } }); },
        async csModerate(c, status) { if (status === 'deleted' && !confirm('Delete this comment?')) return; await this.csRun(async g => { const d = await this.csCall('moderateCoachComment', { comment_id: c.idx, status, expected_updated_at: c.updated_at }); if (g !== this.csGeneration) return; if (!d.verified) throw Error('Moderation not confirmed'); const page = await this.csCall('getCoachShareComments', { offset: this.csCommentOffset, limit: 20 }); if (g === this.csGeneration) { this.csComments = page.items; this.csCommentTotal = page.total; this.csNotice = 'Comment updated'; } }); },
        csDate(v) { return v ? new Date(v).toLocaleString('es-CO', { timeZone: 'America/Bogota' }) : '—'; },
        csDuration(v) { v = Number(v) || 0; return Math.floor(v / 60) + 'm ' + v % 60 + 's'; }
    }
};
