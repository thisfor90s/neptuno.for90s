/* =====================================================
 * HIDEN - FRONTEND MODULE V2.3
 * Session & Auto Lock
 * Never log secrets or complete API responses.
 * ===================================================== */

const HIDEN_IDLE_TIMEOUT_SECONDS = 20;
const HIDEN_TOUCH_INTERVAL_MS = 5000;
const HIDEN_COPY_FEEDBACK_MS = 1500;

// DEBUG

const hidenDebug = message => {
  if (
    typeof HIDEN_FRONTEND_DEBUG !== 'undefined' &&
    HIDEN_FRONTEND_DEBUG
  ) {
    console.log('[HIDEN] ' + message);
  }
};

// CRYPTOGRAPHIC HELPERS

const hidenHex = bytes =>
  Array.from(bytes, b =>
    b.toString(16).padStart(2, '0')
  ).join('');

const hidenBytes = hex =>
  Uint8Array.from(
    hex.match(/../g),
    x => parseInt(x, 16)
  );

const hidenB64 = bytes =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const hidenUnb64 = s =>
  Uint8Array.from(
    atob(
      s.replace(/-/g, '+').replace(/_/g, '/') +
      '='.repeat((4 - s.length % 4) % 4)
    ),
    c => c.charCodeAt(0)
  );

const hidenEmpty = () => ({
  merchant: '',
  username: '',
  web_password: '',
  atm_password: '',
  email: ''
});

// AUTHENTICATION PROOF

async function hidenProof(pin, config) {

  if (
    !/^[A-Za-z0-9]{6}$/.test(pin) ||
    config.version !== 2 ||
    config.iterations !== 600000 ||
    !/^[a-f0-9]{32}$/.test(config.salt)
  ) {
    throw Error('Invalid PIN or configuration');
  }

  const enc = new TextEncoder();
  const suffix = enc.encode(':hiden-auth-v1');
  const salt = new Uint8Array(16 + suffix.length);

  salt.set(hidenBytes(config.salt));
  salt.set(suffix, 16);

  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: config.iterations,
      hash: 'SHA-256'
    },
    key,
    256
  );

  return hidenHex(new Uint8Array(bits));
}

// AES-256-GCM

async function hidenCrypt(value, keyHex, decrypt = false) {

  if (!value) return '';

  if (!/^[a-f0-9]{64}$/.test(keyHex)) {
    throw Error('Invalid encryption key');
  }

  const key = await crypto.subtle.importKey(
    'raw',
    hidenBytes(keyHex),
    'AES-GCM',
    false,
    [decrypt ? 'decrypt' : 'encrypt']
  );

  if (decrypt) {

    const p = value.split('.');

    if (p.length !== 3 || p[0] !== 'v1') {
      throw Error('Invalid envelope');
    }

    const result = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: hidenUnb64(p[1])
      },
      key,
      hidenUnb64(p[2])
    );

    return new TextDecoder(
      'utf-8',
      { fatal: true }
    ).decode(result);
  }

  const iv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const result = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv
    },
    key,
    new TextEncoder().encode(value)
  );

  return 'v1.' +
    hidenB64(iv) +
    '.' +
    hidenB64(new Uint8Array(result));
}

// =====================================================
// VUE MIXIN
// =====================================================

