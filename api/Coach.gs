/* =====================================================
 * NEPTUNO FZ
 * COACH V1.0 - PERSONAL WRITING SPACE
 * ===================================================== */

// =====================================================
// 01. CONFIGURATION
// =====================================================

const COACH_SHEET_ID =
  '1COoqREYmvGF5oU6g1QGmO5MXkSVGMKjv4eAne9YyhI4';

const COACH_SHEET_NAME = 'Coach';

const COACH_BACKEND_DEBUG = true;

const COACH_SESSION_SECONDS = 21600;

const COACH_MAX_TITLE_LENGTH = 250;
const COACH_MAX_HTML_LENGTH = 46000;
const COACH_MAX_TEXT_LENGTH = 40000;
const COACH_INTERACTIVE_ENABLED = true;

// Exact HTTPS CDN hostnames. Configure before enabling images.
const COACH_IMAGE_HOSTS = ['thisfor90s.github.io'];
const COACH_IMAGE_PATH_PREFIX = '/cdn_images_for90s/';
const COACH_MAX_IMAGES = 20;

const COACH_HEADERS = [
  'idx',
  'title',
  'topic',
  'content_html',
  'content_text',
  'word_count',
  'starred',
  'archived',
  'status',
  'created_at',
  'updated_at',
  'owner_id',
  'content_type'
];

// ARTICLE CONTENT TYPES

const COACH_CONTENT_TYPES = Object.freeze({
  RICH_TEXT: 'rich_text',
  INTERACTIVE_HTML: 'interactive_html'
});

const COACH_TOPICS = [
  'self_improvement',
  'education',
  'ethics',
  'work',
  'development',
  'notes',
  'reminders',
  'reflections',
  'stories',
  'ideas',
  'other'
];

const COACH_ACTIONS = [
  'getCoachData',
  'saveCoachArticle',
  'updateCoachArticle',
  'softDeleteCoachArticle',
  'setCoachArchived',
  'setCoachStarred',
  'coachLogout'
];

// =====================================================
// 02. DEBUG
// =====================================================

function coachDebug_(message) {

  if (COACH_BACKEND_DEBUG) {
    Logger.log('[COACH] ' + message);
  }

}

// =====================================================
// 03. GENERAL VALIDATIONS
// =====================================================

function coachRequire_(condition, message) {

  if (!condition) {
    throw new Error(message);
  }

}


function coachValidateId_(id) {

  coachRequire_(
    typeof id === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id),
    'Invalid article ID'
  );

  return id;

}


function coachValidateBoolean_(value) {

  coachRequire_(
    typeof value === 'boolean',
    'Invalid boolean value'
  );

  return value;

}


function coachTimestamp_(previous) {

  if (!previous) {
    return new Date().toISOString();
  }

  var timestamp = Date.parse(previous);

  coachRequire_(
    Number.isFinite(timestamp),
    'Invalid record version'
  );

  return new Date(
    Math.max(
      Date.now(),
      timestamp + 1
    )
  ).toISOString();

}

// =====================================================
// 04. SESSION MANAGEMENT
// =====================================================

function coachSessionKey_(token) {

  return 'COACH_SESSION_V1_' + token;

}


function coachCreateSession_(owner) {

  coachRequire_(
    typeof owner === 'string' &&
    owner.trim() !== '',
    'Invalid session owner'
  );

  var token = (
    Utilities.getUuid() +
    Utilities.getUuid()
  ).replace(/-/g, '').toLowerCase();

  var expires =
    Date.now() +
    COACH_SESSION_SECONDS * 1000;

  var session = {
    owner: owner,
    expires: expires
  };

  var cache = CacheService.getScriptCache();

  cache.put(
    coachSessionKey_(token),
    JSON.stringify(session),
    COACH_SESSION_SECONDS
  );

  coachDebug_('Authorized session created');

  return {
    token: token,
    expires_in: COACH_SESSION_SECONDS
  };

}


function coachRequireSession_(payload) {

  var token = payload && payload.token;

  coachRequire_(
    typeof token === 'string' &&
    /^[a-f0-9]{64}$/.test(token),
    'Authorization required'
  );

  var cache = CacheService.getScriptCache();

  var key = coachSessionKey_(token);

  var raw = cache.get(key);

  coachRequire_(
    !!raw,
    'Session expired or unavailable'
  );

  var session;

  try {

    session = JSON.parse(raw);

  } catch (error) {

    cache.remove(key);

    throw new Error('Invalid session');

  }

  if (
    !session ||
    typeof session.owner !== 'string' ||
    !session.owner.trim() ||
    !Number.isFinite(session.expires) ||
    Date.now() >= session.expires
  ) {

    cache.remove(key);

    throw new Error(
      'Session expired or unavailable'
    );

  }

  coachDebug_('Session validated');

  return {
    owner: session.owner,
    expires: session.expires,
    key: key
  };

}


function coachLogout_(payload) {

  var token = payload && payload.token;

  coachRequire_(
    typeof token === 'string' &&
    /^[a-f0-9]{64}$/.test(token),
    'Authorization required'
  );

  CacheService.getScriptCache().remove(
    coachSessionKey_(token)
  );

  coachDebug_('Session revoked');

  return {
    revoked: true
  };

}

