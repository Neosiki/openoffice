import type { en } from './en'

export const hi = {
  changed: 'आपने “{name}” को {value} में बदला।',
  changedMore:
    'आपने “{name}” को {value} में बदला, और {count, plural, one {# अन्य मान भी बदला} other {# अन्य मान भी बदले}}।',
  left: '“{project}” के {documents, plural, one {# अन्य दस्तावेज़} other {# अन्य दस्तावेज़ों}} में {places, plural, one {# जगह} other {# जगहों}} पर अब भी पुरानी सामग्री है।',
  linkDiffers: 'यह {file} में “{label}” से अलग है।',
  linkDiffersFile: 'यह {file} में लिखे मान से अलग है।',
  align: 'अपडेट करने की जगहें देखें',
  keep: 'केवल इस दस्तावेज़ में',
  openFile: '{file} खोलें',
  close: 'बंद करें',
  line: 'इस दस्तावेज़ में बदली गई साझा सामग्री',
  reach: 'इस संदेश पर जाने के लिए {key} दबाएँ।',
} satisfies Record<keyof typeof en, string>
