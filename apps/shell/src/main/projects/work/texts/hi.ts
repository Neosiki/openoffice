import type { WorkTexts } from './en'

export const hi: WorkTexts = {
  note: {
    started: 'दस्तावेज़ लिखने का काम शुरू हुआ: {count}',
    made: '{name} तैयार है',
    madeAsHwpx: '{name} तैयार है। इसे .hwp में नहीं बनाया जा सका, इसलिए यह .hwpx फ़ाइल है।',
    asking: '{name} के बारे में सवाल: {count}',
    stopped: 'रुके हुए दस्तावेज़: {count}',
    allMade: 'सभी नए दस्तावेज़ तैयार हैं: {count}',
    answerFailed: 'आख़िरी जवाब नहीं लिखा जा सका।',
  },
  shell: {
    closingMessage: 'AI अभी दस्तावेज़ लिख रहा है।',
    closingDetail:
      'बाकी दस्तावेज़: {count}। अभी बंद करने पर इनका काम रुक जाएगा, और अगली बार ऐप खोलने पर आप इसे जारी रख सकते हैं।',
    stopAndClose: 'रोकें और बंद करें',
    keepWriting: 'लिखना जारी रखें',
    notifyAsking: '{name} के बारे में सवाल हैं।',
    notifyStopped: 'रुके हुए: {names}',
    notifyFinished: 'सभी नए दस्तावेज़ तैयार हैं: {names}',
    moreNames: '{names} और {count} अन्य',
  },
}
