// Latent: native application menu in English and Polish. Items send action ids to the window; single keys are shown but handled by the page.
import {Menu, app} from 'electron';

const L = {
  en: {
    app: 'Latent', about: 'About Latent', prefs: 'Settings…', updates: 'Check for Updates…', hide: 'Hide Latent', hideOthers: 'Hide Others', showAll: 'Show All', quit: 'Quit Latent',
    file: 'File', import: 'Import Photos and Videos…', export: 'Export…', exportPrev: 'Export with Previous', reveal: 'Show in Finder', revealWin: 'Show in Explorer',
    importPresets: 'Import Develop Presets…', openCatalogFolder: 'Show Catalog Folder', close: 'Close Window',
    edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select All', selectNone: 'Select None', selectFlagged: 'Select Flagged Photos', invert: 'Invert Selection',
    library: 'Library', newCollection: 'New Collection…', newSmart: 'New Smart Collection…', find: 'Find', filterBar: 'Show Filter Bar', enableFilters: 'Enable Filters',
    syncFolder: 'Synchronize Folder…', findMissing: 'Find Missing Photos', rebuildPreviews: 'Build Standard Previews', quickCollection: 'Add to Quick Collection',
    photo: 'Photo', rotL: 'Rotate Left (CCW)', rotR: 'Rotate Right (CW)', flipH: 'Flip Horizontal', vcopy: 'Create Virtual Copy', setFlag: 'Set Flag', pick: 'Flagged', unflag: 'Unflagged', reject: 'Rejected',
    setRating: 'Set Rating', none: 'None', setLabel: 'Set Color Label', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', purple: 'Purple',
    remove: 'Remove Photo from Catalog', trash: 'Move Photo to Trash',
    develop: 'Develop', autoTone: 'Auto Tone', autoWB: 'Auto White Balance', copySettings: 'Copy Settings…', pasteSettings: 'Paste Settings', pastePrev: 'Paste Settings from Previous',
    sync: 'Sync Settings…', resetAll: 'Reset All Settings', newSnapshot: 'New Snapshot…', newPreset: 'New Preset…', bw: 'Convert to Black & White', crop: 'Crop Tool', wb: 'White Balance Selector',
    view: 'View', grid: 'Grid', loupe: 'Loupe', compare: 'Compare', survey: 'Survey', toDevelop: 'Develop', beforeAfter: 'Before / After', split: 'Before / After Split',
    clipping: 'Show Clipping', lightsOut: 'Lights Out', panels: 'Hide Side Panels', allPanels: 'Hide All Panels', zoomIn: 'Zoom In', zoomOut: 'Zoom Out', zoomToggle: 'Toggle Zoom (Fit / 1:1)',
    info: 'Cycle Info Overlay', fullscreen: 'Full Screen', theme: 'Theme',
    window: 'Window', minimize: 'Minimize', zoom: 'Zoom', front: 'Bring All to Front', modLib: 'Library', modDev: 'Develop',
    help: 'Help', shortcuts: 'Keyboard Shortcuts', guide: 'Quick Guide', site: 'Latent Website',
  },
  pl: {
    app: 'Latent', about: 'O programie Latent', prefs: 'Ustawienia…', updates: 'Sprawdź aktualizacje…', hide: 'Ukryj Latent', hideOthers: 'Ukryj pozostałe', showAll: 'Pokaż wszystko', quit: 'Zakończ Latent',
    file: 'Plik', import: 'Importuj zdjęcia…', export: 'Eksportuj…', exportPrev: 'Eksportuj jak poprzednio', reveal: 'Pokaż w Finderze', revealWin: 'Pokaż w Eksploratorze',
    importPresets: 'Importuj presety…', openCatalogFolder: 'Pokaż folder katalogu', close: 'Zamknij okno',
    edit: 'Edycja', undo: 'Cofnij', redo: 'Ponów', cut: 'Wytnij', copy: 'Kopiuj', paste: 'Wklej', selectAll: 'Zaznacz wszystko', selectNone: 'Odznacz wszystko', selectFlagged: 'Zaznacz oflagowane', invert: 'Odwróć zaznaczenie',
    library: 'Biblioteka', newCollection: 'Nowa kolekcja…', newSmart: 'Nowa kolekcja inteligentna…', find: 'Szukaj', filterBar: 'Pokaż pasek filtrów', enableFilters: 'Włącz filtry',
    syncFolder: 'Synchronizuj folder…', findMissing: 'Znajdź brakujące zdjęcia', rebuildPreviews: 'Zbuduj podglądy', quickCollection: 'Dodaj do szybkiej kolekcji',
    photo: 'Zdjęcie', rotL: 'Obróć w lewo', rotR: 'Obróć w prawo', flipH: 'Odbij poziomo', vcopy: 'Utwórz kopię wirtualną', setFlag: 'Flaga', pick: 'Wybrane', unflag: 'Bez flagi', reject: 'Odrzucone',
    setRating: 'Ocena', none: 'Brak', setLabel: 'Etykieta koloru', red: 'Czerwona', yellow: 'Żółta', green: 'Zielona', blue: 'Niebieska', purple: 'Fioletowa',
    remove: 'Usuń zdjęcie z katalogu', trash: 'Przenieś zdjęcie do kosza',
    develop: 'Wywołanie', autoTone: 'Automatyczny ton', autoWB: 'Automatyczny balans bieli', copySettings: 'Kopiuj ustawienia…', pasteSettings: 'Wklej ustawienia', pastePrev: 'Wklej z poprzedniego',
    sync: 'Synchronizuj ustawienia…', resetAll: 'Resetuj wszystkie ustawienia', newSnapshot: 'Nowa migawka…', newPreset: 'Nowy preset…', bw: 'Konwertuj na czarno-białe', crop: 'Kadrowanie', wb: 'Pipeta balansu bieli',
    view: 'Widok', grid: 'Siatka', loupe: 'Lupa', compare: 'Porównaj', survey: 'Przegląd', toDevelop: 'Wywołanie', beforeAfter: 'Przed / po', split: 'Przed / po (podział)',
    clipping: 'Pokaż przepalenia', lightsOut: 'Wygaś światła', panels: 'Ukryj panele boczne', allPanels: 'Ukryj wszystkie panele', zoomIn: 'Powiększ', zoomOut: 'Pomniejsz', zoomToggle: 'Przełącz zoom (cały / 1:1)',
    info: 'Zmień nakładkę informacji', fullscreen: 'Pełny ekran', theme: 'Motyw',
    window: 'Okno', minimize: 'Minimalizuj', zoom: 'Powiększ okno', front: 'Wszystkie na wierzch', modLib: 'Biblioteka', modDev: 'Wywołanie',
    help: 'Pomoc', shortcuts: 'Skróty klawiszowe', guide: 'Krótka instrukcja', site: 'Strona Latent',
  },
};

