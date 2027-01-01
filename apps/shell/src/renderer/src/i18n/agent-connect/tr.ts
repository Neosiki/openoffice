import type { zh } from './zh'

export const tr = {
  title: 'GenOffice’i başka AI programlarından kullanın',
  who: 'Burada diğer AI programları GenOffice’i kullanır.',
  desc: 'Claude Desktop, Claude Code ve Codex gibi AI programları GenOffice ile belge oluşturur, okur ve düzenler. [Bağlan] düğmesi GenOffice’i o programın ayar dosyasına ekler.',
  empty:
    'Bu bilgisayarda AI programı bulunamadı. Bir program kurun, bir kez çalıştırın ve bu sayfayı yeniden açın ya da aşağıdaki “Elle ayarla” seçeneğini kullanın.',
  stateConnected: 'Bağlı',
  stateNotConnected: 'Bağlı değil',
  stateUpdate: 'Bağlı · güncelleme var',
  stateOccupied: 'Başka bir program aynı adı (ieumoffice) kullanıyor',
  stateManual: 'Uygulama bu ayar dosyasını değiştiremiyor; girdiyi kendiniz ekleyin',
  connect: 'Bağlan',
  disconnect: 'Bağlantıyı kes',
  update: 'Güncelle',
  replace: 'Değiştir',
  copySnippet: 'Girdiyi kopyala',
  confirmConnect: '{path} dosyasına bir GenOffice girdisi eklenir.',
  confirmConnectSkill:
    '{path} dosyasına bir GenOffice girdisi eklenir ve beceri {skills} klasörüne kurulur.',
  confirmReplace:
    'Bu ad şu anda {command} komutunu başlatıyor. Değiştirirseniz girdi GenOffice’i başlatır.',
  confirmDisconnect: 'GenOffice girdisi {path} dosyasından kaldırılır. Beceri yerinde kalır.',
  doneRestart:
    'Bağlandı. GenOffice araçlarını görmek için {app} uygulamasını tamamen kapatıp yeniden açın.',
  doneNewChat:
    'Bağlandı. GenOffice araçlarını görmek için {app} içinde yeni bir sohbet (veya pencere) açın.',
  doneRemoved: 'GenOffice, {app} uygulamasından kaldırıldı.',
  failed: 'Değiştirilemedi: {error}',
  checkTitle: 'Bağlantıyı denetle',
  checkDesc:
    'GenOffice sunucusunu bir AI programının yapacağı gibi bir kez başlatır ve yanıt verip vermediğine bakar.',
  checkRun: 'Denetle',
  checkRunning: 'Denetleniyor…',
  checkOk: 'GenOffice sunucusu yanıt veriyor · {n} araç',
  checkTimeout: '30 saniye içinde yanıt gelmedi. Bilgisayar meşgulse biraz sonra yeniden deneyin.',
  checkFailed: 'Sunucu başlatılamadı: {detail}',
  tryTitle: 'İlk olarak şunu deneyin',
  tryDesc: 'Bağlı bir programda yeni bir sohbet açın ve şunu söyleyin:',
  guideLink: 'Her program için kılavuzu görün',
  manualToggle: 'Elle ayarla',
  manualDesc: 'Listede olmayan bir program için ya da ayarları kendiniz girmek istediğinizde.',
  manualSkillTitle: 'Yalnızca beceriyi kur',
  manualMcpTitle: 'MCP ayarlarını kopyala',
} satisfies Record<keyof typeof zh, string>
