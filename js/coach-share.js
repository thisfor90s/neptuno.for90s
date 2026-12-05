/* NEPTUNO - Coach Publishing Studio: private share manager */
const CoachShareMixin = {
    data() {

        return {

            // PUBLICATION MANAGER

            csPanel: null,
            csArticle: null,
            csActive: null,
            csHistory: [],
            csSettings: {},
            csExpiry: 'keep',
            csLink: '',
            csBusy: false,
            csError: '',
            csNotice: '',
            csMetrics: null,
            csVisits: [],
            csComments: [],
            csVisitTotal: 0,
            csCommentTotal: 0,
            csVisitOffset: 0,
            csCommentOffset: 0,
            csTab: 'metrics',
            csGeneration: 0,
            csPendingToken: '',

            // ARTICLE ENGAGEMENT SUMMARY

            csPublicationSummary: {},

            // NOTIFICATION CENTER

            csNotifications: [],
            csUnreadTotal: 0,
            csNotificationsOpen: false,
            csNotificationsLoading: false,
            csNotificationsError: '',
            csNotificationTimer: null,
            csNotificationGeneration: 0

        };

    },
    watch: {

        activeView(value) {

            if (value !== 'coach') {

                this.csClose();
                this.csNotificationsOpen = false;
                this.csStopNotificationTimer();

                return;

            }

            this.csRefreshNotifications();
            this.csStartNotificationTimer();

        },

        coachEpoch() {

            this.csClose();
            this.csResetNotifications();

        },

        isAuthenticated(value) {

            if (!value) {

                this.csResetNotifications();

                return;

            }

            this.csRefreshNotifications();

            if (this.activeView === 'coach') {

                this.csStartNotificationTimer();

            }

        }

    },

    mounted() {

        document.addEventListener(
            'visibilitychange',
            this.csOnVisibilityChange
        );

    },

    beforeDestroy() {

        this.csResetNotifications();

        document.removeEventListener(
            'visibilitychange',
            this.csOnVisibilityChange
        );

    },
    methods: {
        // =============================================
        // NOTIFICATION CENTER
        // =============================================

        csResetNotifications() {

            this.csNotificationGeneration++;

            this.csStopNotificationTimer();

            this.csPublicationSummary = {};

            this.csNotifications = [];
            this.csUnreadTotal = 0;
            this.csNotificationsOpen = false;
            this.csNotificationsLoading = false;
            this.csNotificationsError = '';

        },

        csStartNotificationTimer() {

            this.csStopNotificationTimer();

            if (!this.coachSessionAlive()) return;

            this.csNotificationTimer = setInterval(() => {

                if (!this.coachSessionAlive()) {

                    this.csResetNotifications();

                    return;

                }

                if (
                    this.activeView === 'coach' &&
                    !document.hidden
                ) {

                    this.csRefreshNotifications();

                }

            }, 60000);

        },

        csStopNotificationTimer() {

            if (this.csNotificationTimer !== null) {

                clearInterval(
                    this.csNotificationTimer
                );

                this.csNotificationTimer = null;

            }

        },

        csOnVisibilityChange() {

            if (
                !document.hidden &&
                this.coachSessionAlive() &&
                this.activeView === 'coach'
            ) {

                this.csRefreshNotifications();

            }

        },

        async csRefreshNotifications(force = false) {

            if (!this.coachSessionAlive()) return;

            if (this.csNotificationsLoading && !force) {
                return;
            }

            const generation =
                ++this.csNotificationGeneration;

            const epoch = this.coachEpoch;

            this.csNotificationsLoading = true;
            this.csNotificationsError = '';

            try {

                const data = await this.coachCall(
                    'getCoachNotifications'
                );

                if (
                    generation !== this.csNotificationGeneration ||
                    epoch !== this.coachEpoch ||
                    !this.coachSessionAlive()
                ) return;

                if (
                    !data ||
                    !Array.isArray(data.articles) ||
                    !Number.isInteger(data.total_unread) ||
                    data.total_unread < 0
                ) {

                    throw Error(
                        'Invalid notification response'
                    );

                }

                this.csNotifications = data.articles;
                this.csUnreadTotal = data.total_unread;

                // COACH - ARTICLE ENGAGEMENT SUMMARY

                if (Array.isArray(data.publications)) {

                    const summary = {};

                    data.publications.forEach(item => {

                        if (
                            !item ||
                            typeof item.article_id !== 'string' ||
                            !Number.isSafeInteger(item.access_count) ||
                            item.access_count < 0 ||
                            typeof item.last_access_at !== 'string'
                        ) {
                            return;
                        }

                        summary[item.article_id] = {

                            access_count:
                                item.access_count,

                            last_access_at:
                                item.access_count > 0 &&
                                Number.isFinite(
                                    Date.parse(item.last_access_at)
                                )
                                    ? item.last_access_at
                                    : ''

                        };

                    });

                    this.csPublicationSummary = summary;

                } else {

                    this.csPublicationSummary = {};

                }

            } catch (error) {

                if (
                    generation === this.csNotificationGeneration &&
                    epoch === this.coachEpoch
                ) {

                    this.csNotificationsError =
                        'Notifications temporarily unavailable.';

                    console.warn(
                        '[COACH NOTIFICATIONS]',
                        error.message
                    );

                }

            } finally {

                if (
                    generation === this.csNotificationGeneration &&
                    epoch === this.coachEpoch
                ) {

                    this.csNotificationsLoading = false;

                }

            }

        },

        // =============================================
        // ARTICLE ENGAGEMENT SUMMARY
        // =============================================

        csArticlePublication(articleId) {

            return this.csPublicationSummary[
                String(articleId)
            ] || null;

        },

        csArticleLastVisit(value) {

            if (!value) return '';

            const date = new Date(value);

            if (!Number.isFinite(date.getTime())) {
                return '';
            }

            return date.toLocaleString('es-CO', {

                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
                timeZone: 'America/Bogota'

            });

        },

        csUnreadCount(articleId) {

            const notification =
                this.csNotifications.find(item =>

                    String(item.article_id) ===
                    String(articleId)

                );

            return notification
                ? Number(notification.unread_count) || 0
                : 0;

        },

        csToggleNotifications() {

            this.csNotificationsOpen =
                !this.csNotificationsOpen;

            if (this.csNotificationsOpen) {

                this.csRefreshNotifications();

            }

        },

        async csOpenNotification(item) {

            if (
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachForm ||
                this.coachPending
            ) return;

            this.csNotificationsOpen = false;

            await this.csOpen({

                idx: item.article_id,
                title: item.title

            }, 'insights');

            if (
                this.csPanel === 'insights' &&
                this.csArticle &&
                String(this.csArticle.idx) ===
                    String(item.article_id)
            ) {

                await this.csSelectTab('comments');

            }

        },

        csDefaults() {
            return {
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
            };
        },

        csClose() {

            this.csGeneration++;
            this.csPanel = null;
            this.csArticle = null;
            this.csActive = null;
            this.csHistory = [];
            this.csSettings = {};
            this.csLink = '';
            this.csPendingToken = '';
            this.csBusy = false;
            this.csError = '';
            this.csNotice = '';
            this.csMetrics = null;
            this.csVisits = [];
            this.csComments = [];

        },

        async csRun(fn) {

            if (this.csBusy || !this.csArticle || !this.coachSessionAlive()) return;

            const g = this.csGeneration;
            this.csBusy = true;
            this.csError = '';
            this.csNotice = '';

            try {
                await fn(g);
            } catch (e) {
                if (g === this.csGeneration) this.csError = e.message || 'Request failed';
            } finally {
                if (g === this.csGeneration) this.csBusy = false;
            }

        },

        csCall(action, p = {}) {

            return this.coachCall(action, {
                ...p,
                article_id: this.csArticle.idx
            });

        },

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
                        ? this.csLinkWithColor(d.share_url)
                        : '';

                } else {

                    await this.csLoadInsights(g);

                }

            });

        },

        csLinkWithColor(link) {

            if (!link) return '';

            const color = this.csActive?.title_color;

            if (!/^#[0-9a-fA-F]{6}$/.test(color || '')) {
                return link;
            }

            const url = new URL(link);

            url.hash = 'color=' + color.substring(1).toUpperCase();

            return url.href;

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

        csToken() {

            const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
            let s = '';

            while (s.length < 16) {
                const b = crypto.getRandomValues(new Uint8Array(32));
                for (const n of b) {
                    if (n < 248 && s.length < 16) s += alphabet[n % 62];
                }
            }

            return s;

        },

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

                this.csPendingToken = '';

                this.csApply(d.share);

                this.csLink = this.csLinkWithColor(
                    d.share_url
                );

                this.csNotice =
                    'Link generated and saved successfully.';

                await this.csRefreshNotifications(true);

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
            await this.csRun(async g => {

                const p = {
                    share_id: this.csActive.idx,
                    expected_updated_at: this.csActive.updated_at,
                    settings: { ...this.csSettings }
                };

                if (this.csExpiry !== 'keep') p.expiration_days = Number(this.csExpiry);

                const d = await this.csCall('updateCoachShareSettings', p);

                if (g !== this.csGeneration) return;
                if (!d.verified) throw Error('Update not confirmed');

                this.csApply(d.share);

                this.csLink = this.csLinkWithColor(
                    this.csLink
                );

                this.csNotice = 'Settings saved';

                await this.csRefreshNotifications(true);

            });

        },

        async csRevoke() {

            if (!confirm('Revoke this link?')) return;

            await this.csRun(async g => {

                const d = await this.csCall(
                    'revokeCoachShare',
                    {
                        share_id: this.csActive.idx
                    }
                );

                if (g !== this.csGeneration) return;

                if (!d.verified || !d.share.revoked) {

                    throw Error(
                        'Revocation not confirmed'
                    );

                }

                this.csLink = '';
                this.csPendingToken = '';

                this.csApply(null);

                this.csNotice = 'Link revoked';

                await this.csRefreshNotifications(true);

            });

        },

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

        async csLoadInsights(g) {

            const d = await this.csCall('getCoachShareInsights');
            if (g === this.csGeneration) this.csMetrics = d;

        },

        async csSelectTab(tab, offset = 0) {

            this.csTab = tab;

            await this.csRun(async g => {

                if (tab === 'metrics') return this.csLoadInsights(g);

                const d = await this.csCall(
                    tab === 'visits' ? 'getCoachShareVisits' : 'getCoachShareComments',
                    { offset, limit: 20 }
                );

                if (g !== this.csGeneration) return;

                if (tab === 'visits') {
                    this.csVisits = d.items;
                    this.csVisitTotal = d.total;
                    this.csVisitOffset = offset;
                } else {
                    this.csComments = d.items;
                    this.csCommentTotal = d.total;
                    this.csCommentOffset = offset;
                }

            });

        },

        async csModerate(c, status) {

            if (
                status === 'deleted' &&
                !confirm('Delete this comment?')
            ) return;

            await this.csRun(async g => {

                const d = await this.csCall(
                    'moderateCoachComment',
                    {
                        comment_id: c.idx,
                        status: status,
                        expected_updated_at: c.updated_at
                    }
                );

                if (g !== this.csGeneration) return;

                if (!d.verified) {
                    throw Error('Moderation not confirmed');
                }

                const page = await this.csCall(
                    'getCoachShareComments',
                    {
                        offset: this.csCommentOffset,
                        limit: 20
                    }
                );

                if (g !== this.csGeneration) return;

                this.csComments = page.items;
                this.csCommentTotal = page.total;
                this.csNotice = 'Comment updated';

                await this.csRefreshNotifications(true);

            });

        },
        // =============================================
        // ADMINISTRATIVE COMMENT READ STATE
        // =============================================

        async csSetCommentRead(comment, read) {

            await this.csRun(async generation => {

                const data = await this.csCall(
                    'setCoachCommentRead',
                    {
                        comment_id: comment.idx,
                        admin_read: read
                    }
                );

                if (
                    generation !== this.csGeneration
                ) return;

                if (!data.verified) {

                    throw Error(
                        'Read state not confirmed'
                    );

                }

                const index = this.csComments.findIndex(
                    item => item.idx === comment.idx
                );

                if (index !== -1) {

                    this.$set(
                        this.csComments,
                        index,
                        {
                            ...this.csComments[index],
                            admin_read: data.admin_read,
                            admin_read_at: data.admin_read_at
                        }
                    );

                }

                this.csNotice = read
                    ? 'Comment marked as read'
                    : 'Comment marked as unread';

                await this.csRefreshNotifications(true);

            });

        },

        async csMarkVisibleCommentsRead() {

            const ids = this.csComments

                .filter(comment =>
                    comment.admin_read === false &&
                    comment.status !== 'deleted'
                )

                .map(comment => comment.idx);

            if (!ids.length) return;

            await this.csRun(async generation => {

                const data = await this.csCall(
                    'markCoachCommentsRead',
                    {
                        comment_ids: ids
                    }
                );

                if (
                    generation !== this.csGeneration
                ) return;

                if (!data.verified) {

                    throw Error(
                        'Read state not confirmed'
                    );

                }

                const page = await this.csCall(
                    'getCoachShareComments',
                    {
                        offset: this.csCommentOffset,
                        limit: 20
                    }
                );

                if (
                    generation !== this.csGeneration
                ) return;

                this.csComments = page.items;
                this.csCommentTotal = page.total;

                this.csNotice =
                    'Visible comments marked as read';

                await this.csRefreshNotifications(true);

            });

        },

        csDate(v) {

            return v ? new Date(v).toLocaleString('es-CO', {
                timeZone: 'America/Bogota'
            }) : '—';

        },

        csDuration(v) {

            v = Number(v) || 0;
            return Math.floor(v / 60) + 'm ' + v % 60 + 's';

        }
    }
};
