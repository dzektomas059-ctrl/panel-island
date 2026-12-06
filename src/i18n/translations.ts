import type { IslandTabId, SettingsSectionId } from '../types/island';

export type LocaleCode = 'ru' | 'en';

export interface Translations {
  tabs: Record<IslandTabId, string>;
  header: {
    dictate: string;
    wallpapers: string;
    pin: string;
    unpin: string;
    settings: string;
    collapse: string;
  };
  home: {
    noTrack: string;
    noArtist: string;
    switchPlayer: string;
    lyrics: string;
    masterVolume: string;
    appMixer: string;
    actions: {
      region: string;
      fullscreen: string;
      ocr: string;
      qr: string;
      picker: string;
      cleanText: string;
      record: string;
      command: string;
    };
    addShortcut: string;
    shortcutName: string;
    shortcutTarget: string;
    shortcutKind: string;
    save: string;
    cancel: string;
    pickerTitle: string;
    installedTab: string;
    manualTab: string;
    searchApps: string;
    scanningApps: string;
    noAppsFound: string;
    addedBadge: string;
    refreshApps: string;
    done: string;
  };
  clipboard: {
    searchPlaceholder: string;
    clearAll: string;
    all: string;
    text: string;
    images: string;
    files: string;
    pinned: string;
    hint: string;
    empty: string;
    pin: string;
    unpin: string;
    cleanCopy: string;
    showFolder: string;
    makeQr: string;
    pastedToast: string;
  };
  shelf: {
    phone: string;
    connected: string;
    notConnected: string;
    phoneDesc: string;
    connect: string;
    disconnect: string;
    dragAll: string;
    clear: string;
    hint: string;
    empty: string;
    dropPrompt: string;
    fromPhone: string;
    fromPc: string;
  };
  text: {
    placeholder: string;
    tools: string;
    ai: string;
    pullClipboard: string;
    copyResult: string;
    chars: string;
    noSpaces: string;
    words: string;
    lines: string;
    actions: {
      layout: string;
      upper: string;
      lower: string;
      title: string;
      sentence: string;
      translit: string;
      noNewlines: string;
      extraSpaces: string;
      jsonPretty: string;
      jsonMin: string;
      toBase64: string;
      fromBase64: string;
      urlEncode: string;
      qr: string;
    };
    aiActions: {
      translateRuEn: string;
      fixGrammar: string;
      shorten: string;
      formal: string;
      explain: string;
    };
  };
  chat: {
    islandAi: string;
    newChat: string;
    inputPlaceholder: string;
    attach: string;
    dictate: string;
    send: string;
    copy: string;
    retry: string;
    noKeyHint: string;
    openSettings: string;
  };
  note: {
    newFolder: string;
    folderPlaceholder: string;
    remindFromLine: string;
    copyAll: string;
    clear: string;
    pause: string;
    start: string;
    addOneMin: string;
    reset: string;
    until: string;
    total: string;
    min: string;
    reminders: string;
    reminderPlaceholder: string;
    noReminders: string;
    everyDay: string;
    weekdays: string;
  };
  weather: {
    feelsLike: string;
    today: string;
    hours: string;
    week: string;
    now: string;
    wind: string;
    humidity: string;
    pressure: string;
    sun: string;
    precipitation: string;
    uvIndex: string;
    dewPoint: string;
    per24h: string;
    tomorrowTo: string;
    sourceMet: string;
    addCity: string;
    searchCity: string;
    mmHg: string;
    ms: string;
    mm: string;
    rising: string;
    falling: string;
    steady: string;
  };
  controls: {
    wifi: string;
    bluetooth: string;
    darkTheme: string;
    battery: string;
    enabled: string;
    disabled: string;
    onBattery: string;
    charging: string;
    pluggedIn: string;
    cpu: string;
    ram: string;
    gpu: string;
    network: string;
    brightness: string;
    lock: string;
    sleep: string;
    restart: string;
    shutdown: string;
    confirmTwice: string;
    wallpapers: string;
    wallpapersDesc: string;
  };
  settings: {
    version: string;
    autoSaved: string;
    exitIsland: string;
    collapsedPreview: string;
    sections: Record<SettingsSectionId, string>;
    language: string;
    languageHint: string;
    asWindows: string;
    autoStart: string;
    autoStartDesc: string;
    hideFullscreen: string;
    hideFullscreenDesc: string;
    peekFullscreen: string;
    peekFullscreenDesc: string;
    showCaptures: string;
    showCapturesDesc: string;
    gpuAccel: string;
    gpuAccelDesc: string;
    gpuRestartNotice: string;
    autoHide: string;
    autoHideDesc: string;
    throughMode: string;
    throughModeDesc: string;
    notchMode: string;
    notchModeDesc: string;
    showSeconds: string;
    showSecondsDesc: string;
    loadingSettings: string;
    themeLabel: string;
    themeSystem: string;
    themeDark: string;
    themeLight: string;
    scale: string;
    checkUpdates: string;
    autostartCardTitle: string;
    autostartCardDesc: string;
    autostartStatusOn: string;
    autostartStatusOff: string;
    autostartOpenTab: string;
    autostartBehaviorTitle: string;
    autostartSilentNote: string;
  };
  command: {
    placeholder: string;
    askAi: string;
    searchWeb: string;
    calcResult: string;
    noResults: string;
    changeWallpaper: string;
  };
  wallpaper: {
    searchPlaceholder: string;
    filterAll: string;
    filterPicture: string;
    filterLive: string;
    shuffle: string;
    pickFolder: string;
    syncAccent: string;
    allMonitors: string;
    monitorLabel: string;
    apply: string;
    applying: string;
    applied: string;
    appliedToast: string;
    liveTag: string;
    kindPicture: string;
    kindLive: string;
    emptyTitle: string;
    emptySearchTitle: string;
    resetFilter: string;
    loading: string;
    close: string;
    folderInputPlaceholder: string;
    openFolderBtn: string;
  };
  dock: {
    editWidgets: string;
    allWidgets: string;
    done: string;
    themeLabel: string;
    themes: {
      midnight: string;
      liquid: string;
      white: string;
    };
    categories: {
      all: string;
      clocks: string;
      productivity: string;
      system: string;
      media: string;
    };
    searchWidgets: string;
    added: string;
    add: string;
    launcherTitle: string;
  };
}

