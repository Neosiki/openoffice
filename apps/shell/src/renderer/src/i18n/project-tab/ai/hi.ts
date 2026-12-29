import type { en } from './en'

export const hi = {
  title: 'प्रोजेक्ट की बातचीत',
  open: 'प्रोजेक्ट की बातचीत खोलें',
  collapse: 'प्रोजेक्ट की बातचीत समेटें',
  folderGone:
    'प्रोजेक्ट का फ़ोल्डर नहीं मिला, इसलिए कुछ नहीं भेजा गया। अगर आपने उसे कहीं और रखा है, तो सेटिंग्स में नई जगह चुनें।',
} satisfies Record<keyof typeof en, string>
