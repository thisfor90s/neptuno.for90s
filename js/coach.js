/* =====================================================
 * NEPTUNO FZ
 * COACH V1.0 - PERSONAL WRITING SPACE
 * ===================================================== */

// =====================================================
// 01. CONFIGURATION
// =====================================================

const COACH_FRONTEND_DEBUG = true;

const COACH_HTML_LIMIT = 46000;
const COACH_INTERACTIVE_WRITE_ENABLED = true;
const COACH_TITLE_LIMIT = 250;
const COACH_WORDS_PER_MINUTE = 200;

const COACH_TOPICS = [
    { id: 'self_improvement', label: 'Superación' },
    { id: 'education', label: 'Educación' },
    { id: 'ethics', label: 'Ética' },
    { id: 'work', label: 'Trabajo' },
    { id: 'development', label: 'Desarrollo' },
    { id: 'notes', label: 'Notas' },
    { id: 'reminders', label: 'Recordatorios' },
    { id: 'reflections', label: 'Reflexiones' },
    { id: 'stories', label: 'Historias' },
    { id: 'ideas', label: 'Ideas' },
    { id: 'other', label: 'Otros' }
];

const COACH_FONT_SIZES = [
    '10px', '12px', '14px', '16px',
    '18px', '20px', '22px', '24px',
    '28px', '32px', '36px', '40px', '48px'
];

const COACH_TOOLBAR = [
    [{ header: [1, 2, 3, false] }],
    [{ size: [false, ...COACH_FONT_SIZES] }],
    ['bold', 'italic', 'underline', 'strike'],
    [{ color: [] }, { background: [] }],
    [{ list: 'ordered' }, { list: 'bullet' }],
    [{ indent: '-1' }, { indent: '+1' }],
    [{ align: [] }],
    ['blockquote', 'link', 'image'],
    ['clean']
];

const COACH_FORMATS = [
    'header',
    'size',
    'bold',
    'italic',
    'underline',
    'strike',
    'color',
    'background',
    'list',
    'indent',
    'align',
    'blockquote',
    'link', 'image', 'width', 'alt'
];

// =====================================================
// 02. DEBUG
// =====================================================

function coachDebug(message) {

    if (COACH_FRONTEND_DEBUG) {
        console.log('[COACH] ' + message);
    }

}

// =====================================================
// 03. GENERAL HELPERS
// =====================================================

function coachNormalize(value) {

    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

}


function coachEmptyArticle() {

    return {
        title: '',
        topic: '',
        content_html: ''
    };

}


// =====================================================
// 04. HTML SANITIZATION
// =====================================================

function coachNormalizeTextSpaces(root) {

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

        // Normalize isolated non-breaking spaces.
        // Preserve consecutive spaces used for indentation.
        node.nodeValue = node.nodeValue.replace(
            /(?<!\u00A0)\u00A0(?!\u00A0)/g,
            ' '
        );

    }

}