export function menuStrings(lang) {return L[lang] || L.en;}

export function buildMenu({lang = 'en', send, isMac = process.platform === 'darwin', state = {}}) {
  const t = L[lang] || L.en;
  const item = (label, action, accel, extra = {}) => ({label, accelerator: accel, registerAccelerator: !accel || /CmdOrCtrl|Alt|Shift/.test(accel), click: () => send(action), ...extra});
  const key = (label, action, k) => isMac ? {label, click: () => send(action)} : {label, accelerator: k, registerAccelerator: false, click: () => send(action)};
  const radio = (label, action, checked) => ({label, type: 'radio', checked, click: () => send(action)});
  const reveal = isMac ? t.reveal : t.revealWin;
  const template = [];
  if (isMac) template.push({label: t.app, submenu: [
    item(t.about, 'about'), {type: 'separator'}, item(t.prefs, 'prefs', 'CmdOrCtrl+,'), item(t.updates, 'checkUpdates'), {type: 'separator'},
    {role: 'hide', label: t.hide}, {role: 'hideOthers', label: t.hideOthers}, {role: 'unhide', label: t.showAll}, {type: 'separator'}, {role: 'quit', label: t.quit},
  ]});
  template.push({label: t.file, submenu: [
    item(t.import, 'import', 'Shift+CmdOrCtrl+I'), {type: 'separator'},
    item(t.export, 'export', 'Shift+CmdOrCtrl+E'), item(t.exportPrev, 'exportPrevious', 'Alt+Shift+CmdOrCtrl+E'), {type: 'separator'},
    item(reveal, 'reveal', 'CmdOrCtrl+R'), item(t.importPresets, 'importPresets'), item(t.openCatalogFolder, 'openCatalogFolder'),
    ...(isMac ? [{type: 'separator'}, {role: 'close', label: t.close}] : [{type: 'separator'}, item(t.prefs, 'prefs', 'CmdOrCtrl+,'), item(t.updates, 'checkUpdates'), {type: 'separator'}, {role: 'quit', label: t.quit}]),
  ]});
  template.push({label: t.edit, submenu: [
    item(t.undo, 'undo', 'CmdOrCtrl+Z'), item(t.redo, 'redo', 'Shift+CmdOrCtrl+Z'), {type: 'separator'},
    {role: 'cut', label: t.cut}, {role: 'copy', label: t.copy}, {role: 'paste', label: t.paste}, {type: 'separator'},
    item(t.selectAll, 'selectAll', 'CmdOrCtrl+A'), item(t.selectNone, 'selectNone', 'CmdOrCtrl+D'), item(t.selectFlagged, 'selectFlagged', 'CmdOrCtrl+Alt+A'), item(t.invert, 'invertSelection'),
  ]});
  template.push({label: t.library, submenu: [
    item(t.newCollection, 'newCollection', 'CmdOrCtrl+N'), item(t.newSmart, 'newSmartCollection'), {type: 'separator'},
    item(t.find, 'find', 'CmdOrCtrl+F'), key(t.filterBar, 'filterBar', '\\'), item(t.enableFilters, 'toggleFilters', 'CmdOrCtrl+L'), {type: 'separator'},
    key(t.quickCollection, 'quickCollection', 'B'), item(t.syncFolder, 'syncFolder'), item(t.findMissing, 'findMissing'), item(t.rebuildPreviews, 'rebuildPreviews'),
  ]});
  template.push({label: t.photo, submenu: [
    item(t.rotL, 'rotateLeft', 'CmdOrCtrl+['), item(t.rotR, 'rotateRight', 'CmdOrCtrl+]'), item(t.flipH, 'flipH'), {type: 'separator'},
    item(t.vcopy, 'virtualCopy', "CmdOrCtrl+'"), {type: 'separator'},
    {label: t.setFlag, submenu: [key(t.pick, 'flag:1', 'P'), key(t.unflag, 'flag:0', 'U'), key(t.reject, 'flag:-1', 'X')]},
    {label: t.setRating, submenu: [key(t.none, 'rating:0', '0'), ...[1, 2, 3, 4, 5].map(n => key('★'.repeat(n), 'rating:' + n, String(n)))]},
    {label: t.setLabel, submenu: [key(t.red, 'label:Red', '6'), key(t.yellow, 'label:Yellow', '7'), key(t.green, 'label:Green', '8'), key(t.blue, 'label:Blue', '9'), item(t.purple, 'label:Purple'), {type: 'separator'}, item(t.none, 'label:')]},
    {type: 'separator'}, key(t.remove, 'remove', 'Backspace'), key(t.trash, 'trash', 'Alt+Backspace'),
  ]});
  template.push({label: t.develop, submenu: [
    item(t.autoTone, 'autoTone', 'CmdOrCtrl+U'), item(t.autoWB, 'autoWB', 'Shift+CmdOrCtrl+U'), key(t.bw, 'bw', 'V'), {type: 'separator'},
    item(t.copySettings, 'copySettings', 'Shift+CmdOrCtrl+C'), item(t.pasteSettings, 'pasteSettings', 'Shift+CmdOrCtrl+V'), item(t.pastePrev, 'pastePrevious', 'Alt+CmdOrCtrl+V'),
    item(t.sync, 'syncSettings', 'Shift+CmdOrCtrl+S'), {type: 'separator'},
    item(t.newSnapshot, 'newSnapshot', 'Shift+CmdOrCtrl+N'), item(t.newPreset, 'newPreset', 'Alt+Shift+CmdOrCtrl+N'), {type: 'separator'},
    key(t.crop, 'crop', 'R'), key(t.wb, 'wbPicker', 'W'), {type: 'separator'}, item(t.resetAll, 'reset', 'Shift+CmdOrCtrl+R'),
  ]});
  template.push({label: t.view, submenu: [
    key(t.grid, 'grid', 'G'), key(t.loupe, 'loupe', 'E'), key(t.compare, 'compare', 'C'), key(t.survey, 'survey', 'N'), key(t.toDevelop, 'develop', 'D'), {type: 'separator'},
    key(t.beforeAfter, 'before', '\\'), key(t.split, 'split', 'Y'), key(t.clipping, 'clipping', 'J'), key(t.info, 'info', 'I'), {type: 'separator'},
    item(t.zoomIn, 'zoomIn', 'CmdOrCtrl+='), item(t.zoomOut, 'zoomOut', 'CmdOrCtrl+-'), key(t.zoomToggle, 'zoomToggle', 'Z'), {type: 'separator'},
    key(t.lightsOut, 'lightsOut', 'L'), key(t.panels, 'togglePanels', 'Tab'), key(t.allPanels, 'toggleAllPanels', 'Shift+Tab'), key(t.fullscreen, 'fullscreen', 'F'), {type: 'separator'},
    {label: t.theme, submenu: [radio('Classic', 'theme:A', state.theme === 'A'), radio('Graphite', 'theme:B', state.theme === 'B'), radio('Console', 'theme:C', state.theme === 'C'), radio('Studio', 'theme:D', state.theme === 'D')]},
  ]});
  template.push({label: t.window, submenu: [
    {role: 'minimize', label: t.minimize}, ...(isMac ? [{role: 'zoom', label: t.zoom}] : []), {type: 'separator'},
    item(t.modLib, 'library', 'Alt+CmdOrCtrl+1'), item(t.modDev, 'develop', 'Alt+CmdOrCtrl+2'),
    ...(isMac ? [{type: 'separator'}, {role: 'front', label: t.front}] : []),
    ...(app.isPackaged ? [] : [{type: 'separator'}, {role: 'toggleDevTools'}, {role: 'reload'}]),
  ]});
  template.push({label: t.help, role: isMac ? 'help' : undefined, submenu: [
    item(t.shortcuts, 'shortcuts', 'CmdOrCtrl+/'), item(t.guide, 'guide'), item(t.site, 'site'), ...(isMac ? [] : [{type: 'separator'}, item(t.about, 'about')]),
  ]});
  return Menu.buildFromTemplate(template);
}
