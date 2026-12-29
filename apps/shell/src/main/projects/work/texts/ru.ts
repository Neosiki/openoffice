import type { WorkTexts } from './en'

export const ru: WorkTexts = {
  note: {
    started: 'ИИ начал писать документы: {count}',
    made: 'Создан файл {name}',
    madeAsHwpx: 'Создан файл {name}. Сохранить его как .hwp не получилось, поэтому он .hwpx.',
    asking: 'Вопросы по документу «{name}»: {count}',
    stopped: 'Остановлено документов: {count}',
    allMade: 'Все новые документы готовы: {count}',
    answerFailed: 'Не удалось написать заключительный ответ.',
  },
  shell: {
    closingMessage: 'ИИ ещё пишет документы.',
    closingDetail:
      'Осталось документов: {count}. Если закрыть сейчас, работа над ними остановится. Продолжить можно, когда вы снова откроете приложение.',
    stopAndClose: 'Остановить и закрыть',
    keepWriting: 'Писать дальше',
    notifyAsking: 'Есть вопросы по документу «{name}».',
    notifyStopped: 'Остановлено: {names}',
    notifyFinished: 'Все новые документы готовы: {names}',
    moreNames: '{names} и ещё {count}',
  },
}
