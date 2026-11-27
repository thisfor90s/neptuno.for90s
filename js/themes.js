
/* NEPTUNO FZ - Dynamic Theme Engine V1.0 */

const NEPTUNO_DEFAULT_THEME = 'petrol';

const NEPTUNO_THEME_STORAGE_KEY = 'neptuno_financial_theme';

const NEPTUNO_THEME_GROUPS = Object.freeze({
  financial: 'petrol',
  mySpace: 'violet'
});

const NEPTUNO_VIEW_THEMES = Object.freeze({
  flash: 'financial',
  lista: 'financial',
  tesoreria: 'financial',
  dashboard: 'financial',
  proyeccion: 'financial',
  hiden: 'mySpace',
  coach: 'mySpace',
  mySpace: 'mySpace'
});


// =====================================================
// THEME CATALOG
// =====================================================

const NEPTUNO_THEMES = Object.freeze(Object.fromEntries([

  ['petrol','Deep Petrol','#164E63','#67E8F9','#0891B2','#155E75','#ECFEFF'],

  ['violet','Royal Violet','#6D28D9','#C4B5FD','#8B5CF6','#5B21B6','#F5F3FF'],

  ['ocean','Ocean Blue','#013362','#87D8C2','#56AED9','#024A85','#EAF2FA'],

  ['obsidian','Obsidian','#18181B','#D4D4D8','#71717A','#3F3F46','#F4F4F5'],

  ['burgundy','Burgundy Wine','#701A35','#FDA4AF','#BE4565','#881337','#FFF1F2'],

  ['copper','Copper Bronze','#78350F','#FCD34D','#B77935','#92400E','#FFFBEB'],

  ['emerald','Emerald','#065F46','#6EE7B7','#10B981','#047857','#ECFDF5'],

  ['olive','Olive Heritage','#414D24','#D9E5A6','#879B48','#303B19','#F4F6E9'],

  ['terracotta','Terracotta','#9A3412','#FDBA74','#EA580C','#7C2D12','#FFF7ED'],

  ['cobalt','Electric Cobalt','#1D4ED8','#93C5FD','#3B82F6','#1E40AF','#EFF6FF'],

  ['plum','Imperial Plum','#581C87','#E9D5FF','#A855F7','#6B21A8','#FAF5FF'],

  ['gold','Black & Gold','#242424','#D4AF37','#B99746','#3D3D3D','#FAF6E9'],

  ['teal','Turquoise','#115E59','#99F6E4','#14B8A6','#134E4A','#F0FDFA'],

  ['indigo','Indigo Night','#312E81','#A5B4FC','#6366F1','#3730A3','#EEF2FF']

].map(([id,name,primary,accent,secondary,hover,light]) => [
  id,
  Object.freeze({
    id,
    name,
    primary,
    accent,
    secondary,
    hover,
    light,
    onPrimary: '#FFFFFF'
  })
])));


const NeptunoTheme = (() => {

  const owns = (obj, key) =>
    Object.prototype.hasOwnProperty.call(obj, key);

  const valid = id =>
    typeof id === 'string' &&
    owns(NEPTUNO_THEMES, id);

  let preference = NEPTUNO_DEFAULT_THEME;

  try {

    const saved = window.localStorage.getItem(
      NEPTUNO_THEME_STORAGE_KEY
    );

    if (valid(saved)) preference = saved;

  } catch (_) {
    /* Storage may be unavailable. */
  }

  const getFinancialTheme = () => preference;

  function setFinancialTheme(id) {

    if (!valid(id)) {
      return {
        accepted: false,
        persisted: false
      };
    }

    preference = id;

    try {

      window.localStorage.setItem(
        NEPTUNO_THEME_STORAGE_KEY,
        id
      );

      return {
        accepted: true,
        persisted: true
      };

    } catch (_) {

      return {
        accepted: true,
        persisted: false
      };

    }

  }

  function resolveTheme(view, authenticated = true) {

    const group =
      authenticated &&
      owns(NEPTUNO_VIEW_THEMES, view)

        ? NEPTUNO_VIEW_THEMES[view]
        : 'financial';

    const id = group === 'financial'
      ? preference
      : NEPTUNO_THEME_GROUPS[group];

    return NEPTUNO_THEMES[
      valid(id) ? id : NEPTUNO_DEFAULT_THEME
    ];

  }

  function applyTheme(view, authenticated = true) {

    const theme = resolveTheme(
      view,
      authenticated
    );

    const root = document.documentElement;

    const roles = {
      primary: 'primary',
      accent: 'accent',
      secondary: 'secondary',
      hover: 'hover',
      light: 'light',
      'on-primary': 'onPrimary'
    };

    Object.entries(roles).forEach(([role, key]) => {

      const hex = theme[key];

      const rgb = [1, 3, 5]
        .map(i => parseInt(hex.slice(i, i + 2), 16))
        .join(' ');

      root.style.setProperty(
        '--neptuno-' + role,
        hex
      );

      root.style.setProperty(
        '--neptuno-' + role + '-rgb',
        rgb
      );

    });

    root.setAttribute(
      'data-neptuno-theme',
      theme.id
    );

    return theme.id;

  }

  return Object.freeze({

    getFinancialTheme,

    setFinancialTheme,

    resolveTheme,

    applyTheme,

    getThemeCatalog: () =>
      Object.values(NEPTUNO_THEMES)

  });

})();


const ThemeMixin = {

  data() {

    return {

      themeCatalog:
        NeptunoTheme.getThemeCatalog(),

      financialThemeId:
        NeptunoTheme.getFinancialTheme(),

      themeSelectorOpen: false,

      themeStorageWarning: false

    };

  },

  created() {

    this.themeSync();

  },

  watch: {

    activeView() {

      this.themeSelectorOpen = false;

      this.themeSync();

    },

    isAuthenticated() {

      this.themeSelectorOpen = false;

      this.themeSync();

    }

  },

  methods: {

    themeSync() {

      NeptunoTheme.applyTheme(
        this.activeView,
        !!this.isAuthenticated
      );

    },

    themeToggleSelector() {

      this.themeSelectorOpen =
        !this.themeSelectorOpen;

    },

    themeCloseSelector() {

      this.themeSelectorOpen = false;

    },

    themeSelect(id) {

      const result =
        NeptunoTheme.setFinancialTheme(id);

      if (!result.accepted) return;

      this.financialThemeId =
        NeptunoTheme.getFinancialTheme();

      this.themeStorageWarning =
        !result.persisted;

      this.themeSync();

      this.themeCloseSelector();

    }

  }

};

// Apply the financial preference before Vue mounts.

NeptunoTheme.applyTheme(null, false);
