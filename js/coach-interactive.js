/* =====================================================
 * NEPTUNO FZ
 * COACH INTERACTIVE ENGINE V1.1
 * ===================================================== */

const CoachInteractive = (() => {

    'use strict';

    // =================================================
    // 01. CONFIGURATION
    // =================================================

    const HTML_LIMIT = 46000;

    const instances = new WeakMap();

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
    // 03. DOCUMENT CONSTRUCTION
    // =================================================

    function buildDocument(source) {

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

        return securityHeader + '\n' + html;

    }


    // =================================================
    // 04. IFRAME LIFECYCLE
    // =================================================

    function mount(host, source, options = {}) {

        validateHost(host);

        const documentSource = buildDocument(source);

        destroy(host);

        host.replaceChildren();

        const frame = document.createElement('iframe');

        // SECURITY BOUNDARY

        frame.setAttribute(
            'sandbox',
            'allow-scripts'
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
        frame.style.height = height + 'px';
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

        host.appendChild(frame);

        return frame;

    }


    function destroy(host) {

        validateHost(host);

        const frame = instances.get(host);

        if (!frame) return false;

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

        VERSION: '1.1.0',

        HTML_LIMIT,

        validate,

        buildDocument,

        mount,

        destroy,

        isMounted

    });

})();