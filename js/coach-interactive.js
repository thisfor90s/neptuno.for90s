/* =====================================================
 * NEPTUNO FZ
 * COACH INTERACTIVE ENGINE V1.3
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

    function buildDocument(source, autoHeight = false) {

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

        const documentSource = buildDocument(
            source,
            autoHeight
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

        VERSION: '1.3.0',

        HTML_LIMIT,

        validate,

        buildDocument,

        mount,

        destroy,

        isMounted

    });

})();