import type { zh } from './zh'

export const hi = {
  title: 'दूसरे AI प्रोग्राम से GenOffice इस्तेमाल करें',
  who: 'यहाँ दूसरे AI प्रोग्राम GenOffice इस्तेमाल करते हैं।',
  desc: 'Claude Desktop, Claude Code और Codex जैसे AI प्रोग्राम GenOffice से दस्तावेज़ बनाते, पढ़ते और बदलते हैं। [कनेक्ट करें] दबाने पर उस प्रोग्राम की सेटिंग्स फ़ाइल में GenOffice जुड़ जाता है।',
  empty:
    'इस पीसी पर कोई AI प्रोग्राम नहीं मिला। कोई प्रोग्राम इंस्टॉल करें, उसे एक बार चलाएँ और यह पेज फिर से खोलें, या नीचे “ख़ुद सेट करें” इस्तेमाल करें।',
  stateConnected: 'जुड़ा है',
  stateNotConnected: 'नहीं जुड़ा',
  stateUpdate: 'जुड़ा है · अपडेट उपलब्ध',
  stateOccupied: 'कोई दूसरा प्रोग्राम यही नाम (ieumoffice) इस्तेमाल कर रहा है',
  stateManual: 'ऐप यह सेटिंग्स फ़ाइल नहीं बदल सकता, इसलिए एंट्री ख़ुद जोड़ें',
  connect: 'कनेक्ट करें',
  disconnect: 'डिस्कनेक्ट करें',
  update: 'अपडेट',
  replace: 'बदलें',
  copySnippet: 'एंट्री कॉपी करें',
  confirmConnect: '{path} में GenOffice की एंट्री जोड़ी जाएगी।',
  confirmConnectSkill:
    '{path} में GenOffice की एंट्री जोड़ी जाएगी और {skills} में skill इंस्टॉल होगी।',
  confirmReplace: 'यह नाम अभी {command} चलाता है। बदलने पर यह एंट्री GenOffice चलाएगी।',
  confirmDisconnect: '{path} से GenOffice की एंट्री हटा दी जाएगी। skill बनी रहेगी।',
  doneRestart:
    'कनेक्ट हो गया। GenOffice के टूल देखने के लिए {app} को पूरी तरह बंद करके फिर से खोलें।',
  doneNewChat: 'कनेक्ट हो गया। GenOffice के टूल देखने के लिए {app} में नई चैट (या नई विंडो) खोलें।',
  doneRemoved: '{app} से GenOffice हटा दिया गया।',
  failed: 'बदला नहीं जा सका: {error}',
  checkTitle: 'कनेक्शन जाँचें',
  checkDesc:
    'AI प्रोग्राम की तरह GenOffice सर्वर को एक बार चलाकर देखता है कि वह जवाब देता है या नहीं।',
  checkRun: 'जाँचें',
  checkRunning: 'जाँच रहे हैं…',
  checkOk: 'GenOffice सर्वर जवाब दे रहा है · {n} टूल',
  checkTimeout:
    '30 सेकंड में कोई जवाब नहीं आया। अगर पीसी व्यस्त है, तो थोड़ी देर बाद फिर से कोशिश करें।',
  checkFailed: 'सर्वर शुरू नहीं हो सका: {detail}',
  tryTitle: 'पहले यह कहकर देखें',
  tryDesc: 'कनेक्ट किए गए प्रोग्राम में नई चैट खोलें और ऐसा कहें:',
  guideLink: 'हर प्रोग्राम की गाइड देखें',
  manualToggle: 'ख़ुद सेट करें',
  manualDesc: 'जब प्रोग्राम सूची में न हो या आप सेटिंग्स ख़ुद डालना चाहें।',
  manualSkillTitle: 'सिर्फ़ skill इंस्टॉल करें',
  manualMcpTitle: 'MCP सेटिंग्स कॉपी करें',
} satisfies Record<keyof typeof zh, string>
