import type { SupportedLocaleId } from '../types/editor';
import { en } from './en';

export interface UiStrings {
  localeName: string;
  menus: {
    file: string;
    edit: string;
    selection: string;
    view: string;
    go: string;
    run: string;
    terminal: string;
    help: string;
  };
  drawers: {
    explorerTitle: string;
    searchTitle: string;
    gitTitle: string;
    pluginsTitle: string;
    themeTitle: string;
    historyTitle: string;
    settingsTitle: string;
    problemsTitle: string;
    languagesTitle: string;
    referencesTitle: string;
  };
  status: {
    localOnly: string;
    saved: string;
    unsaved: string;
    error: string;
    errors: string;
    warn: string;
    warns: string;
  };
  actions: {
    quickOpen: string;
    newFile: string;
    save: string;
    monolith: string;
  };
}

export const SUPPORTED_LOCALES: Array<{ id: SupportedLocaleId; label: string; native: string }> = [
  { id: 'en', label: 'English', native: 'English' },
  { id: 'es', label: 'Spanish', native: 'Español' },
  { id: 'fr', label: 'French', native: 'Français' },
  { id: 'de', label: 'German', native: 'Deutsch' },
  { id: 'ja', label: 'Japanese', native: '日本語' },
  { id: 'zh-CN', label: 'Chinese (Simplified)', native: '简体中文' },
];

