/* =====================================================
 * NEPTUNO FZ
 * COACH INTERACTIVE ENGINE V1.4
 * ===================================================== */

const CoachInteractive = (() => {

    'use strict';

    // =================================================
    // 01. CONFIGURATION
    // =================================================

    const HTML_LIMIT = 46000;

    const instances = new WeakMap();

    const resizeHandlers = new WeakMap();

    const AUTO_HEIGHT_MIN = 120;
    const AUTO_HEIGHT_MAX = 50000;

    const RESIZE_MESSAGE = 'coach:resize:v1';

    // LOCAL PERSISTENCE CONFIGURATION

    const STORAGE_READY = 'coach:storage:ready:v1';
    const STORAGE_CONNECT = 'coach:storage:connect:v1';

    const storageHandlers = new WeakMap();

    const STORAGE_PREFIX = 'neptuno:coach:storage:v1:';

    const STORAGE_MAX_KEY = 100;
    const STORAGE_MAX_VALUE = 4096;
    const STORAGE_MAX_BYTES = 32768;
    const STORAGE_MAX_KEYS = 100;

    const STORAGE_RATE = 20;
    const STORAGE_BURST = 120;

    const storageEncoder = new TextEncoder();

    // EXTERNAL LINKS CONFIGURATION

    const SANDBOX_DEFAULT = 'allow-scripts';

    const SANDBOX_EXTERNAL_LINKS =
        'allow-scripts allow-popups allow-popups-to-escape-sandbox';


    const CSP = [

        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "script-src-elem 'unsafe-inline'",
        "script-src-attr 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src data: blob:",
        "font-src data:",
        "media-src data: blob:",
        "connect-src 'none'",
        "object-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        "worker-src 'none'",
        "manifest-src 'none'",
        "form-action 'none'",
        "base-uri 'none'"

    ].join('; ');


    // =================================================
    // 02. VALIDATION
    // =================================================

    function validate(source) {

        if (typeof source !== 'string') {

            throw new Error(
                'Invalid interactive HTML source.'
            );

        }

        if (!source.trim()) {

            throw new Error(
                'Interactive HTML source is empty.'
            );

        }

        if (source.length > HTML_LIMIT) {

            throw new Error(
                'Interactive HTML exceeds the ' +
                HTML_LIMIT.toLocaleString('en-US') +
                ' character limit.'
            );

        }

        if (source.includes('\u0000')) {

            throw new Error(
                'Interactive HTML contains invalid characters.'
            );

        }

        return source;

    }


    function validateHost(host) {

        if (!(host instanceof HTMLElement)) {

            throw new Error(
                'Invalid interactive publication container.'
            );

        }

        return host;

    }

    // =================================================
    // EXTERNAL LINKS AUTHORIZATION
    // =================================================

    function externalLinksEnabled(source) {

        const html = validate(source);

        const template = document.createElement('template');

        template.innerHTML = html;

        const declarations = template.content.querySelectorAll(
            'meta[name="coach-external-links"]'
        );

        // Disabled by default.
        // Reject ambiguous or duplicated declarations.

        if (declarations.length !== 1) {

            return false;

        }

        return declarations[0]
            .getAttribute('content') === 'true';

    }

    // =================================================
    // LOCAL PERSISTENCE ENGINE
    // =================================================

    function localStorageEnabled(source) {

        const template = document.createElement('template');

        template.innerHTML = validate(source);

        const declarations = template.content.querySelectorAll(
            'meta[name="coach-local-storage"]'
        );

        return declarations.length === 1 &&
            declarations[0].getAttribute('content') === 'true';

    }

    function resolveStorageConfig(source, options) {

        if (!localStorageEnabled(source)) return null;

        if (options.storageMode === 'memory') {

            return { mode: 'memory' };

        }

        if (
            options.storageMode === 'persistent' &&
            typeof options.storageKey === 'string' &&
            /^[a-f0-9]{64}$/.test(options.storageKey)
        ) {

            return {

                mode: 'persistent',

                bucket:
                    STORAGE_PREFIX +
                    'public:' +
                    options.storageKey

            };

        }

        return null;

    }

    function validStorageKey(key) {

        return typeof key === 'string' &&
            key.length <= STORAGE_MAX_KEY &&
            /^[A-Za-z0-9_.-]+$/.test(key);

    }

    function validStorageValue(value) {

        return typeof value === 'string' &&
            storageEncoder.encode(value).length <= STORAGE_MAX_VALUE;

    }

    function serializeStorage(entries) {

        if (entries.size > STORAGE_MAX_KEYS) {

            throw Error('STORAGE_KEY_LIMIT');

        }

        const serialized = JSON.stringify(
            Array.from(entries.entries())
        );

        if (
            storageEncoder.encode(serialized).length >
            STORAGE_MAX_BYTES
        ) {

            throw Error('STORAGE_SIZE_LIMIT');

        }

        return serialized;

    }

    function createStorageAdapter(config) {

        let memory = new Map();

        function read() {

            if (config.mode === 'memory') {

                return new Map(memory);

            }

            const raw = window.localStorage.getItem(
                config.bucket
            );

            if (raw === null) return new Map();

            if (
                raw.length > STORAGE_MAX_BYTES ||
                storageEncoder.encode(raw).length >
                    STORAGE_MAX_BYTES
            ) {

                throw Error('STORAGE_INVALID_DATA');

            }

            const parsed = JSON.parse(raw);

            if (
                !Array.isArray(parsed) ||
                parsed.length > STORAGE_MAX_KEYS
            ) {

                throw Error('STORAGE_INVALID_DATA');

            }

            const entries = new Map();

            for (const entry of parsed) {

                if (
                    !Array.isArray(entry) ||
                    entry.length !== 2 ||
                    !validStorageKey(entry[0]) ||
                    !validStorageValue(entry[1]) ||
                    entries.has(entry[0])
                ) {

                    throw Error('STORAGE_INVALID_DATA');

                }

                entries.set(entry[0], entry[1]);

            }

            return entries;

        }

        function write(entries) {

            const serialized = serializeStorage(entries);

            if (config.mode === 'memory') {

                memory = new Map(entries);

            } else {

                window.localStorage.setItem(
                    config.bucket,
                    serialized
                );

            }

            return true;

        }

        function execute(operation, key, value) {

            if (operation === 'available') {

                try {

                    read();

                    return true;

                } catch (_) {

                    return false;

                }

            }

            if (operation === 'clear') {

                if (config.mode === 'memory') {

                    memory.clear();

                } else {

                    window.localStorage.removeItem(
                        config.bucket
                    );

                }

                return true;

            }

            if (
                !['get', 'set', 'remove'].includes(operation)
            ) {

                throw Error('STORAGE_INVALID_OPERATION');

            }

            if (!validStorageKey(key)) {

                throw Error('STORAGE_INVALID_KEY');

            }

            const entries = read();

            switch (operation) {

                case 'get':

                    return entries.has(key)
                        ? entries.get(key)
                        : null;

                case 'set':

                    if (!validStorageValue(value)) {

                        throw Error('STORAGE_INVALID_VALUE');

                    }

                    entries.set(key, value);

                    return write(entries);

                case 'remove':

                    entries.delete(key);

                    return write(entries);

            }

        }

        return { execute };

    }


    // =================================================
    // IFRAME STORAGE CLIENT
    // =================================================

    function storageClient(mode) {

        'use strict';

        let port = null;
        let sequence = 0;

        const pending = new Map();

        let resolveConnection;

        const connection = new Promise(resolve => {

            resolveConnection = resolve;

        });

        const connectionTimeout = setTimeout(() => {

            window.removeEventListener(
                'message',
                connect
            );

            resolveConnection(null);

        }, 3000);

        function connect(event) {

            if (
                event.source !== window.parent ||
                !event.data ||
                event.data.type !== 'coach:storage:connect:v1' ||
                event.ports.length !== 1 ||
                port
            ) return;

            port = event.ports[0];

            clearTimeout(connectionTimeout);

            window.removeEventListener(
                'message',
                connect
            );

            port.onmessage = event => {

                const response = event.data;

                if (!response) return;

                const request = pending.get(response.id);

                if (!request) return;

                pending.delete(response.id);

                clearTimeout(request.timeout);

                if (response.ok === true) {

                    request.resolve(response.value);

                } else {

                    request.reject(
                        Error(
                            response.error ||
                            'STORAGE_REQUEST_FAILED'
                        )
                    );

                }

            };

            resolveConnection(port);

        }

        async function request(operation, key, value) {

            const channel = await connection;

            if (!channel) {

                throw Error('STORAGE_UNAVAILABLE');

            }

            if (pending.size >= 120) {

                throw Error('STORAGE_PENDING_LIMIT');

            }

            return new Promise((resolve, reject) => {

                const id = ++sequence;

                const timeout = setTimeout(() => {

                    pending.delete(id);

                    reject(Error('STORAGE_TIMEOUT'));

                }, 3000);

                pending.set(id, {

                    resolve,

                    reject,

                    timeout

                });

                try {

                    channel.postMessage({

                        id,

                        operation,

                        key,

                        value

                    });

                } catch (error) {

                    clearTimeout(timeout);

                    pending.delete(id);

                    reject(error);

                }

            });

        }

        Object.defineProperty(window, 'CoachStorage', {

            configurable: false,

            writable: false,

            value: Object.freeze({

                mode,

                async isAvailable() {

                    try {

                        return await request('available');

                    } catch (_) {

                        return false;

                    }

                },

                getItem(key) {

                    return request('get', key);

                },

                setItem(key, value) {

                    return request('set', key, value);

                },

                removeItem(key) {

                    return request('remove', key);

                },

                clear() {

                    return request('clear');

                }

            })

        });

        window.addEventListener('message', connect);

        window.parent.postMessage({

            type: 'coach:storage:ready:v1'

        }, '*');

    }

    function buildStorageBridge(config) {

        return '<script>(' +
            storageClient.toString() +
            ')(' +
            JSON.stringify(config.mode) +
            ');</script>';

    }

    // =================================================
    // HOST STORAGE CHANNEL
    // =================================================

    function registerStorage(host, frame, config) {

        const adapter = createStorageAdapter(config);

        let port = null;
        let connected = false;

        let allowance = STORAGE_BURST;
        let lastRequest = performance.now();

        function isActive() {

            return instances.get(host) === frame &&
                frame.isConnected;

        }

        function consumeAllowance() {

            const now = performance.now();

            allowance = Math.min(

                STORAGE_BURST,

                allowance +
                    (now - lastRequest) *
                    STORAGE_RATE / 1000

            );

            lastRequest = now;

            if (allowance < 1) return false;

            allowance -= 1;

            return true;

        }

        function handshake(event) {

            if (
                connected ||
                !isActive() ||
                event.source !== frame.contentWindow ||
                event.origin !== 'null' ||
                !event.data ||
                event.data.type !== STORAGE_READY
            ) return;

            connected = true;

            window.removeEventListener(

                'message',

                handshake

            );

            const channel = new MessageChannel();

            port = channel.port1;

            port.onmessage = event => {

                if (!isActive()) return;

                const request = event.data;

                if (
                    !request ||
                    typeof request !== 'object' ||
                    !Number.isSafeInteger(request.id) ||
                    request.id <= 0
                ) return;

                let response;

                try {

                    if (!consumeAllowance()) {

                        throw Error('STORAGE_RATE_LIMIT');

                    }

                    const value = adapter.execute(

                        request.operation,

                        request.key,

                        request.value

                    );

                    response = {

                        id: request.id,

                        ok: true,

                        value

                    };

                } catch (error) {

                    const code =

                        typeof error.message === 'string' &&
                        /^STORAGE_[A-Z_]+$/.test(error.message)

                            ? error.message

                            : 'STORAGE_UNAVAILABLE';

                    response = {

                        id: request.id,

                        ok: false,

                        error: code

                    };

                }

                port.postMessage(response);

            };

            frame.contentWindow.postMessage(

                { type: STORAGE_CONNECT },

                '*',

                [channel.port2]

            );

        }

        window.addEventListener(

            'message',

            handshake

        );

        storageHandlers.set(frame, () => {

            window.removeEventListener(

                'message',

                handshake

            );

            if (port) {

                port.onmessage = null;

                port.close();

                port = null;

            }

        });

    }

    // =================================================
    // ADAPTIVE HEIGHT BRIDGE
    // =================================================

    function buildResizeBridge() {

        return `
            <script>

                (() => {

                    'use strict';

                    let scheduled = false;
                    let previousHeight = 0;

                    function measure() {

                        scheduled = false;

                        const body = document.body;

                        if (!body) return;

                        const height = Math.ceil(
                            Math.max(
                                body.scrollHeight,
                                body.offsetHeight,
                                body.getBoundingClientRect().height
                            )
                        );

                        if (
                            !Number.isFinite(height) ||
                            height <= 0 ||
                            Math.abs(height - previousHeight) < 2
                        ) return;

                        previousHeight = height;

                        window.parent.postMessage(
                            {
                                type: 'coach:resize:v1',
                                height: height
                            },
                            '*'
                        );

                    }

                    function schedule() {

                        if (scheduled) return;

                        scheduled = true;

                        requestAnimationFrame(measure);

                    }

                    function initialize() {

                        if (!document.body) return;

                        const observer = new ResizeObserver(
                            schedule
                        );

                        observer.observe(document.body);

                        const mutations = new MutationObserver(
                            schedule
                        );

                        mutations.observe(document.body, {
                            childList: true,
                            subtree: true,
                            attributes: true,
                            characterData: true
                        });

                        window.addEventListener(
                            'resize',
                            schedule
                        );

                        window.addEventListener(
                            'load',
                            schedule
                        );

                        document.addEventListener(
                            'load',
                            schedule,
                            true
                        );

                        schedule();

                    }

                    if (document.readyState === 'loading') {

                        document.addEventListener(
                            'DOMContentLoaded',
                            initialize,
                            { once: true }
                        );

                    } else {

                        initialize();

                    }

                })();

            </script>
        `;

    }

    // =================================================
    // 03. DOCUMENT CONSTRUCTION
    // =================================================

    function buildDocument(
        source,
        autoHeight = false,
        storageConfig = null
    ) {

        const html = validate(source);

        const securityHeader = [

            '<!DOCTYPE html>',
            '<meta charset="UTF-8">',
            '<meta http-equiv="Content-Security-Policy" ' +
                'content="' + CSP + '">',
            '<meta name="referrer" content="no-referrer">',
            '<meta name="viewport" ' +
                'content="width=device-width, initial-scale=1">'

        ].join('\n');

        return securityHeader +
            '\n' +
            (storageConfig ? buildStorageBridge(storageConfig) + '\n' : '') +
            (autoHeight ? buildResizeBridge() + '\n' : '') +
            html;

    }

    function registerAutoHeight(host, frame) {

        let animationFrame = null;
        let pendingHeight = null;

        const handler = event => {

            // Accept messages only from the active iframe.

            if (
                instances.get(host) !== frame ||
                !frame.isConnected ||
                event.source !== frame.contentWindow ||
                event.origin !== 'null'
            ) return;

            const data = event.data;

            if (
                !data ||
                typeof data !== 'object' ||
                data.type !== RESIZE_MESSAGE ||
                typeof data.height !== 'number' ||
                !Number.isFinite(data.height)
            ) return;

            pendingHeight = Math.min(
                AUTO_HEIGHT_MAX,
                Math.max(
                    AUTO_HEIGHT_MIN,
                    Math.ceil(data.height)
                )
            );

            if (animationFrame !== null) return;

            animationFrame = requestAnimationFrame(() => {

                animationFrame = null;

                if (
                    instances.get(host) !== frame ||
                    !frame.isConnected
                ) return;

                const currentHeight =
                    frame.getBoundingClientRect().height;

                if (
                    Math.abs(currentHeight - pendingHeight) < 2
                ) return;

                frame.style.height =
                    pendingHeight + 'px';

            });

        };

        window.addEventListener(
            'message',
            handler
        );

        resizeHandlers.set(frame, () => {

            window.removeEventListener(
                'message',
                handler
            );

            if (animationFrame !== null) {

                cancelAnimationFrame(animationFrame);

            }

        });

    }

    // =================================================
    // 04. IFRAME LIFECYCLE
    // =================================================

    function mount(host, source, options = {}) {

        validateHost(host);

        const autoHeight =
            options.autoHeight === true;

        const storageConfig = resolveStorageConfig(
            source,
            options
        );

        const documentSource = buildDocument(
            source,
            autoHeight,
            storageConfig
        );

        destroy(host);

        host.replaceChildren();

        const frame = document.createElement('iframe');

        // SECURITY BOUNDARY

        const allowExternalLinks =
            externalLinksEnabled(source);

        frame.setAttribute(
            'sandbox',

            allowExternalLinks

                ? SANDBOX_EXTERNAL_LINKS

                : SANDBOX_DEFAULT
        );  

        frame.setAttribute(
            'referrerpolicy',
            'no-referrer'
        );

        frame.setAttribute(
            'allow',
            [
                "camera 'none'",
                "microphone 'none'",
                "geolocation 'none'",
                "payment 'none'",
                "clipboard-read 'none'",
                "clipboard-write 'none'",
                "usb 'none'",
                "serial 'none'",
                "bluetooth 'none'",
                "display-capture 'none'",
                "fullscreen 'none'",
                "autoplay 'none'"
            ].join('; ')
        );

        // ACCESSIBILITY

        frame.setAttribute(
            'title',
            typeof options.title === 'string' &&
                options.title.trim()
                ? options.title.trim()
                : 'Interactive publication'
        );

        // RESPONSIVE CONTAINER

        const requestedHeight = Number(options.height);

        const height = Number.isFinite(requestedHeight)

            ? Math.min(
                1600,
                Math.max(240, requestedHeight)
            )

            : 600;

        frame.style.display = 'block';
        frame.style.width = '100%';
        frame.style.height = autoHeight

            ? AUTO_HEIGHT_MIN + 'px'

            : height + 'px';
        frame.style.border = '0';
        frame.style.background = 'transparent';

        // MONITOR IFRAME NAVIGATION

        let initialLoadCompleted = false;

        frame.addEventListener('load', () => {

            if (instances.get(host) !== frame) return;

            if (!initialLoadCompleted) {

                initialLoadCompleted = true;

                return;

            }

            destroy(host);

            const warning = document.createElement('p');

            warning.textContent =
                'Interactive publication stopped after navigation.';

            warning.setAttribute('role', 'alert');

            warning.style.padding = '16px';
            warning.style.color = '#B91C1C';
            warning.style.fontSize = '13px';

            host.appendChild(warning);

            console.warn(
                '[COACH INTERACTIVE] Unexpected iframe navigation'
            );

        });

        // LOAD THE ISOLATED DOCUMENT

        frame.srcdoc = documentSource;

        instances.set(host, frame);

        if (storageConfig) {

            registerStorage(
                host,
                frame,
                storageConfig
            );

        }

        if (autoHeight) {

            registerAutoHeight(host, frame);

        }

        host.appendChild(frame);

        return frame;

    }


    function destroy(host) {

        validateHost(host);

        const frame = instances.get(host);

        if (!frame) return false;

        // Remove local persistence channel.

        const storageCleanup =
            storageHandlers.get(frame);

        if (storageCleanup) {

            storageCleanup();

            storageHandlers.delete(frame);

        }

        // Remove adaptive height listeners.

        const cleanup = resizeHandlers.get(frame);

        if (cleanup) {

            cleanup();

            resizeHandlers.delete(frame);

        }

        frame.remove();

        instances.delete(host);

        return true;

    }


    function isMounted(host) {

        validateHost(host);

        const frame = instances.get(host);

        return !!frame &&
            frame.parentNode === host &&
            frame.isConnected;

    }


    // =================================================
    // 05. PUBLIC INTERFACE
    // =================================================

    return Object.freeze({

        VERSION: '1.4.0',

        HTML_LIMIT,

        validate,

        buildDocument,

        mount,

        destroy,

        isMounted

    });

})();