// =====================================================
// 05. HTML CONTENT VALIDATION
// =====================================================

/*
 * Coach accepts a restricted HTML fragment.
 *
 * The frontend must normalize the editor output
 * and sanitize it with DOMPurify.
 *
 * This backend validator rejects unsupported
 * tags, attributes and malformed structures.
 */

function coachValidateHtml_(html) {

  coachRequire_(
    typeof html === 'string' &&
    html.trim() !== '',
    'Article content is required'
  );

  coachRequire_(
    html.length <= COACH_MAX_HTML_LENGTH,
    'HTML content exceeds maximum length'
  );

  // Reject XML declarations, comments and DTDs.

  coachRequire_(
    !/<[!?]/.test(html),
    'Unsupported HTML structure'
  );

  // Normalize HTML void elements for XML parsing.

  var normalized = html
    .replace(/<br\s*\/?>/gi, '<br/>')
    .replace(/<hr\s*\/?>/gi, '<hr/>')
    .replace(/<img\b(?:[^<>"']|"[^"]*"|'[^']*')*?>/gi, function(tag) {
      return tag.replace(/\s*\/?>$/, '/>');
    })
    .replace(/&nbsp;/g, '&#160;');

  var document;

  try {

    document = XmlService.parse(
      '<coach-root>' +
      normalized +
      '</coach-root>'
    );

  } catch (error) {

    throw new Error('Invalid HTML structure');

  }

  var root = document.getRootElement();

  var allowedTags = [
    'p', 'div', 'span', 'br', 'hr',
    'strong', 'b', 'em', 'i',
    'u', 's', 'strike',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li',
    'blockquote', 'pre', 'code', 'a', 'img'
  ];

  var textParts = [];

  var nodeCount = 0;
  var imageCount = 0;

  function walk(element, depth) {

    nodeCount++;

    coachRequire_(
      depth <= 50 &&
      nodeCount <= 10000,
      'HTML structure exceeds limits'
    );

    var tag = element.getName();

    // Apps Script XmlService namespace validation.

    coachRequire_(
      !element.getNamespace().getURI(),
      'Unsupported HTML namespace'
    );

    if (tag !== 'coach-root') {

      coachRequire_(
        allowedTags.indexOf(tag) !== -1,
        'Unsupported HTML tag'
      );

    }

    // Validate all attributes.

    element.getAttributes().forEach(
      function(attribute) {

        coachRequire_(
          !attribute.getNamespace().getURI(),
          'Unsupported HTML namespace'
        );

        coachValidateAttribute_(
          tag,
          attribute.getName(),
          attribute.getValue()
        );

      }
    );

    if (tag === 'img') {
      coachRequire_(!!element.getAttribute('src') &&
        element.getAllContent().length === 0, 'Invalid image structure');
      imageCount++;
      coachRequire_(imageCount <= COACH_MAX_IMAGES, 'Too many images');
      textParts.push(' ');
    }

    // Process child elements and text nodes.

    element.getAllContent().forEach(
      function(node) {

        var type = node.getType();

        if (
          type === XmlService.ContentTypes.ELEMENT
        ) {

          walk(
            node.asElement(),
            depth + 1
          );

        } else if (
          type === XmlService.ContentTypes.TEXT
        ) {

          textParts.push(
            node.asText().getText()
          );

        } else {

          throw new Error(
            'Unsupported HTML node'
          );

        }

      }
    );

    // Preserve paragraph and list boundaries.

    if (
      [
        'p', 'div', 'br', 'hr', 'li',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'blockquote', 'pre'
      ].indexOf(tag) !== -1
    ) {

      textParts.push('\n');

    }

  }

  walk(root, 0);

  var text = textParts.join('')
    .replace(/\u00a0/g, ' ')
    .trim();

  coachRequire_(
    text.length > 0 || imageCount > 0,
    'Article content is empty'
  );

  coachRequire_(
    text.length <= COACH_MAX_TEXT_LENGTH,
    'Plain text exceeds maximum length'
  );

  return {
    html: normalized,
    text: text,
    wordCount: text
      .split(/\s+/)
      .filter(Boolean)
      .length
  };

}

// =====================================================
// 06. HTML ATTRIBUTE VALIDATION
// =====================================================

function coachValidateImageUrl_(value, hosts) {
  // Deliberately strict: no credentials, ports, fragments or backslashes.
  var match = typeof value === 'string' && value.length <= 2048 &&
    /^https:\/\/([a-z0-9.-]+)\/[^\s\\<>"'#]+$/i.exec(value);
  coachRequire_(!!match && !/[\x00-\x20\x7f]/.test(value) &&
    hosts.indexOf(match[1].toLowerCase()) !== -1 &&
    value.slice(match[0].indexOf('/', 8)).startsWith(COACH_IMAGE_PATH_PREFIX) &&
    !/[?]/.test(value) &&
    !/%(?:2e|2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i.test(value) &&
    !/(?:^|\/)\.{1,2}(?:\/|[?]|$)/.test(value),
    'Unsupported image URL');
}

function coachValidateAttribute_(tag, name, value) {

  if (tag === 'img') {
    if (name === 'src') {
      coachValidateImageUrl_(value, COACH_IMAGE_HOSTS);
    } else if (name === 'alt') {
      coachRequire_(value.length <= 500, 'Invalid image alt');
    } else if (name === 'width') {
      coachRequire_(/^(?:[2-9][0-9]|100)%$/.test(value), 'Invalid image width');
    } else if (name === 'loading') {
      coachRequire_(value === 'lazy', 'Invalid image loading');
    } else if (name === 'referrerpolicy') {
      coachRequire_(value === 'no-referrer', 'Invalid image referrer policy');
    } else {
      throw new Error('Unsupported HTML attribute');
    }
    return;
  }

  if (name === 'style') {

    coachValidateStyle_(value);

    return;

  }

  if (name === 'class') {

    var classes = value.trim().split(/\s+/);

    var allowedClass =
      /^ql-(align-(center|right|justify)|indent-[1-8]|size-(small|large|huge)|font-(serif|monospace)|direction-rtl)$/;

    coachRequire_(
      classes.every(function(item) {

        return allowedClass.test(item);

      }),
      'Unsupported HTML class'
    );

    return;

  }

  if (tag === 'a' && name === 'href') {

    coachRequire_(
      /^(https?:\/\/|mailto:)[^\s\\<>"']+$/i.test(value),
      'Unsupported hyperlink'
    );

    return;

  }

  if (tag === 'a' && name === 'target') {

    coachRequire_(
      value === '_blank' ||
      value === '_self',
      'Unsupported link target'
    );

    return;

  }

  if (tag === 'a' && name === 'rel') {

    coachRequire_(
      value.split(/\s+/).every(
        function(item) {

          return [
            'noopener',
            'noreferrer',
            'nofollow'
          ].indexOf(item) !== -1;

        }
      ),
      'Unsupported link relation'
    );

    return;

  }

  if (tag === 'li' && name === 'data-list') {

    coachRequire_(
      value === 'ordered' ||
      value === 'bullet',
      'Unsupported list format'
    );

    return;

  }

  throw new Error(
    'Unsupported HTML attribute'
  );

}

// =====================================================
// 07. CSS STYLE VALIDATION
// =====================================================

function coachValidateStyle_(style) {

  var declarations = style.split(';');

  declarations.forEach(function(declaration) {

    declaration = declaration.trim();

    if (!declaration) return;

    var separator = declaration.indexOf(':');

    coachRequire_(
      separator > 0,
      'Invalid CSS declaration'
    );

    var property = declaration
      .substring(0, separator)
      .trim()
      .toLowerCase();

    var value = declaration
      .substring(separator + 1)
      .trim()
      .toLowerCase();

    var valid = false;

    switch (property) {

      case 'color':
      case 'background-color':

        valid =
          /^#[a-f0-9]{3}([a-f0-9]{3})?$/.test(value) ||
          /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(value) ||
          /^(black|white|red|blue|green|yellow|gray|grey|purple|orange|transparent)$/.test(value);

        break;

      case 'font-size':

        valid =
          /^(10|12|14|16|18|20|22|24|28|32|36|40|48)px$/.test(value);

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

        valid =
          /^(ltr|rtl)$/.test(value);

        break;

    }

    coachRequire_(
      valid,
      'Unsupported CSS style'
    );

  });

}

// =====================================================
// ARTICLE CONTENT TYPE VALIDATION
// =====================================================

function coachValidateContentType_(value) {

  // Backward compatibility.

  if (value === undefined || value === '') {

    return COACH_CONTENT_TYPES.RICH_TEXT;

  }

  coachRequire_(
    value === COACH_CONTENT_TYPES.RICH_TEXT ||
    value === COACH_CONTENT_TYPES.INTERACTIVE_HTML,
    'Invalid article content type'
  );

  return value;

}

// =====================================================
// INTERACTIVE HTML SOURCE VALIDATION
// =====================================================

function coachValidateInteractiveHtml_(html) {

  coachRequire_(
    typeof html === 'string' &&
    html.trim() !== '',
    'Article content is required'
  );

  coachRequire_(
    html.length <= COACH_MAX_HTML_LENGTH,
    'HTML content exceeds maximum length'
  );

  coachRequire_(
    html.indexOf('\u0000') === -1,
    'Invalid interactive HTML source'
  );

  return {
    html: html,
    text: '',
    wordCount: 0
  };

}

// =====================================================
// 08. ARTICLE VALIDATION
// =====================================================

function coachValidateArticle_(record) {

  coachRequire_(
    record &&
    typeof record === 'object' &&
    !Array.isArray(record),
    'Invalid article'
  );

  coachRequire_(
    typeof record.title === 'string',
    'Invalid article title'
  );

  var title = record.title.trim();

  coachRequire_(
    title.length > 0 &&
    title.length <= COACH_MAX_TITLE_LENGTH,
    'Invalid article title'
  );

  coachRequire_(
    COACH_TOPICS.indexOf(record.topic) !== -1,
    'Invalid article topic'
  );

  var contentType = coachValidateContentType_(
    record.content_type
  );

  coachRequire_(
    contentType !== COACH_CONTENT_TYPES.INTERACTIVE_HTML ||
    COACH_INTERACTIVE_ENABLED,
    'Interactive HTML is currently disabled'
  );

  var content =
    contentType === COACH_CONTENT_TYPES.INTERACTIVE_HTML

      ? coachValidateInteractiveHtml_(
          record.content_html
        )

      : coachValidateHtml_(
          record.content_html
        );

  coachDebug_('Article validated');

  return {
    title: title,
    topic: record.topic,
    content_html: content.html,
    content_text: content.text,
    word_count: content.wordCount,
    content_type: contentType
  };

}

// =====================================================
// 09. SPREADSHEET ACCESS
// =====================================================

function coachReadRows_() {

  var response =
    Sheets.Spreadsheets.Values.get(
      COACH_SHEET_ID,
      "'" + COACH_SHEET_NAME + "'!A:M",
      {
        valueRenderOption: 'UNFORMATTED_VALUE'
      }
    );

  var rows = response.values || [];

  coachRequire_(
    rows.length > 0,
    'Coach headers not found'
  );

  coachRequire_(
    COACH_HEADERS.every(
      function(header, index) {

        return rows[0][index] === header;

      }
    ),
    'Invalid Coach headers'
  );

  coachDebug_(
    'Spreadsheet read and headers validated; rows=' +
    (rows.length - 1)
  );

  return rows.slice(1).map(function(row) {

    if (!row[0]) return row;

    var normalized = row.slice();

    normalized[12] = coachValidateContentType_(
      normalized[12]
    );

    return normalized;

  });

}

// =====================================================
// 10. ARTICLE LOOKUP
// =====================================================

function coachFindArticle_(rows, id, owner) {

  coachValidateId_(id);

  var matches = [];

  rows.forEach(function(row, index) {

    if (row[0] === id) {

      matches.push({
        row: row,
        index: index + 2
      });

    }

  });

  coachRequire_(
    matches.length === 1,
    'Article not found or duplicated'
  );

  var found = matches[0];

  coachRequire_(
    found.row[11] === owner &&
    found.row[8] === 'h',
    'Article unavailable'
  );

  return found;

}

// =====================================================
// 11. API RESPONSE MAPPING
// =====================================================

function coachPublic_(row) {

  return {
    idx: row[0],
    title: row[1],
    topic: row[2],
    content_html: row[3],
    content_text: row[4],
    word_count: row[5],
    starred: row[6] === true,
    archived: row[7] === true,
    status: row[8],
    created_at: row[9],
    updated_at: row[10],
    content_type: coachValidateContentType_(row[12])
  };

}

// =====================================================
// 12. VERIFIED STORAGE
// =====================================================

function coachVerifyRow_(expected) {

  var rows = coachReadRows_();

  var matches = rows.filter(function(row) {

    return row[0] === expected[0];

  });

  coachRequire_(
    matches.length === 1,
    'Written article could not be verified'
  );

  var actual = matches[0];

  var verified = expected.every(
    function(value, index) {

      return actual[index] === value;

    }
  );

  coachRequire_(
    verified,
    'Written values could not be verified'
  );

  coachDebug_('Spreadsheet write verified');

  return actual;

}


function coachAppend_(row) {

  coachDebug_('Spreadsheet append started');

  Sheets.Spreadsheets.Values.append(
    {
      values: [row]
    },
    COACH_SHEET_ID,
    "'" + COACH_SHEET_NAME + "'!A:M",
    {
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS'
    }
  );

  return coachVerifyRow_(row);

}


function coachWriteChanges_(
  rowNumber,
  original,
  expected
) {

  var changes = [];

  expected.forEach(function(value, index) {

    if (value !== original[index]) {

      changes.push({

        range:
          "'" + COACH_SHEET_NAME + "'!" +
          String.fromCharCode(65 + index) +
          rowNumber,

        values: [[value]]

      });

    }

  });

  if (!changes.length) {

    coachDebug_('No changes required');

    return original;

  }

  coachDebug_(
    'Updating changed fields: ' +
    changes.length
  );

  Sheets.Spreadsheets.Values.batchUpdate(
    {
      valueInputOption: 'RAW',
      data: changes
    },
    COACH_SHEET_ID
  );

  return coachVerifyRow_(expected);

}

// =====================================================
// 13. LIST ARTICLES
// =====================================================

function coachGetData_(rows, owner) {

  var items = rows.filter(function(row) {

    return (
      row[8] === 'h' &&
      row[11] === owner
    );

  }).map(coachPublic_);

  items.sort(function(a, b) {

    return b.updated_at.localeCompare(
      a.updated_at
    );

  });

  coachDebug_(
    'Articles loaded: ' + items.length
  );

  return {
    items: items
  };

}

// =====================================================
// 14. CREATE ARTICLE
// =====================================================

function coachSaveArticle_(payload, rows, owner) {

  var id = coachValidateId_(payload.id);

  var article = coachValidateArticle_(
    payload.record
  );

  var matches = rows.filter(function(row) {

    return row[0] === id;

  });

  // Prevent duplicate creation on retry.

  if (matches.length > 0) {

    coachRequire_(
      matches.length === 1,
      'Duplicate article ID'
    );

    var existing = matches[0];

    coachRequire_(
      existing[11] === owner &&
      existing[8] === 'h' &&
      existing[1] === article.title &&
      existing[2] === article.topic &&
      existing[3] === article.content_html &&
      coachValidateContentType_(existing[12]) ===
        article.content_type,
      'Article ID conflict'
    );

    coachDebug_('Existing article recovered');

    return {
      verified: true,
      replayed: true,
      item: coachPublic_(existing)
    };

  }

  var stamp = coachTimestamp_();

  var row = [
    id,
    article.title,
    article.topic,
    article.content_html,
    article.content_text,
    article.word_count,
    false,
    false,
    'h',
    stamp,
    stamp,
    owner,
    article.content_type
  ];
  var saved = coachAppend_(row);

  coachDebug_('Article created');

  return {
    verified: true,
    item: coachPublic_(saved)
  };

}

// =====================================================
// 15. MUTATION PLANNING
// =====================================================

function coachPlanMutation_(
  action,
  payload,
  original
) {

  coachRequire_(
    typeof payload.expected_updated_at === 'string' &&
    payload.expected_updated_at === original[10],
    'Article changed; reload before retrying'
  );

  var row = original.slice();

  switch (action) {

    case 'updateCoachArticle':

      var article = coachValidateArticle_(
        payload.record
      );

      coachRequire_(
        article.content_type ===
          coachValidateContentType_(original[12]),
        'Article content type cannot be changed'
      );

      row[1] = article.title;
      row[2] = article.topic;
      row[3] = article.content_html;
      row[4] = article.content_text;
      row[5] = article.word_count;

      break;

    case 'setCoachStarred':

      row[6] = coachValidateBoolean_(
        payload.starred
      );

      break;

    case 'setCoachArchived':

      row[7] = coachValidateBoolean_(
        payload.archived
      );

      break;

    case 'softDeleteCoachArticle':

      row[8] = 'n';

      break;

    default:

      throw new Error(
        'Unsupported mutation'
      );

  }

  var changed = row.some(
    function(value, index) {

      return value !== original[index];

    }
  );

  if (changed) {

    row[10] = coachTimestamp_(
      original[10]
    );

  }

  return {
    row: row,
    changed: changed
  };

}

// =====================================================
// 16. UPDATE / ARCHIVE / STAR / DELETE
// =====================================================

function coachMutateArticle_(
  action,
  payload,
  rows,
  owner
) {

  var found = coachFindArticle_(
    rows,
    payload.id,
    owner
  );

  var original = found.row;

  var plan = coachPlanMutation_(
    action,
    payload,
    original
  );

  var saved = plan.changed

    ? coachWriteChanges_(
        found.index,
        original,
        plan.row
      )

    : original;

  coachDebug_('Article mutation verified');

  return {
    verified: true,
    changed: plan.changed,
    item: coachPublic_(saved)
  };

}

// =====================================================
// 17. OPERATION ENGINE
// =====================================================

function coachExecute_(action, payload) {

  if (action === 'coachLogout') {

    return coachLogout_(payload);

  }

  if (action === 'getCoachData') {

    var auth = coachRequireSession_(payload);

    var rows = coachReadRows_();

    return coachGetData_(
      rows,
      auth.owner
    );

  }

  // Protect all storage mutations.

  var lock = LockService.getScriptLock();

  var locked = false;

  try {

    lock.waitLock(10000);

    locked = true;

    // Validate authorization after obtaining lock.

    var auth = coachRequireSession_(payload);

    var rows = coachReadRows_();

    if (action === 'saveCoachArticle') {

      return coachSaveArticle_(
        payload,
        rows,
        auth.owner
      );

    }

    return coachMutateArticle_(
      action,
      payload,
      rows,
      auth.owner
    );

  } finally {

    if (locked) {

      lock.releaseLock();

    }

  }

}

// =====================================================
// 18. API DISPATCHER
// =====================================================

function coachDispatch_(action, payload) {

  var start = Date.now();

  var safeErrors = [
    'Authorization required',
    'Session expired or unavailable',
    'Invalid session',
    'Invalid article ID',
    'Invalid article',
    'Invalid article title',
    'Invalid article topic',
    'Invalid article content type',
    'Article content type cannot be changed',
    'Invalid interactive HTML source',
    'Interactive HTML is currently disabled',
    'Article content is required',
    'Article content is empty',
    'HTML content exceeds maximum length',
    'Plain text exceeds maximum length',
    'Invalid HTML structure',
    'Unsupported HTML structure',
    'Unsupported HTML namespace',
    'Unsupported HTML tag',
    'Unsupported HTML attribute',
    'Unsupported HTML class',
    'Unsupported HTML node',
    'Unsupported CSS style',
    'Invalid CSS declaration',
    'Unsupported hyperlink',
    'Unsupported link target',
    'Unsupported link relation',
    'Unsupported list format',
    'HTML structure exceeds limits',
    'Invalid boolean value',
    'Article unavailable',
    'Article not found or duplicated',
    'Article changed; reload before retrying',
    'Duplicate article ID',
    'Article ID conflict',
    'Invalid Coach headers',
    'Coach headers not found',
    'Written article could not be verified',
    'Written values could not be verified',
    'Invalid record version',
    'Unsupported image URL',
    'Invalid image structure',
    'Too many images',
    'Invalid image alt',
    'Invalid image width',
    'Invalid image loading',
    'Invalid image referrer policy'
  ];

  if (COACH_ACTIONS.indexOf(action) === -1) {

    return apiError(
      'Unsupported Coach action'
    );

  }

  coachDebug_('START ' + action);

  try {

    payload = payload || {};

    var result = coachExecute_(
      action,
      payload
    );

    coachDebug_('SUCCESS ' + action);

    return apiSuccess(result);

  } catch (error) {

    var message =
      safeErrors.indexOf(error.message) !== -1

        ? error.message

        : 'Request rejected or storage unavailable';

    coachDebug_(
      'FAIL ' + action + ': ' + message
    );

    return apiError(
      'Coach operation failed: ' + message
    );

  } finally {

    coachDebug_(
      'END ' + action + ' | ' +
      (Date.now() - start) +
      ' ms'
    );

  }

}

// =====================================================
// 19. TEST HELPERS
// =====================================================

function testCoachAssert_(condition, message) {

  if (!condition) {

    Logger.log('[FAIL] ' + message);

    throw new Error(message);

  }

  Logger.log('[PASS] ' + message);

}


function testCoachReject_(callback, expected) {

  var rejected = false;

  try {

    callback();

  } catch (error) {

    rejected =
      !expected ||
      error.message === expected;

  }

  testCoachAssert_(
    rejected,
    'Expected rejection: ' + expected
  );

}

// =====================================================
// 20. UNIT TESTS
// =====================================================

function testCoachUnit() {

  Logger.log('========================================');
  Logger.log('COACH - UNIT TEST');
  Logger.log('========================================');

  var id = Utilities.getUuid().toLowerCase();

  testCoachAssert_(
    coachValidateId_(id) === id,
    'Article UUID'
  );

  testCoachReject_(
    function() {

      coachValidateId_('invalid');

    },
    'Invalid article ID'
  );

  var article = coachValidateArticle_({

    title: '  Test article  ',

    topic: 'education',

    content_html:
      '<p>Hello <strong>world</strong>.</p>'

  });

  testCoachAssert_(
    article.title === 'Test article',
    'Title normalization'
  );

  testCoachAssert_(
    article.content_text === 'Hello world.',
    'Plain text extraction'
  );

  testCoachAssert_(
    article.word_count === 2,
    'Word count'
  );

  testCoachAssert_(
    article.content_html.indexOf('<strong>') !== -1,
    'Rich text preserved'
  );

  testCoachReject_(
    function() {

      coachValidateArticle_({

        title: 'Test',

        topic: 'invalid',

        content_html: '<p>Test</p>'

      });

    },
    'Invalid article topic'
  );

  testCoachReject_(
    function() {

      coachValidateBoolean_('true');

    },
    'Invalid boolean value'
  );

  testCoachAssert_(
    coachValidateBoolean_(true) === true &&
    coachValidateBoolean_(false) === false,
    'Boolean validation'
  );

  Logger.log(
    'RESULT: ALL UNIT TESTS PASSED'
  );

}

// =====================================================
// 21. CONFIGURATION TEST
// =====================================================

function testCoachConfiguration() {

  Logger.log('========================================');
  Logger.log('COACH - CONFIGURATION TEST');
  Logger.log('========================================');

  var rows = coachReadRows_();

  testCoachAssert_(
    COACH_HEADERS.length === 13,
    'Expected schema'
  );

  testCoachAssert_(
    COACH_TOPICS.length === 11,
    'Topic catalog'
  );

  Logger.log(
    '[INFO] Stored rows: ' + rows.length
  );

  Logger.log(
    'RESULT: CONFIGURATION VALIDATED'
  );

}

// =====================================================
// 22. ARTICLE OPERATIONS TEST
// =====================================================

function testCoachOperations() {

  Logger.log('========================================');
  Logger.log('COACH - OPERATIONS TEST');
  Logger.log('========================================');

  var initialRows = coachReadRows_();

  var id = Utilities.getUuid().toLowerCase();

  var stamp = new Date().toISOString();

  var original = [
    id,
    'Test article',
    'education',
    '<p>Test content</p>',
    'Test content',
    2,
    false,
    false,
    'h',
    stamp,
    stamp,
    'test-owner'
  ];

  // Archive.

  var archive = coachPlanMutation_(
    'setCoachArchived',
    {
      archived: true,
      expected_updated_at: stamp
    },
    original
  );

  testCoachAssert_(
    archive.changed &&
    archive.row[7] === true,
    'Archive plan'
  );

  testCoachAssert_(
    original[7] === false &&
    archive.row[3] === original[3],
    'Original content preserved'
  );

  // Restore.

  var restore = coachPlanMutation_(
    'setCoachArchived',
    {
      archived: false,
      expected_updated_at: archive.row[10]
    },
    archive.row
  );

  testCoachAssert_(
    restore.row[7] === false,
    'Restore plan'
  );

  // Starred.

  var star = coachPlanMutation_(
    'setCoachStarred',
    {
      starred: true,
      expected_updated_at: stamp
    },
    original
  );

  testCoachAssert_(
    star.row[6] === true,
    'Star article plan'
  );

  // Update.

  var edit = coachPlanMutation_(
    'updateCoachArticle',
    {
      expected_updated_at: stamp,
      record: {
        title: 'Updated article',
        topic: 'work',
        content_html: '<p>Updated content</p>'
      }
    },
    star.row.map(function(value, index) {

      return index === 10 ? stamp : value;

    })
  );

  testCoachAssert_(
    edit.row[1] === 'Updated article' &&
    edit.row[6] === true &&
    edit.row[9] === stamp &&
    edit.row[0] === id,
    'Update preserves identity and starred state'
  );

  // Soft delete.

  var deleted = coachPlanMutation_(
    'softDeleteCoachArticle',
    {
      expected_updated_at: stamp
    },
    original
  );

  testCoachAssert_(
    deleted.row[8] === 'n' &&
    deleted.row[3] === original[3],
    'Soft delete plan'
  );

  // Concurrency protection.

  testCoachReject_(
    function() {

      coachPlanMutation_(
        'setCoachStarred',
        {
          starred: true,
          expected_updated_at: 'old-version'
        },
        original
      );

    },
    'Article changed; reload before retrying'
  );

  // Owner protection.

  testCoachReject_(
    function() {

      coachFindArticle_(
        [original],
        id,
        'another-owner'
      );

    },
    'Article unavailable'
  );

  // Deleted article protection.

  testCoachReject_(
    function() {

      coachFindArticle_(
        [deleted.row],
        id,
        'test-owner'
      );

    },
    'Article unavailable'
  );

  testCoachAssert_(
    coachGetData_(
      [deleted.row],
      'test-owner'
    ).items.length === 0,
    'Deleted article excluded'
  );

  // Verify storage remains unchanged.

  var finalRows = coachReadRows_();

  testCoachAssert_(
    JSON.stringify(initialRows) ===
    JSON.stringify(finalRows),
    'Spreadsheet remains unchanged'
  );

  Logger.log(
    'RESULT: ALL OPERATIONS TESTS PASSED'
  );

}

// =====================================================
// 23. SECURITY TEST
// =====================================================

function testCoachSecurity() {

  Logger.log('========================================');
  Logger.log('COACH - SECURITY TEST');
  Logger.log('========================================');

  // Reject missing session.

  testCoachReject_(
    function() {

      coachRequireSession_({});

    },
    'Authorization required'
  );

  // Create temporary test session.

  var session = coachCreateSession_(
    'coach-test-owner'
  );

  try {

    var auth = coachRequireSession_({
      token: session.token
    });

    testCoachAssert_(
      auth.owner === 'coach-test-owner',
      'Authenticated owner'
    );

  } finally {

    coachLogout_({
      token: session.token
    });

  }

  // Verify session revocation.

  testCoachReject_(
    function() {

      coachRequireSession_({
        token: session.token
      });

    },
    'Session expired or unavailable'
  );

  // Reject unsupported HTML tags.

  testCoachReject_(
    function() {

      coachValidateHtml_(
        '<script>alert(1)</script>'
      );

    },
    'Unsupported HTML tag'
  );

  // Reject JavaScript event attributes.

  testCoachReject_(
    function() {

      coachValidateHtml_(
        '<p onclick="alert(1)">Test</p>'
      );

    },
    'Unsupported HTML attribute'
  );

  // Reject unsafe hyperlinks.

  testCoachReject_(
    function() {

      coachValidateHtml_(
        '<a href="javascript:alert(1)">Test</a>'
      );

    },
    'Unsupported hyperlink'
  );

  // Reject unsupported CSS.

  testCoachReject_(
    function() {

      coachValidateHtml_(
        '<p style="position:fixed">Test</p>'
      );

    },
    'Unsupported CSS style'
  );

  // Reject empty articles.

  testCoachReject_(
    function() {

      coachValidateHtml_(
        '<p><br></p>'
      );

    },
    'Article content is empty'
  );

  // Verify API routing and authorization.

  var response = doPost({

    postData: {

      contents: JSON.stringify({

        action: 'getCoachData',

        payload: {}

      })

    }

  });

  var result = JSON.parse(
    response.getContent()
  );

  testCoachAssert_(
    result.success === false &&
    result.message ===
      'Coach operation failed: Authorization required',
    'Unauthorized API request rejected'
  );

  Logger.log(
    'RESULT: ALL SECURITY TESTS PASSED'
  );

}

// CDN tests use a synthetic hostname; no network or spreadsheet writes.
function testCoachImages() {
  var hosts = ['cdn.example.com'];
  coachValidateImageUrl_('https://cdn.example.com/cdn_images_for90s/photo.webp', hosts);
  testCoachAssert_(true, 'HTTPS allowlist');
  ['http://cdn.example.com/a', 'https://cdn.example.com.evil.test/a',
   'https://cdn.example.com@evil.test/a', 'data:image/png;base64,AAAA',
   'https://cdn.example.com:443/a',
   'https://cdn.example.com/other/a.png',
   'https://cdn.example.com/cdn_images_for90s/../a.png',
   'https://cdn.example.com/cdn_images_for90s/%2e%2e/a.png'].forEach(function(url) {
    testCoachReject_(function() { coachValidateImageUrl_(url, hosts); },
      'Unsupported image URL');
  });
  coachValidateImageUrl_('https://thisfor90s.github.io/cdn_images_for90s/portada_coco_front_ppt.png', COACH_IMAGE_HOSTS);
  testCoachAssert_(true, 'Configured GitHub Pages URL');
  coachValidateAttribute_('img', 'width', '75%');
  testCoachReject_(function() { coachValidateAttribute_('img', 'width', '101%'); }, 'Invalid image width');
  testCoachReject_(function() { coachValidateAttribute_('img', 'onerror', 'alert(1)'); }, 'Unsupported HTML attribute');
  testCoachReject_(function() { coachValidateHtml_('<img alt="test">'); }, 'Invalid image structure');
  if (COACH_IMAGE_HOSTS.length) {
    var html = '<p class="ql-align-center"><img src="https://' + COACH_IMAGE_HOSTS[0] + '/cdn_images_for90s/test.webp" width="75%" alt="Test"></p>';
    var result = coachValidateHtml_(html);
    testCoachAssert_(result.wordCount === 0 && result.text === '', 'Image-only article');
    testCoachAssert_(coachValidateHtml_(html + '<p>Hello world</p>').wordCount === 2, 'Mixed content');
  } else {
    Logger.log('[SKIP] Image-only and mixed content: configure CDN hostname first');
  }
  Logger.log('RESULT: IMAGE TESTS COMPLETED');
}

// =====================================================
// TEST - COACH ARTICLE CONTENT TYPES
// =====================================================

function testCoachContentTypes() {

  testCoachAssert_(
    COACH_HEADERS.length === 13 &&
    COACH_HEADERS[12] === 'content_type',
    'Content type schema'
  );

  testCoachAssert_(
    coachValidateContentType_(undefined) === 'rich_text',
    'Legacy article compatibility'
  );

  testCoachAssert_(
    coachValidateContentType_('') === 'rich_text',
    'Empty content type compatibility'
  );

  testCoachAssert_(
    coachValidateContentType_('rich_text') === 'rich_text',
    'Explicit rich text type'
  );

  testCoachAssert_(
    coachValidateContentType_('interactive_html') ===
      'interactive_html',
    'Interactive content type recognized'
  );

  testCoachReject_(function() {

    coachValidateContentType_('unknown_type');

  }, 'Invalid article content type');

  var source =
    '<!DOCTYPE html>\n' +
    '<style>body{color:purple}</style>\n' +
    '<h1>Test</h1>\n' +
    '<script>console.log("Coach");</script>';

  var interactive =
    coachValidateInteractiveHtml_(source);

  testCoachAssert_(
    interactive.html === source,
    'Interactive source preserved exactly'
  );

  testCoachAssert_(
    interactive.text === '' &&
    interactive.wordCount === 0,
    'Interactive metadata'
  );

  testCoachReject_(function() {

    coachValidateInteractiveHtml_('');

  }, 'Article content is required');

  testCoachReject_(function() {

    coachValidateInteractiveHtml_(
      'a'.repeat(46001)
    );

  }, 'HTML content exceeds maximum length');

  testCoachReject_(function() {

    coachValidateInteractiveHtml_('HTML\u0000');

  }, 'Invalid interactive HTML source');

  testCoachReject_(function() {

    coachValidateHtml_(
      '<script>console.log("Test");</script>'
    );

  }, 'Unsupported HTML tag');

  var richText = coachValidateArticle_({

    title: 'Test article',

    topic: 'education',

    content_html: '<p>Test content</p>'

  });

  testCoachAssert_(
    richText.content_type === 'rich_text',
    'Legacy request compatibility'
  );

  var record = {

    title: 'Interactive article',

    topic: 'education',

    content_type: 'interactive_html',

    content_html: source

  };

  if (COACH_INTERACTIVE_ENABLED) {

    var article = coachValidateArticle_(record);

    testCoachAssert_(
      article.content_html === source &&
      article.content_type === 'interactive_html',
      'Interactive article accepted'
    );

  } else {

    testCoachReject_(function() {

      coachValidateArticle_(record);

    }, 'Interactive HTML is currently disabled');

  }

  Logger.log(
    'RESULT: CONTENT TYPE TESTS PASSED'
  );

}
