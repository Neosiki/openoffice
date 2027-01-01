import type { zh } from './zh'

export const ru = {
  title: 'GenOffice в других ИИ-программах',
  who: 'Здесь другие ИИ-программы пользуются GenOffice.',
  desc: 'ИИ-программы, такие как Claude Desktop, Claude Code и Codex, создают, читают и правят документы с помощью GenOffice. Кнопка [Подключить] добавляет GenOffice в файл настроек этой программы.',
  empty:
    'На этом компьютере не найдено ни одной ИИ-программы. Установите программу, запустите её один раз и снова откройте эту страницу или воспользуйтесь пунктом «Настроить вручную» ниже.',
  stateConnected: 'Подключено',
  stateNotConnected: 'Не подключено',
  stateUpdate: 'Подключено · есть обновление',
  stateOccupied: 'Другая программа использует то же имя (ieumoffice)',
  stateManual: 'Приложение не может изменить этот файл настроек — добавьте запись сами',
  connect: 'Подключить',
  disconnect: 'Отключить',
  update: 'Обновить',
  replace: 'Заменить',
  copySnippet: 'Копировать запись',
  confirmConnect: 'Запись GenOffice будет добавлена в {path}.',
  confirmConnectSkill: 'Запись GenOffice будет добавлена в {path}, а скилл установлен в {skills}.',
  confirmReplace:
    'Сейчас это имя запускает {command}. После замены запись будет запускать GenOffice.',
  confirmDisconnect: 'Запись GenOffice будет удалена из {path}. Скилл останется.',
  doneRestart:
    'Подключено. Полностью закройте {app} и откройте снова — появятся инструменты GenOffice.',
  doneNewChat:
    'Подключено. Откройте новый чат (или новое окно) в {app} — появятся инструменты GenOffice.',
  doneRemoved: 'GenOffice удалён из {app}.',
  failed: 'Не удалось изменить: {error}',
  checkTitle: 'Проверить подключение',
  checkDesc:
    'Один раз запускает сервер GenOffice так же, как это делает ИИ-программа, и смотрит, отвечает ли он.',
  checkRun: 'Проверить',
  checkRunning: 'Проверка…',
  checkOk: 'Сервер GenOffice отвечает · инструментов: {n}',
  checkTimeout: 'Нет ответа за 30 секунд. Если компьютер занят, попробуйте ещё раз чуть позже.',
  checkFailed: 'Не удалось запустить сервер: {detail}',
  tryTitle: 'С чего начать',
  tryDesc: 'Откройте новый чат в подключённой программе и скажите, например:',
  guideLink: 'Инструкции для каждой программы',
  manualToggle: 'Настроить вручную',
  manualDesc: 'Для программы, которой нет в списке, или чтобы ввести настройки самостоятельно.',
  manualSkillTitle: 'Установить только скилл',
  manualMcpTitle: 'Копировать настройки MCP',
} satisfies Record<keyof typeof zh, string>