const HidenMixin = {

  data() {

    return {

      mySpaceOpen: false,

      hidenRows: [],
      hidenSearch: '',
      hidenShowArchived: false,

      hidenToken: '',
      hidenBusy: false,

      hidenError: '',
      hidenNotice: '',

      hidenPrompt: '',
      hidenPin: '',
      hidenTarget: null,

      hidenVisible: null,
      hidenCopiedId: null,
      hidenCopyTimer: null,

      hidenForm: null,
      hidenFormVisible: false,

      hidenKey: '',
      hidenId: '',
      hidenExpected: '',

      hidenTimer: null,
      hidenSessionTimer: null,

      hidenEpoch: 0,
      hidenPending: null,

      // SESSION & AUTO LOCK

      hidenIdleTimer: null,
      hidenHeartbeat: null,

      hidenLastActivity: 0,
      hidenLastTouch: 0,
      hidenSentActivity: 0,

      hidenAbsoluteDeadline: 0,
      hidenTouchBusy: false

    };
  },

  // ===================================================
  // LIFECYCLE
  // ===================================================

  beforeDestroy() {

    this.hidenReset();
    clearTimeout(this.hidenCopyTimer);

    this.hidenCopyTimer = null;
    this.hidenCopiedId = null;

},

  // WATCHERS

  watch: {

    activeView(next, previous) {

      if (
        previous === 'hiden' &&
        next !== 'hiden'
      ) {

        hidenDebug('Leaving Hiden');

        this.hidenReset();
      }
    }
  },

  // COMPUTED

  computed: {

    hidenArchivedCount() {

      return this.hidenRows.filter(
        r => r.archived === true
      ).length;
    },

    hidenFiltered() {

      const q = this.hidenSearch
        .toLowerCase()
        .trim();

      return this.hidenRows.filter(r =>

        (r.archived === true) ===
          this.hidenShowArchived &&

        [
          r.merchant,
          r.username,
          r.email
        ].some(v =>
          String(v || '')
            .toLowerCase()
            .includes(q)
        )
      );
    }
  },

  // ===================================================
  // METHODS
  // ===================================================

  methods: {

    // API CONNECTION

    async hidenCall(action, payload = {}) {

      const start = performance.now();

      hidenDebug('START ' + action);

      try {

        const r = await apiPost(action, payload);

        if (!r || !r.success) {

          hidenDebug(
            'Backend rejected operation: ' + action
          );

          throw Error('Request rejected');
        }

        hidenDebug('SUCCESS ' + action);

        return r.data;

      } catch (error) {

        hidenDebug('FAIL ' + action);

        throw Error(
          'Hiden request failed. Check backend logs.'
        );

      } finally {

        hidenDebug(
          'END ' + action + ' | ' +
          Math.round(performance.now() - start) +
          ' ms'
        );
      }
    },

    // NAVIGATION

    hidenToggleMenu() {

      if (
        this.isDesktopView &&
        !this.isSidebarOpen
      ) {
        this.isSidebarOpen = true;
      }

      this.mySpaceOpen = !this.mySpaceOpen;
    },

    openHiden() {

      this.activeView = 'hiden';
      this.mySpaceOpen = true;
      this.showSidebar = false;

      hidenDebug('Opening Hiden');

      if (!this.hidenToken) {

        hidenDebug('Authentication required');

        this.hidenAsk('list');
      }
    },

    openCoach() {

      this.activeView = 'coach';
      this.mySpaceOpen = true;
      this.showSidebar = false;
    },

    // CLEAR SENSITIVE STATE

    hidenHide() {

      clearTimeout(this.hidenTimer);

      this.hidenTimer = null;

      this.hidenVisible = null;
      this.hidenForm = null;

      this.hidenKey = '';
      this.hidenId = '';
      this.hidenExpected = '';

      this.hidenFormVisible = false;

      hidenDebug('Sensitive record state cleared');
    },

    // LOCK VAULT

    hidenReset(revokeSession = true) {

      const token = this.hidenToken;

      this.hidenEpoch++;

      clearTimeout(this.hidenIdleTimer);
      clearInterval(this.hidenHeartbeat);

      this.hidenIdleTimer = null;
      this.hidenHeartbeat = null;

      this.hidenLastActivity = 0;
      this.hidenLastTouch = 0;
      this.hidenSentActivity = 0;
      this.hidenAbsoluteDeadline = 0;

      this.hidenTouchBusy = false;

      this.hidenHide();

      clearTimeout(this.hidenSessionTimer);

      this.hidenSessionTimer = null;

      this.hidenToken = '';
      this.hidenRows = [];
      this.hidenSearch = '';
      this.hidenShowArchived = false;

      this.hidenPin = '';
      this.hidenPrompt = '';
      this.hidenTarget = null;

      this.hidenBusy = false;

      this.hidenError = '';
      this.hidenNotice = '';

      this.hidenPending = null;

      hidenDebug('Vault locked');

      if (token && revokeSession) {

        this.hidenCall(
          'hidenLock',
          { token }
        ).catch(() => {});
      }
    },

    // =================================================
    // SESSION & AUTO LOCK
    // =================================================


    hidenAutoLock() {

      this.hidenReset();

      this.hidenNotice =
        'Vault locked automatically. Unlock to continue.';
    },

    hidenSessionAlive() {

      if (!this.hidenToken) return false;

      const now = Date.now();

      if (
        this.activeView !== 'hiden' ||
        now >= this.hidenAbsoluteDeadline ||
        now - this.hidenLastActivity >=
            HIDEN_IDLE_TIMEOUT_SECONDS * 1000
        ) {

        this.hidenAutoLock();

        return false;
        }

      return true;
    },

    // USER ACTIVITY

    hidenActivity(event) {

      if (
        !event ||
        !event.isTrusted ||
        !this.hidenSessionAlive()
      ) return;

      this.hidenLastActivity = Date.now();

      this.hidenScheduleIdle();
    },

    // IDLE TIMEOUT

    hidenScheduleIdle() {

      clearTimeout(this.hidenIdleTimer);

      const deadline = Math.min(
        this.hidenAbsoluteDeadline,
        this.hidenLastActivity +
          HIDEN_IDLE_TIMEOUT_SECONDS * 1000
      );

      this.hidenIdleTimer = setTimeout(
        () => {

          if (this.hidenSessionAlive()) {
            this.hidenScheduleIdle();
          }

        },
        Math.max(0, deadline - Date.now())
      );
    },

    // BACKEND SESSION RENEWAL

    async hidenHeartbeatTick() {

      if (
        !this.hidenSessionAlive() ||
        this.hidenTouchBusy ||
        this.hidenBusy ||
        this.hidenLastActivity <=
          this.hidenSentActivity ||
        Date.now() - this.hidenLastTouch <
          HIDEN_TOUCH_INTERVAL_MS
      ) return;

      const epoch = this.hidenEpoch;
      const sent = Date.now();
      const activity = this.hidenLastActivity;

      this.hidenTouchBusy = true;

      try {

        const d = await this.hidenCall(
          'hidenTouch',
          {
            token: this.hidenToken
          }
        );

        if (
          epoch !== this.hidenEpoch ||
          !this.hidenSessionAlive()
        ) return;

        if (
          !d ||
          !Number.isFinite(d.expires_in_ms) ||
          d.expires_in_ms <= 0 ||
          !Number.isFinite(d.idle_expires_in_ms) ||
          d.idle_expires_in_ms <= 0
        ) {
          throw Error('Invalid renewal');
        }

        this.hidenAbsoluteDeadline = Math.min(
          this.hidenAbsoluteDeadline,
          sent + d.expires_in_ms
        );

        this.hidenLastTouch = sent;
        this.hidenSentActivity = activity;

        this.hidenScheduleIdle();

      } catch (e) {

        if (epoch === this.hidenEpoch) {
          this.hidenAutoLock();
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenTouchBusy = false;
        }
      }
    },

    // =================================================
    // AUTHENTICATION MODAL
    // =================================================

    hidenAsk(mode) {

      if (
        mode !== 'list' ||
        this.hidenToken ||
        this.hidenBusy ||
        this.hidenPrompt
      ) return;

      this.hidenError = '';
      this.hidenPin = '';
      this.hidenPrompt = 'list';
    },

    hidenCancelPrompt() {

      this.hidenPin = '';
      this.hidenPrompt = '';
      this.hidenTarget = null;
    },

    // INITIAL VAULT AUTHENTICATION

    async hidenUnlock() {

      if (
        this.hidenBusy ||
        this.hidenPrompt !== 'list'
      ) return;

      const epoch = this.hidenEpoch;

      let pin = this.hidenPin;
      let proof = '';
      let token = '';

      this.hidenPin = '';
      this.hidenBusy = true;
      this.hidenError = '';

      try {

        const config = await this.hidenCall(
          'getHidenConfig'
        );

        proof = await hidenProof(pin, config);

        pin = '';

        if (epoch !== this.hidenEpoch) return;

        const sent = Date.now();

        const a = await this.hidenCall(
          'hidenAuthenticate',
          { proof }
        );

        proof = '';

        token = a.token;

        if (epoch !== this.hidenEpoch) {

          if (token) {

            this.hidenCall(
              'hidenLock',
              { token }
            ).catch(() => {});
          }

          return;
        }

        if (
          !/^[a-f0-9]{64}$/.test(token || '') ||
          !Number.isFinite(a.expires_in) ||
          a.expires_in <= 0 ||
          a.idle_expires_in_ms !==
            HIDEN_IDLE_TIMEOUT_SECONDS * 1000
        ) {
          throw Error('Invalid session');
        }

        this.hidenToken = token;

        this.hidenAbsoluteDeadline =
          sent + a.expires_in * 1000;

        this.hidenLastActivity = Date.now();
        this.hidenLastTouch = sent;

        this.hidenSentActivity =
          this.hidenLastActivity;

        this.hidenScheduleIdle();

        this.hidenHeartbeat = setInterval(
          () => this.hidenHeartbeatTick(),
          1000
        );

        const d = await this.hidenCall(
          'getHidenData',
          { token }
        );

        if (
          epoch !== this.hidenEpoch ||
          !this.hidenSessionAlive()
        ) return;

        if (!Array.isArray(d.items)) {
          throw Error('Invalid list');
        }

        this.hidenRows = d.items;

        this.hidenCancelPrompt();

      } catch (e) {

        if (epoch === this.hidenEpoch) {

          if (token) {

            this.hidenReset();

            this.hidenCall(
              'hidenLock',
              { token }
            ).catch(() => {});
          }

          this.hidenError =
            'Unlock failed. Check PIN or session.';
        }

      } finally {

        pin = '';
        proof = '';

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    },

    // =================================================
    // REVEAL RECORD - NO ADDITIONAL PIN
    // =================================================

    async hidenReveal(row) {

      if (
        !this.hidenSessionAlive() ||
        this.hidenBusy ||
        this.hidenPending ||
        this.hidenForm ||
        this.hidenPrompt
      ) return;

      const epoch = this.hidenEpoch;

      this.hidenHide();

      this.hidenBusy = true;
      this.hidenError = '';
      this.hidenNotice = '';

      try {

        const sent = Date.now();

        const d = await this.hidenCall(
          'revealHidenRecord',
          {
            token: this.hidenToken,
            id: row.idx
          }
        );

        if (
          epoch !== this.hidenEpoch ||
          !this.hidenSessionAlive()
        ) return;

        if (
          d.idx !== row.idx ||
          !Number.isFinite(d.expires_in)
        ) {
          throw Error('Invalid reveal');
        }

        const deadline = Math.min(
          this.hidenAbsoluteDeadline,
          sent + d.expires_in * 1000 - 1000
        );

        const web = await hidenCrypt(
          d.web_password,
          d.encryption_key,
          true
        );

        const atm = await hidenCrypt(
          d.atm_password,
          d.encryption_key,
          true
        );

        if (
          epoch !== this.hidenEpoch ||
          !this.hidenSessionAlive()
        ) return;

        if (Date.now() >= deadline) {
          throw Error('Reveal expired');
        }

        this.hidenKey = d.encryption_key;

        this.hidenVisible = {
          idx: row.idx,
          web_password: web,
          atm_password: atm
        };

        this.hidenTimer = setTimeout(
          () => this.hidenHide(),
          deadline - Date.now()
        );

        hidenDebug(
          'Record decrypted successfully'
        );

      } catch (e) {

        if (epoch === this.hidenEpoch) {

          this.hidenHide();

          this.hidenError =
            'Reveal failed. Lock and reopen if needed.';
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    },

    // =================================================
// COPY WEB PASSWORD
// =================================================

async hidenCopyWeb(row) {

  if (
    !this.hidenSessionAlive() ||
    this.hidenBusy ||
    this.hidenPending ||
    this.hidenForm ||
    this.hidenPrompt
  ) return;

  const epoch = this.hidenEpoch;

  this.hidenBusy = true;
  this.hidenError = '';

  clearTimeout(this.hidenCopyTimer);
  this.hidenCopiedId = null;

  hidenDebug('Starting clipboard operation');

  try {

    if (!navigator.clipboard) {
      throw Error('Clipboard unavailable');
    }

    // Retrieve only the requested credential.

    const getPassword = async () => {

      if (
        this.hidenVisible &&
        this.hidenVisible.idx === row.idx
      ) {
        return this.hidenVisible.web_password;
      }

      this.hidenHide();

      const d = await this.hidenCall(
        'revealHidenRecord',
        {
          token: this.hidenToken,
          id: row.idx
        }
      );

      if (
        epoch !== this.hidenEpoch ||
        !this.hidenSessionAlive() ||
        !d ||
        d.idx !== row.idx
      ) {
        throw Error('Invalid copy session');
      }

      const password = await hidenCrypt(
        d.web_password,
        d.encryption_key,
        true
      );

      if (
        epoch !== this.hidenEpoch ||
        !this.hidenSessionAlive()
      ) {
        throw Error('Copy session expired');
      }

      return password;
    };

    // Preserve browser user activation.

    if (
      this.hidenVisible &&
      this.hidenVisible.idx === row.idx
    ) {

      await navigator.clipboard.writeText(
        this.hidenVisible.web_password
      );

    } else {

      if (
        typeof ClipboardItem === 'undefined' ||
        typeof navigator.clipboard.write !== 'function'
      ) {
        throw Error('Direct copy unavailable');
      }

      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': getPassword().then(
            password => new Blob(
              [password],
              { type: 'text/plain' }
            )
          )
        })
      ]);
    }

    if (
      epoch !== this.hidenEpoch ||
      !this.hidenSessionAlive()
    ) return;

    this.hidenCopiedId = row.idx;

    hidenDebug('Web password copied successfully');

    this.hidenCopyTimer = setTimeout(() => {

      if (epoch === this.hidenEpoch) {

        this.hidenCopiedId = null;
        this.hidenCopyTimer = null;

      }

    }, HIDEN_COPY_FEEDBACK_MS);

  } catch (error) {

    if (epoch === this.hidenEpoch) {

      this.hidenError =
        'Copy failed. Reveal the password and try again.';

      hidenDebug('Clipboard operation failed');
    }

  } finally {

    if (epoch === this.hidenEpoch) {
      this.hidenBusy = false;
    }
  }
},

    // =================================================
    // ADD NEW RECORD
    // =================================================

    async hidenAddNew() {

      if (!this.hidenSessionAlive()) return;

      if (this.hidenShowArchived) return;

      if (
        this.hidenBusy ||
        this.hidenPending ||
        this.hidenPrompt ||
        this.hidenForm
      ) return;

      if (!this.hidenToken) {

        hidenDebug(
          'Cannot create record: vault locked'
        );

        this.hidenAsk('list');

        return;
      }

      const epoch = this.hidenEpoch;

      this.hidenHide();

      this.hidenBusy = true;
      this.hidenError = '';
      this.hidenNotice = '';

      hidenDebug('Starting new credential');

      try {

        const id = crypto.randomUUID();

        hidenDebug('New record ID generated');

        hidenDebug(
          'Using existing authorized session'
        );

        const d = await this.hidenCall(
          'hidenPrepareRecord',
          {
            token: this.hidenToken,
            id
          }
        );

        if (epoch !== this.hidenEpoch) return;

        if (
          !d ||
          d.idx !== id ||
          !/^[a-f0-9]{64}$/.test(
            d.encryption_key || ''
          )
        ) {
          throw Error('Invalid prepare response');
        }

        this.hidenId = id;
        this.hidenKey = d.encryption_key;

        this.hidenExpected = '';
        this.hidenForm = hidenEmpty();
        this.hidenFormVisible = false;

        hidenDebug(
          'New credential form opened'
        );

      } catch (error) {

        if (epoch === this.hidenEpoch) {

          this.hidenHide();

          this.hidenError =
            'Could not prepare new credential. Check session or backend logs.';

          hidenDebug(
            'New credential preparation failed'
          );
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    },

    // =================================================
    // EDIT RECORD
    // =================================================

    hidenEdit(row) {

      if (!this.hidenSessionAlive()) return;

      if (
        this.hidenBusy ||
        this.hidenPending ||
        !this.hidenVisible ||
        this.hidenVisible.idx !== row.idx
      ) return;

      this.hidenId = row.idx;
      this.hidenExpected = row.updated_at;

      this.hidenError = '';
      this.hidenNotice = '';

      this.hidenForm = {

        merchant: row.merchant,
        username: row.username,

        web_password:
          this.hidenVisible.web_password,

        atm_password:
          this.hidenVisible.atm_password,

        email: row.email
      };

      this.hidenFormVisible = false;

      hidenDebug('Edit form opened');
    },

    // =================================================
    // SAVE RECORD
    // =================================================

    async hidenSave() {

      if (!this.hidenSessionAlive()) return;

      if (
        this.hidenBusy ||
        this.hidenPending ||
        !this.hidenToken ||
        !this.hidenForm ||
        !this.hidenForm.merchant.trim() ||
        !this.hidenForm.web_password
      ) return;

      const epoch = this.hidenEpoch;

      this.hidenBusy = true;
      this.hidenError = '';
      this.hidenNotice = '';

      try {

        const edit = !!this.hidenExpected;
        const id = this.hidenId;
        const key = this.hidenKey;
        const expected = this.hidenExpected;

        const record = {
          ...this.hidenForm
        };

        hidenDebug(
          edit
            ? 'Starting record update'
            : 'Starting record creation'
        );

        record.web_password = await hidenCrypt(
          record.web_password,
          key
        );

        record.atm_password = await hidenCrypt(
          record.atm_password,
          key
        );

        hidenDebug(
          'Credential encryption completed'
        );

        if (
          epoch !== this.hidenEpoch ||
          this.hidenId !== id
        ) return;

        const action = edit
          ? 'updateHidenRecord'
          : 'saveHidenRecord';

        const payload = {

          token: this.hidenToken,
          id,
          record,

          expected_updated_at: expected
        };

        this.hidenPending = {
          action,
          payload
        };

        await this.hidenCommit(epoch);

      } catch (error) {

        if (epoch === this.hidenEpoch) {

          this.hidenError =
            'Save failed or unconfirmed. Lock and reopen to check before retrying.';

          hidenDebug('Record save unconfirmed');
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    },

    // =================================================
    // ARCHIVE MANAGEMENT
    // =================================================

    hidenToggleArchived() {

      if (!this.hidenSessionAlive()) return;

      if (
        !this.hidenToken ||
        this.hidenBusy ||
        this.hidenPending ||
        this.hidenPrompt ||
        this.hidenForm
      ) return;

      this.hidenHide();

      this.hidenShowArchived =
        !this.hidenShowArchived;

      this.hidenSearch = '';
      this.hidenError = '';
      this.hidenNotice = '';

      hidenDebug('Archive view changed');
    },

    // ARCHIVE / UNARCHIVE RECORD

    async hidenSetArchived(row) {

      if (!this.hidenSessionAlive()) return;

      if (
        !this.hidenToken ||
        this.hidenBusy ||
        this.hidenPending ||
        this.hidenPrompt ||
        this.hidenForm
      ) return;

      const epoch = this.hidenEpoch;

      const archived = row.archived !== true;

      this.hidenHide();

      this.hidenBusy = true;
      this.hidenError = '';
      this.hidenNotice = '';

      this.hidenPending = {

        action: 'setHidenArchived',

        payload: {

          token: this.hidenToken,

          id: row.idx,

          archived,

          expected_updated_at: row.updated_at
        }
      };

      hidenDebug(
        archived
          ? 'Starting archive'
          : 'Starting restore'
      );

      try {

        const d = await this.hidenCall(
          'setHidenArchived',
          this.hidenPending.payload
        );

        if (epoch !== this.hidenEpoch) return;

        // Validate backend confirmation.

        if (
          !d ||
          d.verified !== true ||
          d.archived !== archived ||
          !d.item ||
          d.item.idx !== row.idx ||
          d.item.archived !== archived ||
          d.item.status !== 'h' ||
          typeof d.item.updated_at !== 'string'
        ) {
          throw Error('Unverified archive result');
        }

        // Update local state only after verified write.

        this.hidenRows = this.hidenRows.map(
          r => r.idx === row.idx
            ? d.item
            : r
        );

        this.hidenPending = null;

        this.hidenNotice = archived
          ? 'Record archived'
          : 'Record restored';

        hidenDebug(
          'Archive change verified; session preserved'
        );

      } catch (error) {

        if (epoch === this.hidenEpoch) {

          this.hidenError =
            'Archive change unconfirmed. Lock and reopen to check before retrying.';

          hidenDebug(
            'Archive change unconfirmed'
          );
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    },

    // =================================================
    // VERIFY WRITE RESULT
    // =================================================

    async hidenCommit(epoch) {

      const p = this.hidenPending;

      const d = await this.hidenCall(
        p.action,
        p.payload
      );

      if (epoch !== this.hidenEpoch) return;

      if (!d || d.verified !== true) {
        throw Error('Unverified write');
      }

      if (
        !d.item ||
        d.item.idx !== p.payload.id ||
        d.item.status !== (
          p.action === 'softDeleteHidenRecord'
            ? 'n'
            : 'h'
        )
      ) {
        throw Error('Invalid mutation result');
      }

      this.hidenPending = null;

      hidenDebug('Backend write verified');

      if (p.action === 'saveHidenRecord') {

        this.hidenRows = this.hidenRows
          .filter(r => r.idx !== d.item.idx)
          .concat(d.item);

        this.hidenHide();

        this.hidenNotice = 'Record saved';

        hidenDebug(
          'Credential list updated'
        );

      } else {

        if (
          !d.item ||
          d.item.idx !== p.payload.id
        ) {
          throw Error('Invalid mutation result');
        }

        this.hidenRows =
          p.action === 'softDeleteHidenRecord'

            ? this.hidenRows.filter(
                r => r.idx !== d.item.idx
              )

            : this.hidenRows.map(
                r => r.idx === d.item.idx
                  ? d.item
                  : r
              );

        this.hidenHide();

        this.hidenNotice =
          p.action === 'softDeleteHidenRecord'
            ? 'Record deleted'
            : 'Record updated';
      }
    },

    // =================================================
    // SOFT DELETE
    // =================================================

    async hidenDelete(row) {

      if (!this.hidenSessionAlive()) return;

      if (
        this.hidenBusy ||
        this.hidenPending ||
        !this.hidenVisible ||
        this.hidenVisible.idx !== row.idx
      ) return;

      if (!window.confirm('Delete this record?')) {
        return;
      }

      const epoch = this.hidenEpoch;

      this.hidenBusy = true;
      this.hidenError = '';
      this.hidenNotice = '';

      hidenDebug('Starting soft delete');

      this.hidenPending = {

        action: 'softDeleteHidenRecord',

        payload: {

          token: this.hidenToken,

          id: row.idx,

          expected_updated_at: row.updated_at
        }
      };

      try {

        await this.hidenCommit(epoch);

      } catch (error) {

        if (epoch === this.hidenEpoch) {

          this.hidenError =
            'Delete unconfirmed. Lock and reopen to check.';

          hidenDebug('Soft delete unconfirmed');
        }

      } finally {

        if (epoch === this.hidenEpoch) {
          this.hidenBusy = false;
        }
      }
    }
  }
};