export const LOCALE_STRINGS: Record<SupportedLocaleId, UiStrings> = {
  en: {
    localeName: 'English',
    menus: {
      file: 'File',
      edit: 'Edit',
      selection: 'Selection',
      view: 'View',
      go: 'Go',
      run: 'Run',
      terminal: 'Terminal',
      help: 'Help',
    },
    drawers: {
      explorerTitle: en.drawers.explorerTitle,
      searchTitle: en.drawers.searchTitle,
      gitTitle: en.drawers.gitTitle,
      pluginsTitle: 'Extensions (WASM & Open VSX)',
      themeTitle: en.drawers.themeTitle,
      historyTitle: en.drawers.historyTitle,
      settingsTitle: 'Settings, Keybindings & Sync',
      problemsTitle: en.drawers.problemsTitle,
      languagesTitle: en.drawers.languagesTitle,
      referencesTitle: en.drawers.referencesTitle,
    },
    status: {
      localOnly: 'Local',
      saved: 'Saved locally',
      unsaved: 'Unsaved',
      error: 'Error',
      errors: 'Errors',
      warn: 'Warn',
      warns: 'Warns',
    },
    actions: {
      quickOpen: 'Go to File...',
      newFile: 'New File',
      save: 'Save',
      monolith: 'Monolith',
    },
  },
  es: {
    localeName: 'Español',
    menus: {
      file: 'Archivo',
      edit: 'Editar',
      selection: 'Selección',
      view: 'Ver',
      go: 'Ir',
      run: 'Ejecutar',
      terminal: 'Terminal',
      help: 'Ayuda',
    },
    drawers: {
      explorerTitle: 'Archivos del Espacio',
      searchTitle: 'Buscar en Espacio',
      gitTitle: 'Control de Código (Git)',
      pluginsTitle: 'Extensiones (WASM y Open VSX)',
      themeTitle: 'Editor de Tema Monocromo',
      historyTitle: 'Historial Local',
      settingsTitle: 'Configuración, Atajos y Sync',
      problemsTitle: 'Diagnósticos',
      languagesTitle: 'Lenguajes, Gramáticas y LSP',
      referencesTitle: 'Referencias de Símbolo',
    },
    status: {
      localOnly: 'Local',
      saved: 'Guardado local',
      unsaved: 'Sin guardar',
      error: 'Error',
      errors: 'Errores',
      warn: 'Aviso',
      warns: 'Avisos',
    },
    actions: {
      quickOpen: 'Ir al archivo...',
      newFile: 'Nuevo archivo',
      save: 'Guardar',
      monolith: 'Monolito',
    },
  },
  fr: {
    localeName: 'Français',
    menus: {
      file: 'Fichier',
      edit: 'Édition',
      selection: 'Sélection',
      view: 'Affichage',
      go: 'Aller',
      run: 'Exécuter',
      terminal: 'Terminal',
      help: 'Aide',
    },
    drawers: {
      explorerTitle: 'Explorateur Local',
      searchTitle: 'Recherche Globale',
      gitTitle: 'Contrôle de Source (Git)',
      pluginsTitle: 'Extensions (WASM & Open VSX)',
      themeTitle: 'Éditeur de Thème Monochrome',
      historyTitle: 'Historique Local',
      settingsTitle: 'Paramètres, Raccourcis & Sync',
      problemsTitle: 'Problèmes',
      languagesTitle: 'Langages, Grammaires & LSP',
      referencesTitle: 'Références',
    },
    status: {
      localOnly: 'Local',
      saved: 'Enregistré',
      unsaved: 'Modifié',
      error: 'Erreur',
      errors: 'Erreurs',
      warn: 'Avert.',
      warns: 'Averts.',
    },
    actions: {
      quickOpen: 'Aller au fichier...',
      newFile: 'Nouveau fichier',
      save: 'Enregistrer',
      monolith: 'Monolithe',
    },
  },
  de: {
    localeName: 'Deutsch',
    menus: {
      file: 'Datei',
      edit: 'Bearbeiten',
      selection: 'Auswahl',
      view: 'Ansicht',
      go: 'Gehe zu',
      run: 'Ausführen',
      terminal: 'Terminal',
      help: 'Hilfe',
    },
    drawers: {
      explorerTitle: 'Workspace-Dateien',
      searchTitle: 'Workspace-Suche',
      gitTitle: 'Quellcodeverwaltung (Git)',
      pluginsTitle: 'Erweiterungen (WASM & Open VSX)',
      themeTitle: 'Monochrom-Theme-Editor',
      historyTitle: 'Lokaler Verlauf',
      settingsTitle: 'Einstellungen, Tastenkürzel & Sync',
      problemsTitle: 'Probleme',
      languagesTitle: 'Sprachen, Grammatiken & LSP',
      referencesTitle: 'Referenzen',
    },
    status: {
      localOnly: 'Lokal',
      saved: 'Lokal gespeichert',
      unsaved: 'Ungespeichert',
      error: 'Fehler',
      errors: 'Fehler',
      warn: 'Warnung',
      warns: 'Warnungen',
    },
    actions: {
      quickOpen: 'Gehe zu Datei...',
      newFile: 'Neue Datei',
      save: 'Speichern',
      monolith: 'Monolith',
    },
  },
  ja: {
    localeName: '日本語',
    menus: {
      file: 'ファイル',
      edit: '編集',
      selection: '選択',
      view: '表示',
      go: '移動',
      run: '実行',
      terminal: 'ターミナル',
      help: 'ヘルプ',
    },
    drawers: {
      explorerTitle: 'エクスプローラー',
      searchTitle: 'ワークスペース検索',
      gitTitle: 'ソース管理 (Git)',
      pluginsTitle: '拡張機能 (WASM / Open VSX)',
      themeTitle: 'モノクロームテーマ',
      historyTitle: 'ローカル履歴',
      settingsTitle: '設定・キーバインド・同期',
      problemsTitle: '問題',
      languagesTitle: '言語・文法・LSP',
      referencesTitle: '参照一覧',
    },
    status: {
      localOnly: 'ローカル',
      saved: '保存済み',
      unsaved: '未保存',
      error: 'エラー',
      errors: 'エラー',
      warn: '警告',
      warns: '警告',
    },
    actions: {
      quickOpen: 'ファイルへ移動...',
      newFile: '新規ファイル',
      save: '保存',
      monolith: 'モノリス',
    },
  },
  'zh-CN': {
    localeName: '简体中文',
    menus: {
      file: '文件',
      edit: '编辑',
      selection: '选择',
      view: '查看',
      go: '转到',
      run: '运行',
      terminal: '终端',
      help: '帮助',
    },
    drawers: {
      explorerTitle: '工作区文件',
      searchTitle: '全局搜索',
      gitTitle: '源代码管理 (Git)',
      pluginsTitle: '扩展 (WASM 与 Open VSX)',
      themeTitle: '单色主题编辑器',
      historyTitle: '本地历史记录',
      settingsTitle: '设置、快捷键与同步',
      problemsTitle: '问题',
      languagesTitle: '语言、语法与 LSP',
      referencesTitle: '符号引用',
    },
    status: {
      localOnly: '本地',
      saved: '已本地保存',
      unsaved: '未保存',
      error: '错误',
      errors: '错误',
      warn: '警告',
      warns: '警告',
    },
    actions: {
      quickOpen: '转到文件...',
      newFile: '新建文件',
      save: '保存',
      monolith: '极简模式',
    },
  },
};

export function getUiStrings(locale: string): UiStrings {
  if (locale in LOCALE_STRINGS) {
    return LOCALE_STRINGS[locale as SupportedLocaleId];
  }
  return LOCALE_STRINGS.en;
}
