import { createI18n, defineStrings, type Lang, type Params } from '@genoffice/i18n'

/**
 * What the question panel says about its project in the project's own tab: the
 * input hint and the first line. The chat menu and the notice lines bring theirs
 * from @genoffice/ui. `zh` defines the key set.
 */
const zh = {
  askProjectPlaceholder: '写下要在项目“{name}”中做的事…',
  askProjectStarsPlaceholder: '写下要在项目“{name}”中做的事，也会参考收藏的文件…',
  askProjectIntro: '会查找并阅读项目“{name}”文件夹中的文件来回答。',
}

export const kbAskProjectStrings = defineStrings({
  zh,
  en: {
    askProjectPlaceholder: 'Say what to do in the project “{name}”…',
    askProjectStarsPlaceholder:
      'Say what to do in the project “{name}”, with your starred files at hand…',
    askProjectIntro:
      'Answers come from the files in the “{name}” project folder, found and read as needed.',
  },
  ja: {
    askProjectPlaceholder: 'プロジェクト「{name}」でしたいことを入力…',
    askProjectStarsPlaceholder:
      'プロジェクト「{name}」でしたいことを入力（スター付きファイルも参照します）…',
    askProjectIntro: 'プロジェクト「{name}」のフォルダーにあるファイルを探して読み、回答します。',
  },
  ko: {
    askProjectPlaceholder: '‘{name}’ 프로젝트에서 할 일을 적어 주세요…',
    askProjectStarsPlaceholder:
      '‘{name}’ 프로젝트에서 할 일을 적어 주세요. 즐겨찾기한 파일도 봅니다…',
    askProjectIntro: '‘{name}’ 프로젝트 폴더의 파일을 찾아 읽고 답합니다.',
  },
  fr: {
    askProjectPlaceholder: 'Dites ce qu’il faut faire dans le projet « {name} »…',
    askProjectStarsPlaceholder:
      'Dites ce qu’il faut faire dans le projet « {name} », avec vos fichiers favoris sous la main…',
    askProjectIntro:
      'Les réponses s’appuient sur les fichiers du dossier du projet « {name} », trouvés et lus au besoin.',
  },
  de: {
    askProjectPlaceholder: 'Schreiben Sie, was im Projekt „{name}“ zu tun ist…',
    askProjectStarsPlaceholder:
      'Schreiben Sie, was im Projekt „{name}“ zu tun ist, auch mit Ihren Favoriten…',
    askProjectIntro:
      'Die Antworten stammen aus den Dateien im Projektordner „{name}“, die bei Bedarf gesucht und gelesen werden.',
  },
  es: {
    askProjectPlaceholder: 'Di qué hay que hacer en el proyecto «{name}»…',
    askProjectStarsPlaceholder:
      'Di qué hay que hacer en el proyecto «{name}», con tus archivos favoritos a mano…',
    askProjectIntro:
      'Responde buscando y leyendo los archivos de la carpeta del proyecto «{name}».',
  },
  th: {
    askProjectPlaceholder: 'พิมพ์สิ่งที่ต้องการทำในโปรเจกต์ “{name}”…',
    askProjectStarsPlaceholder: 'พิมพ์สิ่งที่ต้องการทำในโปรเจกต์ “{name}” โดยใช้ไฟล์ที่ติดดาวด้วย…',
    askProjectIntro: 'จะค้นหาและอ่านไฟล์ในโฟลเดอร์ของโปรเจกต์ “{name}” เพื่อตอบ',
  },
  id: {
    askProjectPlaceholder: 'Tulis apa yang perlu dikerjakan di proyek “{name}”…',
    askProjectStarsPlaceholder:
      'Tulis apa yang perlu dikerjakan di proyek “{name}”, file berbintang juga bisa dipakai…',
    askProjectIntro:
      'Jawaban diambil dari file di folder proyek “{name}”, yang dicari dan dibaca sesuai kebutuhan.',
  },
  ru: {
    askProjectPlaceholder: 'Напишите, что сделать в проекте «{name}»…',
    askProjectStarsPlaceholder:
      'Напишите, что сделать в проекте «{name}», в том числе с избранными файлами…',
    askProjectIntro:
      'Ответы берутся из файлов в папке проекта «{name}»: нужные файлы находятся и читаются по ходу.',
  },
  ar: {
    askProjectPlaceholder: 'اكتب ما تريد إنجازه في المشروع «{name}»…',
    askProjectStarsPlaceholder:
      'اكتب ما تريد إنجازه في المشروع «{name}»، مع إمكانية الرجوع إلى ملفاتك المفضلة…',
    askProjectIntro:
      'تأتي الإجابات من ملفات مجلد المشروع «{name}»، إذ يُبحث فيها وتُقرأ عند الحاجة.',
  },
  pt: {
    askProjectPlaceholder: 'Diga o que fazer no projeto “{name}”…',
    askProjectStarsPlaceholder:
      'Diga o que fazer no projeto “{name}”, com seus arquivos favoritos à mão…',
    askProjectIntro:
      'As respostas vêm dos arquivos da pasta do projeto “{name}”, procurados e lidos conforme necessário.',
  },
  it: {
    askProjectPlaceholder: 'Scrivi che cosa fare nel progetto “{name}”…',
    askProjectStarsPlaceholder:
      'Scrivi che cosa fare nel progetto “{name}”, con i tuoi file preferiti a portata di mano…',
    askProjectIntro:
      'Le risposte vengono dai file della cartella del progetto “{name}”, cercati e letti quando serve.',
  },
  pl: {
    askProjectPlaceholder: 'Napisz, co zrobić w projekcie „{name}”…',
    askProjectStarsPlaceholder:
      'Napisz, co zrobić w projekcie „{name}”, także z ulubionymi plikami…',
    askProjectIntro:
      'Odpowiedzi opierają się na plikach z folderu projektu „{name}”, wyszukiwanych i czytanych w razie potrzeby.',
  },
  cs: {
    askProjectPlaceholder: 'Napište, co se má v projektu „{name}“ udělat…',
    askProjectStarsPlaceholder:
      'Napište, co se má v projektu „{name}“ udělat, i s oblíbenými soubory…',
    askProjectIntro:
      'Odpovědi vycházejí ze souborů ve složce projektu „{name}“, které se podle potřeby vyhledají a přečtou.',
  },
  nl: {
    askProjectPlaceholder: 'Zeg wat er moet gebeuren in project ‘{name}’…',
    askProjectStarsPlaceholder:
      'Zeg wat er moet gebeuren in project ‘{name}’, met je favoriete bestanden bij de hand…',
    askProjectIntro:
      'Antwoorden komen uit de bestanden in de projectmap ‘{name}’, die waar nodig worden gezocht en gelezen.',
  },
  ms: {
    askProjectPlaceholder: 'Tulis kerja yang perlu dibuat dalam projek “{name}”…',
    askProjectStarsPlaceholder:
      'Tulis kerja yang perlu dibuat dalam projek “{name}”, fail kegemaran anda juga boleh digunakan…',
    askProjectIntro:
      'Jawapan diambil daripada fail dalam folder projek “{name}”, yang dicari dan dibaca apabila perlu.',
  },
  he: {
    askProjectPlaceholder: 'כתבו מה לעשות בפרויקט ״{name}״…',
    askProjectStarsPlaceholder: 'כתבו מה לעשות בפרויקט ״{name}״, גם בעזרת הקבצים המסומנים…',
    askProjectIntro:
      'התשובות מבוססות על הקבצים בתיקיית הפרויקט ״{name}״, שנמצאים ונקראים לפי הצורך.',
  },
  hi: {
    askProjectPlaceholder: 'लिखें कि प्रोजेक्ट “{name}” में क्या करना है…',
    askProjectStarsPlaceholder:
      'लिखें कि प्रोजेक्ट “{name}” में क्या करना है। स्टार की गई फ़ाइलें भी देखी जाएँगी…',
    askProjectIntro:
      'जवाब “{name}” प्रोजेक्ट फ़ोल्डर की फ़ाइलों से आते हैं, जिन्हें ज़रूरत के अनुसार खोजा और पढ़ा जाता है।',
  },
  'zh-TW': {
    askProjectPlaceholder: '寫下要在專案「{name}」中做的事…',
    askProjectStarsPlaceholder: '寫下要在專案「{name}」中做的事，也會參考收藏的檔案…',
    askProjectIntro: '會尋找並閱讀專案「{name}」資料夾中的檔案來回答。',
  },
  vi: {
    askProjectPlaceholder: 'Viết việc cần làm trong dự án “{name}”…',
    askProjectStarsPlaceholder:
      'Viết việc cần làm trong dự án “{name}”, có dùng cả các tệp gắn sao…',
    askProjectIntro:
      'Câu trả lời lấy từ các tệp trong thư mục dự án “{name}”, được tìm và đọc khi cần.',
  },
  tr: {
    askProjectPlaceholder: '“{name}” projesinde ne yapılacağını yazın…',
    askProjectStarsPlaceholder:
      '“{name}” projesinde ne yapılacağını yazın, yıldızlı dosyalarınıza da bakılır…',
    askProjectIntro:
      'Yanıtlar “{name}” proje klasöründeki dosyalardan, gerektiğinde bulunup okunarak gelir.',
  },
})

export type KbAskProjectStringKey = keyof typeof zh

const translate = createI18n(kbAskProjectStrings)

export function kbAskProjectText(lang: Lang, key: KbAskProjectStringKey, params?: Params): string {
  return translate(lang, key, params)
}
