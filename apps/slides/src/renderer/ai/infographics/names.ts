/**
 * Readable names for the group a slide infographic is inserted as, such as
 * "Infographic - Steps", in the deck's text language. The name is document
 * content shown in PowerPoint's selection pane, so it follows the deck's
 * language like the in-figure phrases do, not the app language.
 */
import type { InfographicPhraseLang } from '@genoffice/pipelines/infographics'

/** The kinds inserted as a group of text boxes and shapes; bar, line and donut become charts. */
export type GroupInfographicKind =
  'kpi' | 'steps' | 'compare' | 'timeline' | 'pyramid' | 'cycle' | 'radial' | 'matrix' | 'target'

interface GroupNames {
  infographic: string
  kinds: Record<GroupInfographicKind, string>
}

const NAMES: Readonly<Record<InfographicPhraseLang, GroupNames>> = {
  en: {
    infographic: 'Infographic',
    kinds: {
      kpi: 'Key figures',
      steps: 'Steps',
      compare: 'Comparison',
      timeline: 'Timeline',
      pyramid: 'Pyramid',
      cycle: 'Cycle',
      radial: 'Radial',
      matrix: 'Matrix',
      target: 'Target vs. actual',
    },
  },
  ko: {
    infographic: '인포그래픽',
    kinds: {
      kpi: '핵심 지표',
      steps: '단계',
      compare: '비교',
      timeline: '연표',
      pyramid: '피라미드',
      cycle: '순환',
      radial: '방사형',
      matrix: '매트릭스',
      target: '목표 대비 실적',
    },
  },
  ja: {
    infographic: 'インフォグラフィック',
    kinds: {
      kpi: '主要指標',
      steps: 'ステップ',
      compare: '比較',
      timeline: '年表',
      pyramid: 'ピラミッド',
      cycle: 'サイクル',
      radial: '放射',
      matrix: 'マトリックス',
      target: '目標と実績',
    },
  },
  zh: {
    infographic: '信息图',
    kinds: {
      kpi: '关键指标',
      steps: '步骤',
      compare: '对比',
      timeline: '时间线',
      pyramid: '金字塔',
      cycle: '循环',
      radial: '放射图',
      matrix: '矩阵',
      target: '目标与实际',
    },
  },
  'zh-TW': {
    infographic: '資訊圖表',
    kinds: {
      kpi: '關鍵指標',
      steps: '步驟',
      compare: '比較',
      timeline: '時間軸',
      pyramid: '金字塔',
      cycle: '循環',
      radial: '放射圖',
      matrix: '矩陣',
      target: '目標與實際',
    },
  },
  fr: {
    infographic: 'Infographie',
    kinds: {
      kpi: 'Indicateurs clés',
      steps: 'Étapes',
      compare: 'Comparaison',
      timeline: 'Chronologie',
      pyramid: 'Pyramide',
      cycle: 'Cycle',
      radial: 'Radial',
      matrix: 'Matrice',
      target: 'Objectif et réalisé',
    },
  },
  de: {
    infographic: 'Infografik',
    kinds: {
      kpi: 'Kennzahlen',
      steps: 'Schritte',
      compare: 'Vergleich',
      timeline: 'Zeitleiste',
      pyramid: 'Pyramide',
      cycle: 'Kreislauf',
      radial: 'Radial',
      matrix: 'Matrix',
      target: 'Ziel und Ist',
    },
  },
  es: {
    infographic: 'Infografía',
    kinds: {
      kpi: 'Indicadores clave',
      steps: 'Pasos',
      compare: 'Comparación',
      timeline: 'Cronología',
      pyramid: 'Pirámide',
      cycle: 'Ciclo',
      radial: 'Radial',
      matrix: 'Matriz',
      target: 'Objetivo y real',
    },
  },
  th: {
    infographic: 'อินโฟกราฟิก',
    kinds: {
      kpi: 'ตัวชี้วัดหลัก',
      steps: 'ขั้นตอน',
      compare: 'การเปรียบเทียบ',
      timeline: 'ไทม์ไลน์',
      pyramid: 'พีระมิด',
      cycle: 'วงจร',
      radial: 'แบบรัศมี',
      matrix: 'เมทริกซ์',
      target: 'เป้าหมายเทียบผลจริง',
    },
  },
  id: {
    infographic: 'Infografis',
    kinds: {
      kpi: 'Indikator utama',
      steps: 'Langkah',
      compare: 'Perbandingan',
      timeline: 'Linimasa',
      pyramid: 'Piramida',
      cycle: 'Siklus',
      radial: 'Radial',
      matrix: 'Matriks',
      target: 'Target dan realisasi',
    },
  },
  ru: {
    infographic: 'Инфографика',
    kinds: {
      kpi: 'Ключевые показатели',
      steps: 'Шаги',
      compare: 'Сравнение',
      timeline: 'Хронология',
      pyramid: 'Пирамида',
      cycle: 'Цикл',
      radial: 'Радиальная схема',
      matrix: 'Матрица',
      target: 'План и факт',
    },
  },
  ar: {
    infographic: 'رسم معلوماتي',
    kinds: {
      kpi: 'مؤشرات رئيسية',
      steps: 'خطوات',
      compare: 'مقارنة',
      timeline: 'خط زمني',
      pyramid: 'هرم',
      cycle: 'دورة',
      radial: 'شكل شعاعي',
      matrix: 'مصفوفة',
      target: 'الهدف مقابل الفعلي',
    },
  },
  pt: {
    infographic: 'Infográfico',
    kinds: {
      kpi: 'Indicadores-chave',
      steps: 'Etapas',
      compare: 'Comparação',
      timeline: 'Linha do tempo',
      pyramid: 'Pirâmide',
      cycle: 'Ciclo',
      radial: 'Radial',
      matrix: 'Matriz',
      target: 'Meta e realizado',
    },
  },
  it: {
    infographic: 'Infografica',
    kinds: {
      kpi: 'Indicatori chiave',
      steps: 'Passaggi',
      compare: 'Confronto',
      timeline: 'Cronologia',
      pyramid: 'Piramide',
      cycle: 'Ciclo',
      radial: 'Radiale',
      matrix: 'Matrice',
      target: 'Obiettivo e risultato',
    },
  },
  pl: {
    infographic: 'Infografika',
    kinds: {
      kpi: 'Kluczowe wskaźniki',
      steps: 'Kroki',
      compare: 'Porównanie',
      timeline: 'Oś czasu',
      pyramid: 'Piramida',
      cycle: 'Cykl',
      radial: 'Układ promienisty',
      matrix: 'Macierz',
      target: 'Cel i wykonanie',
    },
  },
  cs: {
    infographic: 'Infografika',
    kinds: {
      kpi: 'Klíčové ukazatele',
      steps: 'Kroky',
      compare: 'Porovnání',
      timeline: 'Časová osa',
      pyramid: 'Pyramida',
      cycle: 'Cyklus',
      radial: 'Paprskový diagram',
      matrix: 'Matice',
      target: 'Cíl a skutečnost',
    },
  },
  nl: {
    infographic: 'Infographic',
    kinds: {
      kpi: 'Kerncijfers',
      steps: 'Stappen',
      compare: 'Vergelijking',
      timeline: 'Tijdlijn',
      pyramid: 'Piramide',
      cycle: 'Cyclus',
      radial: 'Radiaal',
      matrix: 'Matrix',
      target: 'Doel en realisatie',
    },
  },
  ms: {
    infographic: 'Infografik',
    kinds: {
      kpi: 'Petunjuk utama',
      steps: 'Langkah',
      compare: 'Perbandingan',
      timeline: 'Garis masa',
      pyramid: 'Piramid',
      cycle: 'Kitaran',
      radial: 'Jejarian',
      matrix: 'Matriks',
      target: 'Sasaran dan pencapaian',
    },
  },
  he: {
    infographic: 'אינפוגרפיקה',
    kinds: {
      kpi: 'מדדים מרכזיים',
      steps: 'שלבים',
      compare: 'השוואה',
      timeline: 'ציר זמן',
      pyramid: 'פירמידה',
      cycle: 'מחזור',
      radial: 'תרשים רדיאלי',
      matrix: 'מטריצה',
      target: 'יעד מול ביצוע',
    },
  },
  hi: {
    infographic: 'इन्फ़ोग्राफ़िक',
    kinds: {
      kpi: 'मुख्य संकेतक',
      steps: 'चरण',
      compare: 'तुलना',
      timeline: 'समयरेखा',
      pyramid: 'पिरामिड',
      cycle: 'चक्र',
      radial: 'रेडियल',
      matrix: 'मैट्रिक्स',
      target: 'लक्ष्य बनाम वास्तविक',
    },
  },
  vi: {
    infographic: 'Đồ họa thông tin',
    kinds: {
      kpi: 'Chỉ số chính',
      steps: 'Các bước',
      compare: 'So sánh',
      timeline: 'Dòng thời gian',
      pyramid: 'Kim tự tháp',
      cycle: 'Chu trình',
      radial: 'Hình tỏa tròn',
      matrix: 'Ma trận',
      target: 'Mục tiêu và thực tế',
    },
  },
  tr: {
    infographic: 'İnfografik',
    kinds: {
      kpi: 'Temel göstergeler',
      steps: 'Adımlar',
      compare: 'Karşılaştırma',
      timeline: 'Zaman çizelgesi',
      pyramid: 'Piramit',
      cycle: 'Döngü',
      radial: 'Işınsal',
      matrix: 'Matris',
      target: 'Hedef ve gerçekleşen',
    },
  },
}

/** The group name, such as "인포그래픽 - 단계". */
export function infographicGroupName(
  kind: GroupInfographicKind,
  lang: InfographicPhraseLang,
): string {
  const names = NAMES[lang] ?? NAMES.en
  return `${names.infographic} - ${names.kinds[kind]}`
}

/** Every language the name table holds; a test keeps it equal to the phrase languages. */
export const GROUP_NAME_LANGS = Object.keys(NAMES) as InfographicPhraseLang[]
