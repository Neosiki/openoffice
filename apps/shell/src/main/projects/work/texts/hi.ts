import type { WorkTexts } from './en'

export const hi: WorkTexts = {
  note: {
    started: 'दस्तावेज़ लिखने का काम शुरू हुआ: {count}',
    made: '{name} तैयार है',
    madeAsHwpx: '{name} तैयार है। इसे .hwp में नहीं बनाया जा सका, इसलिए यह .hwpx फ़ाइल है।',
    asking: '{name} के बारे में सवाल: {count}',
    stopped: 'रुके हुए दस्तावेज़: {count}',
    stoppedCannot: 'रुके हुए दस्तावेज़, जिन्हें मौजूदा स्थिति में बदला नहीं जा सकता: {count}',
    allMade: 'सभी नए दस्तावेज़ तैयार हैं: {count}',
    startedChanging: 'दस्तावेज़ बदलने का काम शुरू हुआ: {count}',
    changed: '{name} में बदली गई जगहें: {count}',
    leftAsWritten: '{name} में आपकी बदली हुई जगहें, जो वैसी ही छोड़ी गईं: {count}',
    nothingToChange: '{name} में कुछ बदलने की ज़रूरत नहीं थी।',
    allChanged: 'सभी दस्तावेज़ बदल दिए गए हैं: {count}',
    allDone: 'सभी दस्तावेज़ तैयार हैं: {count}',
    waitsUnsaved:
      '{name} में ऐसे बदलाव हैं जो सेव नहीं हुए हैं। AI आपके सेव करने का इंतज़ार कर रहा है।',
    waitsHeld: '{name} किसी दूसरे प्रोग्राम में खुला है। AI उसके बंद होने का इंतज़ार कर रहा है।',
    waitsDetached: '{name} अलग विंडो में खुला है। AI उस विंडो के बंद होने का इंतज़ार कर रहा है।',
    waitsAiBusy: '{name} के टैब में AI जवाब दे रहा है। यह काम उसके पूरा होने का इंतज़ार कर रहा है।',
    waitsRecovery:
      '{name} में वापस पाने लायक सामग्री है। दस्तावेज़ खोलकर तय करें कि उसका क्या करना है, फिर AI काम जारी रखेगा।',
    waitsSameDocument:
      '{name} उसी दस्तावेज़ पर चल रहे दूसरे काम के पूरा होने का इंतज़ार कर रहा है।',
    answerFailed: 'आख़िरी जवाब नहीं लिखा जा सका।',
    reflectOne: '{name} में हुए बदलाव शामिल करें',
    reflectMany: 'स्रोत फ़ाइलों में हुए बदलाव शामिल करें: {count}',
  },
  shell: {
    closingMessage: 'कुछ दस्तावेज़ अभी पूरे नहीं हुए हैं।',
    closingDetail:
      'बाकी दस्तावेज़: {count}। अभी बंद करने पर इनका काम रुक जाएगा, और अगली बार ऐप खोलने पर आप इसे जारी रख सकते हैं।',
    stopAndClose: 'रोकें और बंद करें',
    keepWriting: 'काम जारी रखें',
    notifyAsking: '{name} के बारे में सवाल हैं।',
    notifyStopped: 'रुके हुए: {names}',
    notifyFinished: 'सभी नए दस्तावेज़ तैयार हैं: {names}',
    notifyDone: 'सभी दस्तावेज़ तैयार हैं: {names}',
    moreNames: '{names} और {count} अन्य',
  },
}