export const TRANSLATIONS: Record<LocaleCode, Translations> = {
  ru: {
    tabs: {
      home: 'Главная',
      clipboard: 'Буфер',
      shelf: 'Полка',
      text: 'Текст',
      chat: 'Чат',
      note: 'Заметка',
      weather: 'Погода',
      controls: 'Управление',
    },
    header: {
      dictate: 'Голос в текст',
      wallpapers: 'Обои',
      pin: 'Закрепить',
      unpin: 'Открепить',
      settings: 'Настройки',
      collapse: 'Свернуть',
    },
    home: {
      noTrack: 'Ничего не играет',
      noArtist: 'Запустите плеер или включите превью',
      switchPlayer: 'Сменить плеер',
      lyrics: 'Текст песни',
      masterVolume: 'Общая громкость',
      appMixer: 'Микшер приложений',
      actions: {
        region: 'Область',
        fullscreen: 'Весь экран',
        ocr: 'Текст с экрана',
        qr: 'QR-код',
        picker: 'Пипетка',
        cleanText: 'Чистый текст',
        record: 'Запись экрана',
        command: 'Команда',
      },
      addShortcut: 'Добавить ярлык',
      shortcutName: 'Название',
      shortcutTarget: 'Путь к .exe, папке или URL',
      shortcutKind: 'Тип',
      save: 'Добавить',
      cancel: 'Отмена',
      pickerTitle: 'Добавить программу или ярлык',
      installedTab: 'Программы на ПК',
      manualTab: 'Вручную',
      searchApps: 'Поиск программ на компьютере...',
      scanningApps: 'Сканируем установленные программы...',
      noAppsFound: 'Ничего не найдено — можно добавить путь вручную',
      addedBadge: 'Добавлено',
      refreshApps: 'Обновить список',
      done: 'Готово',
    },
    clipboard: {
      searchPlaceholder: 'Поиск по истории',
      clearAll: 'Очистить незакреплённые',
      all: 'Все',
      text: 'Текст',
      images: 'Картинки',
      files: 'Файлы',
      pinned: 'Закреплённые',
      hint: 'Клик — вставить · Shift+клик — только копировать',
      empty: 'История буфера пуста',
      pin: 'Закрепить',
      unpin: 'Открепить',
      cleanCopy: 'Без форматирования',
      showFolder: 'Показать в папке',
      makeQr: 'QR-код',
      pastedToast: 'Скопировано и вставлено в активное окно',
    },
    shelf: {
      phone: 'Телефон',
      connected: 'подключён',
      notConnected: 'не подключён',
      phoneDesc: 'Фото, файлы и текст с телефона — по QR-коду, через домашнюю Wi-Fi',
      connect: 'Подключить',
      disconnect: 'Отключить',
      dragAll: 'Перетащить все',
      clear: 'Очистить',
      hint: 'Тяни файл в любое окно · двойной клик — открыть',
      empty: 'Перетащите файлы сюда или загрузите с телефона',
      dropPrompt: 'Отпустите файлы, чтобы положить на полку',
      fromPhone: 'Телефон',
      fromPc: 'ПК',
    },
    text: {
      placeholder: 'Вставьте или введите текст для преобразования...',
      tools: 'Инструменты',
      ai: 'ИИ',
      pullClipboard: 'Взять из буфера',
      copyResult: 'Копировать результат',
      chars: 'симв.',
      noSpaces: 'без пробелов',
      words: 'слов',
      lines: 'стр.',
      actions: {
        layout: 'Раскладка',
        upper: 'ВЕРХНИЙ',
        lower: 'нижний',
        title: 'Каждое Слово',
        sentence: 'Предложение',
        translit: 'Транслит',
        noNewlines: 'Убрать переносы',
        extraSpaces: 'Лишние пробелы',
        jsonPretty: 'JSON красиво',
        jsonMin: 'JSON в строку',
        toBase64: '→ Base64',
        fromBase64: 'Base64 →',
        urlEncode: 'URL-код',
        qr: 'QR-код',
      },
      aiActions: {
        translateRuEn: 'Перевести RU ↔ EN',
        fixGrammar: 'Исправить ошибки',
        shorten: 'Сделать короче',
        formal: 'Деловой тон',
        explain: 'Объяснить просто',
      },
    },
    chat: {
      islandAi: 'Остров',
      newChat: 'Новый чат',
      inputPlaceholder: 'Сообщение для ИИ...',
      attach: 'Прикрепить файл или буфер',
      dictate: 'Надиктовать',
      send: 'Отправить',
      copy: 'Копировать',
      retry: 'Повторить',
      noKeyHint: 'Добавьте API-ключ в Настройки → ИИ или выберите веб-версию без ключа.',
      openSettings: 'Открыть настройки ИИ',
    },
    note: {
      newFolder: 'Новый список',
      folderPlaceholder: 'Название списка',
      remindFromLine: 'Напомнить',
      copyAll: 'Копировать',
      clear: 'Очистить',
      pause: 'Пауза',
      start: 'Старт',
      addOneMin: '+1 мин',
      reset: 'Сброс',
      until: 'до',
      total: 'всего',
      min: 'мин',
      reminders: 'Напоминания',
      reminderPlaceholder: 'Позвонить маме завтра в 9',
      noReminders: 'Напоминаний пока нет',
      everyDay: 'каждый день',
      weekdays: 'по будням',
    },
    weather: {
      feelsLike: 'Ощущается как',
      today: 'Сегодня',
      hours: 'Часы',
      week: 'Неделя',
      now: 'Сейчас',
      wind: 'ВЕТЕР',
      humidity: 'ВЛАЖНОСТЬ',
      pressure: 'ДАВЛЕНИЕ',
      sun: 'СОЛНЦЕ',
      precipitation: 'ОСАДКИ',
      uvIndex: 'УФ-ИНДЕКС',
      dewPoint: 'Точка росы',
      per24h: 'мм за сутки',
      tomorrowTo: 'Завтра до',
      sourceMet: 'Данные MET Norway',
      addCity: 'Добавить город',
      searchCity: 'Поиск города...',
      mmHg: 'мм рт. ст.',
      ms: 'м/с',
      mm: 'мм',
      rising: '↑ растёт',
      falling: '↓ падает',
      steady: '→ стабильно',
    },
    controls: {
      wifi: 'Wi-Fi',
      bluetooth: 'Bluetooth',
      darkTheme: 'Тёмная тема',
      battery: 'Батарея',
      enabled: 'Включён',
      disabled: 'Выключен',
      onBattery: 'Работа от батареи',
      charging: 'Зарядка',
      pluggedIn: 'От сети',
      cpu: 'Процессор',
      ram: 'Память',
      gpu: 'Видеокарта',
      network: 'Сеть',
      brightness: 'Яркость мониторов',
      lock: 'Блокировка',
      sleep: 'Сон',
      restart: 'Перезагрузка',
      shutdown: 'Выключение',
      confirmTwice: 'Нажмите ещё раз для подтверждения',
      wallpapers: 'Обои',
      wallpapersDesc: 'Картинки и живые',
    },
    settings: {
      version: 'Версия 1.2.14',
      autoSaved: 'Изменения сохраняются сразу',
      exitIsland: 'Выйти из Island',
      collapsedPreview: 'Свёрнутый остров',
      sections: {
        character: 'Персонаж',
        holidays: 'Праздники',
        general: 'Общее',
        autostart: 'Автозапуск',
        hotkeys: 'Клавиши',
        ai: 'ИИ',
        voice: 'Голос в текст',
        weather: 'Погода',
        sound: 'Звук',
        live_events: 'Живые события',
        clipboard: 'Буфер обмена',
        modules: 'Модули',
        updates: 'Обновления',
      },
      language: 'Язык',
      languageHint: 'По умолчанию — как в Windows',
      asWindows: 'Как в Windows',
      autoStart: 'Запускать вместе с Windows',
      autoStartDesc: 'Запись в HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      hideFullscreen: 'Прятать в полноэкранных приложениях',
      hideFullscreenDesc: 'Игры, видео на весь экран, презентации',
      peekFullscreen: 'Выходить над ними, когда курсор у верхнего края',
      peekFullscreenDesc: 'Удерживайте курсор 0.5с у верхнего края',
      showCaptures: 'Показывать остров на скриншотах и в записи экрана',
      showCapturesDesc: 'SetWindowDisplayAffinity (WDA_EXCLUDEFROMCAPTURE)',
      gpuAccel: 'Ускорение видеокартой',
      gpuAccelDesc: 'Отключите при мерцании в тяжёлых играх',
      gpuRestartNotice: 'Настройка ускорения видеокартой применится после перезапуска Island',
      autoHide: 'Автоскрытие за верхний край экрана',
      autoHideDesc: 'Скрывать пилюлю за верхнюю границу экрана',
      throughMode: 'Сквозной режим (пропускать клики в покое)',
      throughModeDesc: 'Пропускать клики мыши сквозь свёрнутую пилюлю',
      notchMode: 'Режим выреза (резервировать полосу сверху)',
      notchModeDesc: 'Резервировать полосу сверху под остров',
      showSeconds: 'Показывать секунды в часах',
      showSecondsDesc: 'Формат ЧЧ:ММ:СС в свёрнутой пилюле',
      loadingSettings: 'Загрузка настроек...',
      themeLabel: 'Тема оформления',
      themeSystem: 'Как в Windows',
      themeDark: 'Тёмная',
      themeLight: 'Светлая',
      scale: 'Масштаб интерфейса',
      checkUpdates: 'Проверить обновления',
      autostartCardTitle: 'Запускать Island вместе с Windows',
      autostartCardDesc: 'Автоматический тихий старт при входе в систему через реестр Windows (HKCU\\...\\Run)',
      autostartStatusOn: 'Включён · запускается со стартом Windows',
      autostartStatusOff: 'Выключен · только ручной запуск',
      autostartOpenTab: 'Настроить',
      autostartBehaviorTitle: 'Поведение при запуске системы',
      autostartSilentNote: 'При старте Windows Island сразу появляется свёрнутой пилюлей у верхнего края экрана без иконки в панели задач и не перехватывает фокус активного окна.',
    },
    command: {
      placeholder: 'Команда, программа, расчёт (= 245*18) или вопрос ИИ...',
      askAi: 'Спросить ИИ',
      searchWeb: 'Искать в браузере',
      calcResult: 'Калькулятор',
      noResults: 'Ничего не найдено — нажмите Enter для поиска или вопроса ИИ',
      changeWallpaper: 'Сменить обои',
    },
    wallpaper: {
      searchPlaceholder: 'Поиск обоев...',
      filterAll: 'Все',
      filterPicture: 'Картинки',
      filterLive: 'Живые',
      shuffle: 'Случайные',
      pickFolder: 'Выбрать папку',
      syncAccent: 'Акцент под обои',
      allMonitors: 'Все мониторы',
      monitorLabel: 'Монитор',
      apply: 'Применить',
      applying: 'Применяю...',
      applied: 'Установлено',
      appliedToast: 'Обои применены',
      liveTag: 'LIVE',
      kindPicture: 'Картинки',
      kindLive: 'Живые',
      emptyTitle: 'В этой папке пока нет обоев',
      emptySearchTitle: 'По вашему запросу обои не найдены',
      resetFilter: 'Сбросить фильтр',
      loading: 'Загрузка обоев...',
      close: 'Закрыть',
      folderInputPlaceholder: 'Путь к папке с обоями...',
      openFolderBtn: 'Открыть',
    },
    dock: {
      editWidgets: 'Редактировать виджеты',
      allWidgets: 'Все виджеты',
      done: 'Готово',
      themeLabel: 'Тема панели',
      themes: {
        midnight: 'Midnight / Black',
        liquid: 'Liquid Glass',
        white: 'White',
      },
      categories: {
        all: 'Все виджеты',
        clocks: 'Часы и прогресс',
        productivity: 'Продуктивность',
        system: 'Система',
        media: 'Медиа и звук',
      },
      searchWidgets: 'Поиск виджетов...',
      added: 'Добавлен',
      add: 'Добавить',
      launcherTitle: 'Программы и команды',
    },
  },
  en: {
    tabs: {
      home: 'Home',
      clipboard: 'Clipboard',
      shelf: 'Shelf',
      text: 'Text',
      chat: 'Chat',
      note: 'Note',
      weather: 'Weather',
      controls: 'Controls',
    },
    header: {
      dictate: 'Voice to text',
      wallpapers: 'Wallpapers',
      pin: 'Pin',
      unpin: 'Unpin',
      settings: 'Settings',
      collapse: 'Collapse',
    },
    home: {
      noTrack: 'Nothing playing',
      noArtist: 'Start a media player or preview track',
      switchPlayer: 'Switch player',
      lyrics: 'Lyrics',
      masterVolume: 'Master volume',
      appMixer: 'App mixer',
      actions: {
        region: 'Region',
        fullscreen: 'Full screen',
        ocr: 'Screen OCR',
        qr: 'QR code',
        picker: 'Color picker',
        cleanText: 'Plain text',
        record: 'Record screen',
        command: 'Command',
      },
      addShortcut: 'Add shortcut',
      shortcutName: 'Label',
      shortcutTarget: 'Path to .exe, folder, or URL',
      shortcutKind: 'Type',
      save: 'Add',
      cancel: 'Cancel',
      pickerTitle: 'Add program or shortcut',
      installedTab: 'Installed apps',
      manualTab: 'Manual',
      searchApps: 'Search apps on this PC...',
      scanningApps: 'Scanning installed programs...',
      noAppsFound: 'No matching apps — add a path manually',
      addedBadge: 'Added',
      refreshApps: 'Refresh list',
      done: 'Done',
    },
    clipboard: {
      searchPlaceholder: 'Search history',
      clearAll: 'Clear unpinned',
      all: 'All',
      text: 'Text',
      images: 'Images',
      files: 'Files',
      pinned: 'Pinned',
      hint: 'Click — paste · Shift+click — copy only',
      empty: 'Clipboard history is empty',
      pin: 'Pin',
      unpin: 'Unpin',
      cleanCopy: 'Plain text',
      showFolder: 'Show in folder',
      makeQr: 'QR code',
      pastedToast: 'Copied and pasted to active window',
    },
    shelf: {
      phone: 'Phone',
      connected: 'connected',
      notConnected: 'not connected',
      phoneDesc: 'Photos, files, and text from your phone via QR code over local Wi-Fi',
      connect: 'Connect',
      disconnect: 'Disconnect',
      dragAll: 'Drag all',
      clear: 'Clear',
      hint: 'Drag a file into any window · double-click to open',
      empty: 'Drop files here or send from your phone',
      dropPrompt: 'Release files to place on the shelf',
      fromPhone: 'Phone',
      fromPc: 'PC',
    },
    text: {
      placeholder: 'Paste or type text to transform...',
      tools: 'Tools',
      ai: 'AI',
      pullClipboard: 'From clipboard',
      copyResult: 'Copy result',
      chars: 'chars',
      noSpaces: 'no spaces',
      words: 'words',
      lines: 'lines',
      actions: {
        layout: 'Fix layout',
        upper: 'UPPER',
        lower: 'lower',
        title: 'Title Case',
        sentence: 'Sentence',
        translit: 'Translit',
        noNewlines: 'Join lines',
        extraSpaces: 'Trim spaces',
        jsonPretty: 'Format JSON',
        jsonMin: 'Minify JSON',
        toBase64: '→ Base64',
        fromBase64: 'Base64 →',
        urlEncode: 'URL encode',
        qr: 'QR code',
      },
      aiActions: {
        translateRuEn: 'Translate RU ↔ EN',
        fixGrammar: 'Fix grammar',
        shorten: 'Shorten',
        formal: 'Professional tone',
        explain: 'Explain simply',
      },
    },
    chat: {
      islandAi: 'Island',
      newChat: 'New chat',
      inputPlaceholder: 'Message AI...',
      attach: 'Attach file or clipboard',
      dictate: 'Dictate',
      send: 'Send',
      copy: 'Copy',
      retry: 'Retry',
      noKeyHint: 'Add an API key in Settings → AI or use a no-key web service.',
      openSettings: 'Open AI Settings',
    },
    note: {
      newFolder: 'New list',
      folderPlaceholder: 'List name',
      remindFromLine: 'Remind',
      copyAll: 'Copy',
      clear: 'Clear',
      pause: 'Pause',
      start: 'Start',
      addOneMin: '+1 min',
      reset: 'Reset',
      until: 'until',
      total: 'total',
      min: 'min',
      reminders: 'Reminders',
      reminderPlaceholder: 'Call mum tomorrow at 9',
      noReminders: 'No upcoming reminders',
      everyDay: 'every day',
      weekdays: 'weekdays',
    },
    weather: {
      feelsLike: 'Feels like',
      today: 'Today',
      hours: 'Hourly',
      week: 'Weekly',
      now: 'Now',
      wind: 'WIND',
      humidity: 'HUMIDITY',
      pressure: 'PRESSURE',
      sun: 'SUN',
      precipitation: 'PRECIPITATION',
      uvIndex: 'UV INDEX',
      dewPoint: 'Dew point',
      per24h: 'mm / 24h',
      tomorrowTo: 'Tomorrow up to',
      sourceMet: 'Data by MET Norway',
      addCity: 'Add city',
      searchCity: 'Search city...',
      mmHg: 'mmHg',
      ms: 'm/s',
      mm: 'mm',
      rising: '↑ rising',
      falling: '↓ falling',
      steady: '→ steady',
    },
    controls: {
      wifi: 'Wi-Fi',
      bluetooth: 'Bluetooth',
      darkTheme: 'Dark theme',
      battery: 'Battery',
      enabled: 'On',
      disabled: 'Off',
      onBattery: 'On battery',
      charging: 'Charging',
      pluggedIn: 'Plugged in',
      cpu: 'CPU',
      ram: 'Memory',
      gpu: 'GPU',
      network: 'Network',
      brightness: 'Monitor brightness',
      lock: 'Lock',
      sleep: 'Sleep',
      restart: 'Restart',
      shutdown: 'Shut down',
      confirmTwice: 'Click again to confirm',
      wallpapers: 'Wallpapers',
      wallpapersDesc: 'Static & live',
    },
    settings: {
      version: 'Version 1.2.14',
      autoSaved: 'Changes are saved automatically',
      exitIsland: 'Quit Island',
      collapsedPreview: 'Collapsed island',
      sections: {
        character: 'Character',
        holidays: 'Holidays',
        general: 'General',
        autostart: 'Startup',
        hotkeys: 'Hotkeys',
        ai: 'AI',
        voice: 'Voice to text',
        weather: 'Weather',
        sound: 'Sound',
        live_events: 'Live events',
        clipboard: 'Clipboard',
        modules: 'Modules',
        updates: 'Updates',
      },
      language: 'Language',
      languageHint: 'Default — match Windows',
      asWindows: 'Match Windows',
      autoStart: 'Launch with Windows',
      autoStartDesc: 'Registry entry at HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      hideFullscreen: 'Hide in fullscreen apps',
      hideFullscreenDesc: 'Fullscreen games, videos, and presentations',
      peekFullscreen: 'Peek over fullscreen when cursor touches top edge',
      peekFullscreenDesc: 'Hold cursor at the top screen edge for 0.5s',
      showCaptures: 'Show island in screenshots & screen recordings',
      showCapturesDesc: 'SetWindowDisplayAffinity (WDA_EXCLUDEFROMCAPTURE)',
      gpuAccel: 'GPU hardware acceleration',
      gpuAccelDesc: 'Disable if you notice flickering in demanding games',
      gpuRestartNotice: 'GPU acceleration change will take effect after restarting Island',
      autoHide: 'Auto-hide behind top edge',
      autoHideDesc: 'Tuck the collapsed pill behind the top screen edge until hovered',
      throughMode: 'Click-through mode when collapsed',
      throughModeDesc: 'Pass mouse clicks through the collapsed pill at rest',
      notchMode: 'Notch mode (reserve top strip)',
      notchModeDesc: 'Reserve a thin strip at the top edge for Island',
      showSeconds: 'Show seconds in clock',
      showSecondsDesc: 'HH:MM:SS format in the collapsed pill',
      loadingSettings: 'Loading settings...',
      themeLabel: 'Appearance',
      themeSystem: 'Match Windows',
      themeDark: 'Dark',
      themeLight: 'Light',
      scale: 'Interface scale',
      checkUpdates: 'Check for updates',
      autostartCardTitle: 'Launch Island with Windows',
      autostartCardDesc: 'Starts silently on Windows sign-in via HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      autostartStatusOn: 'Enabled · starts automatically on sign-in',
      autostartStatusOff: 'Disabled · manual launch only',
      autostartOpenTab: 'Startup tab',
      autostartBehaviorTitle: 'Startup behavior',
      autostartSilentNote: 'On Windows sign-in, Island starts collapsed at the top edge without a taskbar icon and without stealing window focus.',
    },
    command: {
      placeholder: 'Command, app, math (= 245*18), or ask AI...',
      askAi: 'Ask AI',
      searchWeb: 'Search web',
      calcResult: 'Calculator',
      noResults: 'No local matches — press Enter to search or ask AI',
      changeWallpaper: 'Change wallpaper',
    },
    wallpaper: {
      searchPlaceholder: 'Search wallpapers...',
      filterAll: 'All',
      filterPicture: 'Pictures',
      filterLive: 'Live',
      shuffle: 'Shuffle',
      pickFolder: 'Choose folder',
      syncAccent: 'Sync accent',
      allMonitors: 'All monitors',
      monitorLabel: 'Monitor',
      apply: 'Apply',
      applying: 'Applying...',
      applied: 'Applied',
      appliedToast: 'Wallpaper applied',
      liveTag: 'LIVE',
      kindPicture: 'Pictures',
      kindLive: 'Live',
      emptyTitle: 'No wallpapers found in this folder',
      emptySearchTitle: 'No wallpapers match your search',
      resetFilter: 'Reset filter',
      loading: 'Loading wallpapers...',
      close: 'Close',
      folderInputPlaceholder: 'Path to wallpapers folder...',
      openFolderBtn: 'Open',
    },
    dock: {
      editWidgets: 'Edit Widgets',
      allWidgets: 'All Widgets',
      done: 'Done',
      themeLabel: 'Dock theme',
      themes: {
        midnight: 'Midnight / Black',
        liquid: 'Liquid Glass',
        white: 'White',
      },
      categories: {
        all: 'All Widgets',
        clocks: 'Clocks',
        productivity: 'Productivity',
        system: 'System',
        media: 'Media & Audio',
      },
      searchWidgets: 'Search widgets...',
      added: 'Added',
      add: 'Add',
      launcherTitle: 'Apps & Commands',
    },
  },
};

export function resolveLocale(mode: 'system' | 'ru' | 'en', osLocale?: string): LocaleCode {
  if (mode === 'ru' || mode === 'en') return mode;
  const candidate =
    (osLocale && osLocale.trim()) ||
    (typeof navigator !== 'undefined' ? navigator.language : '') ||
    'ru';
  return candidate.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