function coachImageUrlValid(value) {
    return typeof value === 'string' && value.length <= 2048 &&
        /^https:\/\/thisfor90s\.github\.io\/cdn_images_for90s\/[^\s\\<>"'#?]+$/i.test(value) &&
        !/[\x00-\x20\x7f]/.test(value) &&
        !/%(?:2e|2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i.test(value) &&
        !/(?:^|\/)\.{1,2}(?:\/|$)/.test(value) &&
        value.slice(value.indexOf('/', 8)).startsWith('/cdn_images_for90s/');
}

function coachRegisterImageFormat() {
    const Image = Quill.import('formats/image');
    if (Image.coachSafeImage) return;
    class CoachImage extends Image {
        static create(value) {
            const node = document.createElement('img');
            node.setAttribute('referrerpolicy', 'no-referrer');
            node.setAttribute('loading', 'lazy');
            if (coachImageUrlValid(value)) node.setAttribute('src', value);
            return node;
        }
        static sanitize(value) {
            return coachImageUrlValid(value) ? value : '';
        }
        static formats(node) {
            const formats = super.formats(node);
            delete formats.height;
            if (!/^(?:[2-9][0-9]|100)%$/.test(formats.width || '')) delete formats.width;
            return formats;
        }
    }
    CoachImage.coachSafeImage = true;
    Quill.register(CoachImage, true);
}

function coachSanitizeHtml(html) {

    if (!window.DOMPurify) {
        throw Error('HTML sanitizer unavailable');
    }

    const fragment = DOMPurify.sanitize(
        String(html || ''),
        {
            ALLOWED_TAGS: [
                'p', 'div', 'span', 'br', 'hr',
                'strong', 'b', 'em', 'i',
                'u', 's', 'strike',
                'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
                'ul', 'ol', 'li',
                'blockquote', 'pre', 'code', 'a', 'img'
            ],

            ALLOWED_ATTR: [
                'class',
                'style',
                'href',
                'target',
                'rel',
                'data-list', 'src', 'alt', 'width', 'loading', 'referrerpolicy'
            ],

            ALLOW_DATA_ATTR: false,
            ALLOW_ARIA_ATTR: false,
            RETURN_DOM_FRAGMENT: true
        }
    );

    const allowedClass =
        /^ql-(align-(center|right|justify)|indent-[1-8]|size-(small|large|huge)|font-(serif|monospace)|direction-rtl)$/;

    const allowedStyles = [
        'color',
        'background-color',
        'font-size',
        'text-align',
        'font-weight',
        'font-style',
        'text-decoration',
        'direction'
    ];

    fragment.querySelectorAll('*').forEach(el => {

        // Remove Quill internal UI elements.

        if (el.classList.contains('ql-ui')) {
            el.remove();
            return;
        }

        if (el.tagName === 'IMG') {
            const src = el.getAttribute('src') || '';
            if (!coachImageUrlValid(src)) { el.remove(); return; }
            const width = el.getAttribute('width') || '100%';
            const alt = (el.getAttribute('alt') || '').slice(0, 500);
            Array.from(el.attributes).forEach(attr => el.removeAttribute(attr.name));
            el.setAttribute('referrerpolicy', 'no-referrer');
            el.setAttribute('loading', 'lazy');
            el.setAttribute('src', src);
            el.setAttribute('alt', alt);
            el.setAttribute('width', /^(?:[2-9][0-9]|100)%$/.test(width) ? width : '100%');
            return;
        }
        ['src', 'alt', 'width', 'loading', 'referrerpolicy'].forEach(name => el.removeAttribute(name));

        // Restrict CSS classes.

        if (el.hasAttribute('class')) {

            const classes = Array.from(el.classList)
                .filter(name => allowedClass.test(name));

            if (classes.length) {
                el.className = classes.join(' ');
            } else {
                el.removeAttribute('class');
            }

        }

        // Restrict inline styles.

        if (el.hasAttribute('style')) {

            const safeStyles = [];

            allowedStyles.forEach(property => {

                const value = el.style
                    .getPropertyValue(property)
                    .trim()
                    .toLowerCase();

                if (!value) return;

                let valid = false;

                switch (property) {

                    case 'color':
                    case 'background-color':

                        valid =
                            /^#[a-f0-9]{3}([a-f0-9]{3})?$/.test(value) ||
                            /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(value) ||
                            /^(black|white|red|blue|green|yellow|gray|grey|purple|orange|transparent)$/.test(value);

                        break;

                    case 'font-size':

                        valid = COACH_FONT_SIZES.includes(value);
                        break;

                    case 'text-align':

                        valid =
                            /^(left|center|right|justify)$/.test(value);

                        break;

                    case 'font-weight':

                        valid =
                            /^(normal|bold|[1-9]00)$/.test(value);

                        break;

                    case 'font-style':

                        valid =
                            /^(normal|italic)$/.test(value);

                        break;

                    case 'text-decoration':

                        valid =
                            /^(none|underline|line-through)$/.test(value);

                        break;

                    case 'direction':

                        valid = /^(ltr|rtl)$/.test(value);
                        break;

                }

                if (valid) {
                    safeStyles.push(property + ': ' + value);
                }

            });

            if (safeStyles.length) {

                el.setAttribute(
                    'style',
                    safeStyles.join('; ')
                );

            } else {

                el.removeAttribute('style');

            }

        }

        // Validate hyperlinks.

        if (el.tagName === 'A') {

            const href = el.getAttribute('href') || '';

            if (
                /^(https?:\/\/|mailto:)[^\s\\<>"']+$/i.test(href)
            ) {

                el.setAttribute('target', '_blank');

                el.setAttribute(
                    'rel',
                    'noopener noreferrer'
                );

            } else {

                el.removeAttribute('href');
                el.removeAttribute('target');
                el.removeAttribute('rel');

            }

        } else {

            el.removeAttribute('href');
            el.removeAttribute('target');
            el.removeAttribute('rel');

        }

        if (
            el.tagName !== 'LI' ||
            !['ordered', 'bullet'].includes(
                el.getAttribute('data-list')
            )
        ) {
            el.removeAttribute('data-list');
        }

    });

        // Normalize text after HTML sanitization.

    coachNormalizeTextSpaces(fragment);

    const container = document.createElement('div');

    container.appendChild(fragment);

    return container.innerHTML
        .replace(/<br\s*\/?>/gi, '<br/>')
        .replace(/<hr\s*\/?>/gi, '<hr/>')
        .replace(
            /<img\b[^>]*>/gi,
            tag => tag.replace(/\s*\/?>$/, '/>')
        )
        .replace(/&nbsp;/g, '&#160;');

}


// =====================================================
// 05. VUE MIXIN
// =====================================================

const CoachMixin = {

    data() {

        return {

            coachTopics: COACH_TOPICS,

            coachToken: '',
            coachSessionDeadline: 0,

            coachRows: [],

            coachBusy: false,
            coachLoading: false,

            coachError: '',
            coachNotice: '',

            coachView: 'active',
            coachTopicFilter: '',
            coachSearch: '',
            coachSort: 'updated',

            coachExpandedId: null,

            coachForm: null,
            coachFormId: '',
            coachExpected: '',

            // INTERACTIVE PUBLICATIONS

            coachContentType: 'rich_text',
            coachInteractiveSource: '',
            coachInteractivePreview: false,
            coachInteractiveError: '',
            coachInteractiveReadingError: '',

            coachDirty: false,
            coachWords: 0,
            coachImageCount: 0,
            coachImagePanel: false,
            coachImageSrc: '',
            coachImageAlt: '',
            coachImageWidth: 75,
            coachImageAlign: 'center',
            coachImageIndex: null,
            coachImageError: '', 
            coachFocusMode: false,
            coachReadingId: null,
            coachSpellLanguage: 'en-US',

            coachEpoch: 0,
            coachPending: null

        };

    },

    // ===================================================
    // 06. LIFECYCLE
    // ===================================================

    mounted() {

        window.addEventListener(
            'beforeunload',
            this.coachBeforeUnload
        );

    },

    beforeDestroy() {

        window.removeEventListener(
            'beforeunload',
            this.coachBeforeUnload
        );

        this.coachDestroyEditor();
        this.coachResetSession();

    },

    // ===================================================
    // 07. WATCHERS
    // ===================================================

    watch: {

        activeView(next, previous) {

            if (
                previous === 'coach' &&
                next !== 'coach'
            ) {

                this.coachDestroyInteractiveReading();

                this.coachStopInteractivePreview();

                this.coachReadingId = null;

                if (
                this.coachForm &&
                (this.coachDirty || this.coachBusy)
                ) {

                // Preserve the draft when changing modules.

                this.coachFocusMode = false;

                coachDebug('Draft preserved');

                } else {

                this.coachCloseForm();

                }

                this.coachExpandedId = null;

            }

            if (
                next === 'coach' &&
                this.isAuthenticated
            ) {

                this.$nextTick(() => {

                if (this.coachForm) {

                    this.coachMountEditor();

                }

                this.coachLoad();

                });

            }

            },

        isAuthenticated(value) {

            if (
                value &&
                this.activeView === 'coach'
            ) {

                this.$nextTick(() => this.coachLoad());

            }

        },

        coachSpellLanguage() {

            this.coachApplySpellcheck();

        },

        coachView() {

            this.coachExpandedId = null;

        },

        coachTopicFilter() {

            this.coachExpandedId = null;

        },

        coachSearch() {
            this.coachExpandedId = null;
        }

    },

    // ===================================================
    // 08. COMPUTED
    // ===================================================

    computed: {

        coachReadingArticle() {

            return this.coachRows.find(
                row => row.idx === this.coachReadingId
                    && row.status === 'h'
            ) || null;

        },

        coachImmersiveMode() {

            return this.activeView === 'coach' &&
                (
                    this.coachFocusMode ||
                    !!this.coachReadingArticle
                );

        },

        coachActiveCount() {

            return this.coachRows.filter(
                row => !row.archived
            ).length;

        },

        coachStarredCount() {

            return this.coachRows.filter(
                row => row.starred && !row.archived
            ).length;

        },

        coachArchivedCount() {

            return this.coachRows.filter(
                row => row.archived
            ).length;

        },

        coachFiltered() {

            const search = coachNormalize(
                this.coachSearch
            );

            let rows = this.coachRows.filter(row => {

                if (row.status !== 'h') return false;

                if (this.coachView === 'archived') {

                    if (!row.archived) return false;

                } else {

                    if (row.archived) return false;

                    if (
                        this.coachView === 'starred' &&
                        !row.starred
                    ) return false;

                }

                if (
                    this.coachTopicFilter &&
                    row.topic !== this.coachTopicFilter
                ) return false;

                if (!search) return true;

                return [
                    row.title,
                    row.content_text,
                    this.coachTopicLabel(row.topic)
                ].some(value =>
                    coachNormalize(value).includes(search)
                );

            });

            return rows.sort((a, b) => {

                switch (this.coachSort) {

                    case 'newest':

                        return b.created_at.localeCompare(
                            a.created_at
                        );

                    case 'oldest':

                        return a.created_at.localeCompare(
                            b.created_at
                        );

                    case 'alphabetical':

                        return a.title.localeCompare(
                            b.title,
                            'es'
                        );

                    default:

                        return b.updated_at.localeCompare(
                            a.updated_at
                        );

                }

            });

        },

        coachIsInteractive() {

            return this.coachContentType ===
                'interactive_html';

        },

        coachInteractiveLength() {

            return this.coachInteractiveSource.length;

        },

        coachInteractiveCanPreview() {

            return (
                this.coachIsInteractive &&
                !!this.coachInteractiveSource.trim() &&
                this.coachInteractiveLength <= COACH_HTML_LIMIT &&
                !this.coachBusy &&
                !this.coachLoading
            );

        },

        coachCanSave() {

            if (
                !this.coachForm ||
                !this.coachForm.title.trim() ||
                !this.coachForm.topic ||
                this.coachBusy ||
                this.coachLoading ||
                this.coachPending
            ) return false;

            if (this.coachIsInteractive) {

                return (
                    COACH_INTERACTIVE_WRITE_ENABLED &&
                    !!this.coachInteractiveSource.trim() &&
                    this.coachInteractiveLength <= COACH_HTML_LIMIT &&
                    !this.coachInteractiveSource.includes('\u0000')
                );

            }

            return (
                (this.coachWords > 0 || this.coachImageCount > 0) &&
                this.coachImageCount <= 20 &&
                !this.coachImagePanel
            );

        }

    },

    // ===================================================
    // 09. METHODS
    // ===================================================

    methods: {

        // SESSION MANAGEMENT

        coachSetSession(session) {

            this.coachResetSession();

            if (
                !session ||
                !/^[a-f0-9]{64}$/.test(session.token || '') ||
                !Number.isFinite(session.expires_in) ||
                session.expires_in <= 0
            ) {

                coachDebug('Coach session unavailable');

                return;

            }

            this.coachToken = session.token;

            this.coachSessionDeadline =
                Date.now() + session.expires_in * 1000;

            coachDebug('Session initialized');

        },

        coachResetSession() {

            const token = this.coachToken;

            this.coachDestroyInteractiveReading();

            this.coachEpoch++;

            this.coachToken = '';
            this.coachSessionDeadline = 0;

            this.coachRows = [];

            this.coachBusy = false;
            this.coachLoading = false;

            this.coachExpandedId = null;
            this.coachReadingId = null;
            this.coachPending = null;

            this.coachError = '';
            this.coachNotice = '';

            this.coachView = 'active';
            this.coachTopicFilter = '';
            this.coachSearch = '';
            this.coachSort = 'updated';

            this.coachCloseForm();

            if (token) {

                apiPost(
                    'coachLogout',
                    { token }
                ).catch(() => {

                    coachDebug('Session revocation unconfirmed');

                });

            }

            coachDebug('Session cleared');

        },

        coachSessionAlive() {

            return (
                this.isAuthenticated &&
                !!this.coachToken &&
                Date.now() < this.coachSessionDeadline
            );

        },

        // API CONNECTION

        async coachCall(action, payload = {}) {

            if (!this.coachSessionAlive()) {

                throw Error(
                    'Coach session unavailable. Sign in again.'
                );

            }

            const start = performance.now();

            coachDebug('START ' + action);

            try {

                const response = await apiPost(
                    action,
                    {
                        ...payload,
                        token: this.coachToken
                    }
                );

                if (
                    !response ||
                    response.success !== true
                ) {

                    throw Error(
                        response?.message ||
                        'Coach request rejected'
                    );

                }

                coachDebug('SUCCESS ' + action);

                return response.data;

            } catch (error) {

                coachDebug('FAIL ' + action);

                throw error;

            } finally {

                coachDebug(
                    'END ' + action + ' | ' +
                    Math.round(performance.now() - start) +
                    ' ms'
                );

            }

        },

        // LOAD ARTICLES

        async coachLoad() {

            if (
                this.coachLoading ||
                this.coachBusy
            ) return;

            if (!this.coachSessionAlive()) {

                this.coachRows = [];

                this.coachError =
                    'Coach session unavailable. Sign in again.';

                return;

            }

            const epoch = this.coachEpoch;

            this.coachLoading = true;
            this.coachError = '';

            try {

                const data = await this.coachCall(
                    'getCoachData'
                );

                if (epoch !== this.coachEpoch) return;

                if (!Array.isArray(data.items)) {
                    throw Error('Invalid article list');
                }

                this.coachRows = data.items
                    .filter(row => row.status === 'h');

                coachDebug(
                    'Articles loaded: ' +
                    this.coachRows.length
                );

            } catch (error) {

                if (epoch === this.coachEpoch) {

                    this.coachError =
                        'Could not load articles. ' +
                        'Check session or backend logs.';

                }

            } finally {

                if (epoch === this.coachEpoch) {
                    this.coachLoading = false;
                }

            }

        },

        // DISPLAY HELPERS

        coachTopicLabel(id) {

            const topic = COACH_TOPICS.find(
                item => item.id === id
            );

            return topic ? topic.label : id;

        },

        coachFormatDate(value) {

            const date = new Date(value);

            if (!Number.isFinite(date.getTime())) {
                return '—';
            }

            return date.toLocaleDateString(
                'es-CO',
                {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'America/Bogota'
                }
            );

        },

        coachReadingTime(words) {

            return Math.max(
                1,
                Math.ceil(
                    (Number(words) || 0) /
                    COACH_WORDS_PER_MINUTE
                )
            );

        },

        coachRenderHtml(html) {

            try {

                return coachSanitizeHtml(html);

            } catch (error) {

                return '';

            }

        },

        // ACCORDION

        coachToggleArticle(row) {

            this.coachExpandedId =
                this.coachExpandedId === row.idx
                    ? null
                    : row.idx;

        },

        // =============================================
        // INTERACTIVE PUBLICATION MANAGEMENT
        // =============================================

        coachSetContentType(type) {

            if (
                !this.coachForm ||
                this.coachExpected ||
                this.coachBusy ||
                this.coachPending ||
                type === this.coachContentType ||
                !['rich_text', 'interactive_html'].includes(type)
            ) return;

            // Preserve the current Rich Text draft.

            if (
                !this.coachIsInteractive &&
                this._coachEditor
            ) {

                this.coachForm.content_html =
                    coachSanitizeHtml(
                        this._coachEditor.getSemanticHTML()
                    );

            }

            this.coachStopInteractivePreview();

            this.coachDestroyEditor();

            this.coachContentType = type;

            this.coachInteractiveError = '';

            this.coachMarkDirty();

            this.$nextTick(() => {

                if (!this.coachIsInteractive) {

                    this.coachMountEditor();

                }

            });

        },

        coachInteractiveChanged() {

            this.coachStopInteractivePreview();

            this.coachInteractiveError = '';

            this.coachMarkDirty();

        },

        coachRunInteractivePreview() {

            if (!this.coachInteractiveCanPreview) return;

            this.coachInteractiveError = '';

            const source = this.coachInteractiveSource;

            try {

                CoachInteractive.validate(source);

                this.coachInteractivePreview = true;

                this.$nextTick(() => {

                    if (
                        !this.coachForm ||
                        !this.coachIsInteractive ||
                        !this.coachInteractivePreview ||
                        this.activeView !== 'coach'
                    ) return;

                    try {

                        const host =
                            this.$refs.coachInteractiveHost;

                        if (!host) {

                            throw new Error(
                                'Preview container unavailable.'
                            );

                        }

                        CoachInteractive.mount(
                            host,
                            source,
                            {
                                title: 'Interactive publication preview',
                                height: 500,
                                storageMode: 'memory'
                            }
                        );

                    } catch (error) {

                        this.coachStopInteractivePreview();

                        this.coachInteractiveError =
                            error.message;

                    }

                });

            } catch (error) {

                this.coachInteractiveError =
                    error.message;

            }

        },

        coachStopInteractivePreview() {

            const host =
                this.$refs.coachInteractiveHost;

            if (
                host &&
                typeof CoachInteractive !== 'undefined'
            ) {

                CoachInteractive.destroy(host);

            }

            this.coachInteractivePreview = false;

        },

        coachResetInteractiveEditor() {

            this.coachStopInteractivePreview();

            this.coachContentType = 'rich_text';

            this.coachInteractiveSource = '';

            this.coachInteractiveError = '';

        },

        // EDITOR MANAGEMENT

        coachMountEditor() {

            if (
                !this.coachForm ||
                this.coachIsInteractive ||
                !this.$refs.coachEditorHost ||
                this.activeView !== 'coach'
            ) return;

            const host = this.$refs.coachEditorHost;

            if (
                this._coachEditor &&
                host.contains(this._coachEditor.container)
            ) return;

            this.coachDestroyEditor();

            if (
                !window.Quill ||
                !window.DOMPurify
            ) {

                this.coachError =
                    'Rich text editor unavailable.';

                return;

            }

            try {

                const Size = Quill.import(
                    'attributors/style/size'
                );

                Size.whitelist = COACH_FONT_SIZES;

                Quill.register(Size, true);
                coachRegisterImageFormat();

                const editorNode =
                    document.createElement('div');

                host.appendChild(editorNode);

                const editor = new Quill(
                    editorNode,
                    {
                        theme: 'snow',

                        placeholder:
                            'Write your thoughts here...',

                        formats: COACH_FORMATS,

                        modules: {
                            toolbar: { container: COACH_TOOLBAR, handlers: {
                                image: () => this.coachOpenImage()
                            } },
                            clipboard: { matchers: [['IMG', (node, delta) => {
                                return coachImageUrlValid(node.getAttribute('src')) ? delta : new (Quill.import('delta'))();
                            }]] },
                            history: {
                                delay: 1000,
                                maxStack: 100,
                                userOnly: true
                            }
                        }
                    }
                );

                this._coachEditor = editor;
                this._coachImageClick = event => {
                    if (event.target.tagName !== 'IMG' || !editor.isEnabled()) return;
                    const blot = Quill.find(event.target);
                    if (blot) this.coachOpenImage(editor.getIndex(blot));
                };
                editor.root.addEventListener('click', this._coachImageClick);
                this.coachApplySpellcheck();

                if (this.coachForm.content_html) {

                    editor.clipboard.dangerouslyPasteHTML(
                        coachSanitizeHtml(
                            this.coachForm.content_html
                        ),
                        'silent'
                    );

                }

                this.coachUpdateWordCount();

                this._coachEditorHandler = () => {

                    if (!this.coachForm) return;

                    this.coachCloseImage();
                    this.coachDirty = true;

                    this.coachForm.content_html =
                        editor.getSemanticHTML();

                    this.coachUpdateWordCount();

                };

                editor.on(
                    'text-change',
                    this._coachEditorHandler
                );

                coachDebug('Editor initialized');

            } catch (error) {

                this.coachDestroyEditor();

                this.coachError =
                    'Could not initialize editor.';

            }

        },

        coachApplySpellcheck() {

            const editor = this._coachEditor;

            if (!editor) return;

            const language = this.coachSpellLanguage;

            const enabled = language !== 'off';

            editor.root.setAttribute(
                'lang',
                enabled ? language : 'en'
            );

            editor.root.setAttribute(
                'spellcheck',
                enabled ? 'true' : 'false'
            );

        },

        coachDestroyEditor() {

            this.coachStopInteractivePreview();

            if (this._coachEditor) {

                if (this._coachEditorHandler) {

                    this._coachEditor.off(
                        'text-change',
                        this._coachEditorHandler
                    );

                }

                this._coachEditor.root.removeEventListener('click', this._coachImageClick);
                this._coachEditor.disable();

            }

            this.coachCloseImage();
            this._coachEditor = null;
            this._coachEditorHandler = null;

            if (this.$refs.coachEditorHost) {

                this.$refs.coachEditorHost.innerHTML = '';

            }

        },

        coachOpenImage(index = null) {
            const editor = this._coachEditor;
            if (!editor || !editor.isEnabled() || this.coachBusy || this.coachPending) return;
            const range = editor.getSelection(true);
            this.coachImageIndex = Number.isInteger(index) ? index : null;
            this._coachImageInsertIndex = range ? range.index : editor.getLength() - 1;
            const op = this.coachImageIndex === null ? null : editor.getContents(index, 1).ops[0];
            this.coachImageSrc = op?.insert?.image || '';
            this.coachImageAlt = op?.attributes?.alt || '';
            this.coachImageWidth = parseInt(op?.attributes?.width || '75', 10);
            this.coachImageAlign = index === null ? 'center' : (editor.getFormat(index, 1).align || 'left');
            this.coachImageError = '';
            this.coachImagePanel = true;
        },

        coachCloseImage() {
            this.coachImagePanel = false;
            this.coachImageIndex = null;
            this.coachImageError = '';
        },

        coachApplyImage() {
            const editor = this._coachEditor;
            if (!editor || !editor.isEnabled() || this.coachBusy || this.coachPending) return;
            const src = this.coachImageSrc.trim();
            const width = Number(this.coachImageWidth);
            if (!coachImageUrlValid(src) || !Number.isInteger(width) || width < 20 || width > 100 || this.coachImageAlt.length > 500) {
                this.coachImageError = 'Use an authorized HTTPS image URL and a width of 20–100%.';
                return;
            }
            const existing = this.coachImageIndex !== null;
            if (!existing && this.coachImageCount >= 20) { this.coachImageError = 'Maximum 20 images.'; return; }
            const index = existing ? this.coachImageIndex : Math.min(this._coachImageInsertIndex, editor.getLength() - 1);
            if (existing && !editor.getContents(index, 1).ops[0]?.insert?.image) { this.coachCloseImage(); return; }
            const Delta = Quill.import('delta');
            let change = new Delta().retain(index);
            if (existing) change = change.delete(1);
            else if (index > 0 && editor.getText(index - 1, 1) !== '\n') change = change.insert('\n');
            change = change.insert({ image: src }, { width: width + '%', alt: this.coachImageAlt });
            if (!existing) change = change.insert('\n', { align: this.coachImageAlign === 'left' ? undefined : this.coachImageAlign });
            editor.updateContents(change, 'user');
            if (existing) editor.formatLine(index, 1, 'align', this.coachImageAlign === 'left' ? false : this.coachImageAlign, 'user');
            this.coachCloseImage();
        },

        coachRemoveImage() {
            const editor = this._coachEditor;
            const index = this.coachImageIndex;
            if (editor && editor.isEnabled() && !this.coachBusy && !this.coachPending && index !== null && editor.getContents(index, 1).ops[0]?.insert?.image) editor.deleteText(index, 1, 'user');
            this.coachCloseImage();
        },

        coachUpdateWordCount() {

            const editor = this._coachEditor;

            if (!editor) return;

            this.coachImageCount = editor.getContents().ops.filter(op => op.insert && typeof op.insert === "object" && op.insert.image).length;
            const text = editor.getText().trim();

            this.coachWords = text
                ? text.split(/\s+/).length
                : 0;

        },

        coachMarkDirty() {

            this.coachDirty = true;

        },

        coachBeforeUnload(event) {

            if (
                this.coachDirty ||
                this.coachBusy ||
                this.coachPending
            ) {

                event.preventDefault();
                event.returnValue = '';

            }

        },

        // NEW ARTICLE

        coachNew() {

            if (
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachLoading ||
                this.coachForm ||
                this.coachPending
            ) return;

            this.coachError = '';
            this.coachNotice = '';

            this.coachExpandedId = null;

            this.coachFormId = crypto.randomUUID();
            this.coachExpected = '';

            this.coachForm = coachEmptyArticle();

            this.coachDirty = false;
            this.coachWords = 0;
            this.coachImageCount = 0;

            this.$nextTick(() => {

                this.coachMountEditor();

                if (this.$refs.coachTitle) {
                    this.$refs.coachTitle.focus();
                }

            });

        },

        // EDIT ARTICLE

        // EDIT ARTICLE

        coachEdit(row) {

            if (
                !row ||
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachLoading ||
                this.coachForm ||
                this.coachPending
            ) return;

            const contentType =
                row.content_type || 'rich_text';

            if (
                !['rich_text', 'interactive_html']
                    .includes(contentType)
            ) {

                this.coachError =
                    'Unsupported article content type.';

                return;

            }

            if (
                contentType === 'interactive_html' &&
                !COACH_INTERACTIVE_WRITE_ENABLED
            ) {

                this.coachError =
                    'Interactive editing is currently disabled.';

                return;

            }

            this.coachResetInteractiveEditor();

            this.coachError = '';
            this.coachNotice = '';

            this.coachContentType = contentType;

            this.coachFormId = row.idx;
            this.coachExpected = row.updated_at;

            this.coachForm = {

                title: row.title,

                topic: row.topic,

                content_html:
                    contentType === 'rich_text'

                        ? coachSanitizeHtml(
                            row.content_html
                        )

                        : ''

            };

            if (this.coachIsInteractive) {

                this.coachInteractiveSource =
                    row.content_html;

                this.coachWords = 0;
                this.coachImageCount = 0;

            }

            this.coachDirty = false;

            this.$nextTick(() => {

                if (!this.coachIsInteractive) {

                    this.coachMountEditor();

                }

                if (this.$refs.coachFormPanel) {

                    this.$refs.coachFormPanel.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                    });

                }

            });

        },

        // CANCEL / CLOSE

        coachCancel() {

            if (
                this.coachBusy ||
                this.coachPending
            ) return;

            if (
                this.coachDirty &&
                !window.confirm(
                    'Discard unsaved changes?'
                )
            ) return;

            this.coachCloseForm();

        },

        coachCloseForm() {

            this.coachDestroyEditor();

            this.coachResetInteractiveEditor();

            this.coachForm = null;
            this.coachFormId = '';
            this.coachExpected = '';

            this.coachDirty = false;
            this.coachWords = 0;
            this.coachImageCount = 0;
            this.coachFocusMode = false;

        },

        // SAVE ARTICLE

        async coachSave() {

            if (this.coachPending) {

                await this.coachRetryPending();

                return;

            }

            if (
                !this.coachCanSave ||
                !this.coachSessionAlive()
            ) return;

            try {

                let html;

                if (this.coachIsInteractive) {

                    html = CoachInteractive.validate(
                        this.coachInteractiveSource
                    );

                } else {

                    if (!this._coachEditor) return;

                    html = coachSanitizeHtml(
                        this._coachEditor.getSemanticHTML()
                    );

                    const parsed =
                        document.createElement('template');

                    parsed.innerHTML = html;

                    if (
                        parsed.content
                            .querySelectorAll('img')
                            .length !== this.coachImageCount
                    ) {

                        this.coachError =
                            'Remove unsupported images before saving.';

                        return;

                    }

                }

                if (html.length > COACH_HTML_LIMIT) {

                    this.coachError =
                        `Article exceeds the ${COACH_HTML_LIMIT.toLocaleString('en-US')} character HTML limit.`;

                    return;

                }

                const record = {

                    title: this.coachForm.title.trim(),

                    topic: this.coachForm.topic,

                    content_html: html,

                    content_type: this.coachContentType

                };

                const action = this.coachExpected

                    ? 'updateCoachArticle'

                    : 'saveCoachArticle';

                this.coachStopInteractivePreview();

                this.coachPending = {

                    action,

                    payload: {

                        id: this.coachFormId,

                        expected_updated_at:
                            this.coachExpected,

                        record

                    }

                };

                await this.coachCommit();

            } catch (error) {

                this.coachError =
                    'Could not prepare article for saving.';

            }

        },

        // STAR ARTICLE

        async coachToggleStar(row) {

            await this.coachMutation(
                'setCoachStarred',
                row,
                {
                    starred: !row.starred
                }
            );

        },

        // ARCHIVE / RESTORE

        async coachToggleArchive(row) {

            await this.coachMutation(
                'setCoachArchived',
                row,
                {
                    archived: !row.archived
                }
            );

        },

        // SOFT DELETE

        async coachDelete(row) {

            if (
                this.coachBusy ||
                this.coachForm ||
                this.coachPending
            ) return;

            if (
                !window.confirm(
                    'Delete this article?'
                )
            ) return;

            await this.coachMutation(
                'softDeleteCoachArticle',
                row
            );

        },

        // MUTATION ENGINE

        async coachMutation(
            action,
            row,
            extra = {}
        ) {

            if (
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachLoading ||
                this.coachForm ||
                this.coachPending
            ) return;

            this.coachPending = {

                action,

                payload: {

                    id: row.idx,

                    expected_updated_at:
                        row.updated_at,

                    ...extra

                }

            };

            await this.coachCommit();

        },

        // VERIFIED WRITE

        async coachCommit() {

            if (
                !this.coachPending ||
                this.coachBusy
            ) return;

            const epoch = this.coachEpoch;

            const pending = this.coachPending;

            this.coachBusy = true;

            this.coachError = '';
            this.coachNotice = '';

            if (this._coachEditor) {
                this._coachEditor.disable();
            }

            try {

                const data = await this.coachCall(
                    pending.action,
                    pending.payload
                );

                if (epoch !== this.coachEpoch) return;

                if (
                    !data ||
                    data.verified !== true ||
                    !data.item ||
                    data.item.idx !== pending.payload.id
                ) {

                    throw Error('Unverified write');

                }

                const item = data.item;

                if (pending.payload.record) {

                    const record = pending.payload.record;

                    const savedType =
                        item.content_type || 'rich_text';

                    const expectedType =
                        record.content_type || 'rich_text';

                    if (
                        savedType !== expectedType ||
                        item.title !== record.title ||
                        item.topic !== record.topic
                    ) {

                        throw Error('Unverified article content');

                    }

                    if (
                        expectedType === 'interactive_html' &&
                        item.content_html !== record.content_html
                    ) {

                        throw Error(
                            'Unverified interactive HTML source'
                        );

                    }

                }

                const deleted =
                    pending.action === 'softDeleteCoachArticle';

                if (
                    item.status !== (deleted ? 'n' : 'h')
                ) {

                    throw Error('Invalid article status');

                }

                if (
                    pending.action === 'setCoachStarred' &&
                    item.starred !== pending.payload.starred
                ) {

                    throw Error('Unverified starred state');

                }

                if (
                    pending.action === 'setCoachArchived' &&
                    item.archived !== pending.payload.archived
                ) {

                    throw Error('Unverified archived state');

                }

                this.coachRows = this.coachRows.filter(
                    row => row.idx !== item.idx
                );

                if (!deleted) {

                    this.coachRows.push(item);

                }

                this.coachPending = null;

                switch (pending.action) {

                    case 'saveCoachArticle':

                        this.coachCloseForm();
                        this.coachView = 'active';
                        this.coachExpandedId = item.idx;
                        this.coachNotice = 'Article saved';

                        break;

                    case 'updateCoachArticle':

                        this.coachCloseForm();
                        this.coachExpandedId = item.idx;
                        this.coachNotice = 'Article updated';

                        break;

                    case 'setCoachStarred':

                        this.coachNotice = item.starred

                            ? 'Article starred'

                            : 'Article unstarred';

                        break;

                    case 'setCoachArchived':

                        this.coachExpandedId = null;

                        this.coachNotice = item.archived

                            ? 'Article archived'

                            : 'Article restored';

                        break;

                    case 'softDeleteCoachArticle':

                        this.coachExpandedId = null;
                        this.coachNotice = 'Article deleted';

                        break;

                }

                coachDebug('Article write verified');

            } catch (error) {

                if (epoch === this.coachEpoch) {

                    this.coachError =
                        'Operation not confirmed. ' +
                        'Check the stored result before retrying.';

                    coachDebug('Article write unconfirmed');

                }

            } finally {

                if (epoch === this.coachEpoch) {

                    this.coachBusy = false;

                    if (
                        this._coachEditor &&
                        !this.coachPending
                    ) {

                        this._coachEditor.enable();

                    }

                }

            }

        },

        // RECOVER PENDING OPERATION

        async coachRetryPending() {

            if (
                !this.coachPending ||
                this.coachBusy ||
                this.coachLoading
            ) return;

            const epoch = this.coachEpoch;
            const pending = this.coachPending;

            this.coachBusy = true;

            let retry = false;

            try {

                const data = await this.coachCall(
                    'getCoachData'
                );

                if (epoch !== this.coachEpoch) return;

                if (!Array.isArray(data.items)) {
                    throw Error('Invalid recovery list');
                }

                this.coachRows = data.items;

                const item = data.items.find(
                    row => row.idx === pending.payload.id
                );

                let confirmed = false;

                switch (pending.action) {

                    case 'saveCoachArticle':

                    case 'updateCoachArticle': {

                        const record =
                            pending.payload.record;

                        const expectedType =
                            record.content_type || 'rich_text';

                        const storedType = item

                            ? item.content_type || 'rich_text'

                            : '';

                        confirmed =
                            !!item &&
                            storedType === expectedType &&
                            item.title === record.title &&
                            item.topic === record.topic;

                        if (confirmed) {

                            confirmed =
                                expectedType === 'interactive_html'

                                    ? item.content_html ===
                                        record.content_html

                                    : coachSanitizeHtml(
                                        item.content_html
                                    ) === record.content_html;

                        }

                        break;

                    }

                    case 'setCoachStarred':

                        confirmed = !!item &&
                            item.starred === pending.payload.starred;

                        break;

                    case 'setCoachArchived':

                        confirmed = !!item &&
                            item.archived === pending.payload.archived;

                        break;

                    case 'softDeleteCoachArticle':

                        confirmed = !item;

                        break;

                }

                if (confirmed) {

                    this.coachPending = null;

                    this.coachCloseForm();

                    this.coachError = '';

                    this.coachNotice =
                        'Stored result recovered successfully';

                    return;

                }

                if (
                    pending.action === 'saveCoachArticle' &&
                    !item
                ) {

                    // Retry using the original UUID and payload.

                    retry = true;

                } else if (
                    item &&
                    item.updated_at ===
                    pending.payload.expected_updated_at
                ) {

                    retry = true;

                } else {

                    this.coachError =
                        'Article version changed. ' +
                        'Review the stored article before continuing.';

                }

            } catch (error) {

                if (epoch === this.coachEpoch) {

                    this.coachError =
                        'Could not recover the pending operation.';

                }

            } finally {

                if (epoch === this.coachEpoch) {

                    this.coachBusy = false;

                }

            }

            if (
                retry &&
                epoch === this.coachEpoch
            ) {

                await this.coachCommit();

            }

        },

        // =============================================
        // INTERACTIVE READING MANAGEMENT
        // =============================================

        coachMountInteractiveReading() {

            const article = this.coachReadingArticle;

            const host =
                this.$refs.coachInteractiveReadingHost;

            if (
                !article ||
                article.content_type !== 'interactive_html' ||
                !host ||
                this.activeView !== 'coach' ||
                !this.coachSessionAlive()
            ) return;

            this.coachInteractiveReadingError = '';

            try {

                const height = Math.max(
                    360,
                    window.innerHeight - 180
                );

                CoachInteractive.mount(
                    host,
                    article.content_html,
                    {
                        title: article.title,
                        height,
                        storageMode: 'memory'
                    }
                );

            } catch (error) {

                this.coachInteractiveReadingError =
                    error.message;

            }

        },

        coachDestroyInteractiveReading() {

            const host =
                this.$refs.coachInteractiveReadingHost;

            if (
                host &&
                typeof CoachInteractive !== 'undefined'
            ) {

                CoachInteractive.destroy(host);

            }

            this.coachInteractiveReadingError = '';

        },

        // ===================================================
        // READING & FOCUS MODE
        // ===================================================

        coachOpenReading(row) {

            if (
                !row ||
                !this.coachSessionAlive() ||
                this.coachBusy ||
                this.coachFocusMode
            ) return;

            this.coachDestroyInteractiveReading();

            this.coachReadingId = row.idx;

            if (row.content_type === 'interactive_html') {

                this.$nextTick(() => {

                    if (
                        this.coachReadingId !== row.idx
                    ) return;

                    this.coachMountInteractiveReading();

                });

            }

            coachDebug('Reading mode opened');

        },

        coachCloseReading() {

            this.coachDestroyInteractiveReading();

            this.coachReadingId = null;

            coachDebug('Reading mode closed');

        },

        coachToggleFocus() {

        if (!this.coachForm) return;

        this.coachReadingId = null;

        this.coachFocusMode =
            !this.coachFocusMode;

        coachDebug(
            'Focus mode: ' + this.coachFocusMode
        );

        }

    }

};