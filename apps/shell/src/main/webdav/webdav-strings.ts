import { createI18n, defineStrings } from '@genoffice/i18n'

/**
 * Text the main process shows for WebDAV: the dialogs about saving a changed
 * file back to the server. `zh` defines the key set.
 */
const zh = {
  dialogTitle: 'WebDAV',
  askChanged: '打开“{name}”之后，它在 WebDAV 服务器上被更改了。',
  askReadOnly: '你无权在 WebDAV 服务器上编辑“{name}”。',
  askGone: '“{name}”已不在 WebDAV 服务器上，或其所在文件夹已不存在。',
  askDetail: '你的更改已保存在这台电脑上。要如何处理服务器上的文件？',
  btnOverwrite: '覆盖服务器上的文件',
  btnCopy: '另存副本到服务器',
  btnLocal: '只保存在这台电脑上',
  copySuffix: '副本',
  noticeCopy: '你的更改已作为“{copyName}”保存到 WebDAV 服务器。',
  noticeUploadFailed:
    '“{name}”未能上传到 WebDAV 服务器。更改已保存在这台电脑上，应用会再次尝试上传。',
  noticeCopyFailed: '无法将“{name}”的副本保存到 WebDAV 服务器。你的更改只保存在这台电脑上。',
  noticeSignIn:
    '服务器拒绝了登录，“{name}”未能上传。更改已保存在这台电脑上，在设置 → 集成中重新输入密码后会再次上传。',
  noticeCertificate:
    '这台电脑不信任服务器的证书，“{name}”未能上传。更改已保存在这台电脑上。请在设置 → 集成中查看该证书。',
  ok: '确定',
}

type Keys = Record<keyof typeof zh, string>

export const WEBDAV_MAIN_STRINGS = defineStrings({
  zh,
  en: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” was changed on the WebDAV server after you opened it.',
    askReadOnly: 'You can’t edit “{name}” on the WebDAV server.',
    askGone: '“{name}” is no longer on the WebDAV server, or its folder is gone.',
    askDetail: 'Your changes are saved on this PC. What should happen on the server?',
    btnOverwrite: 'Overwrite it on the server',
    btnCopy: 'Save a copy to the server',
    btnLocal: 'Keep on this PC only',
    copySuffix: 'copy',
    noticeCopy: 'Your changes were saved to the WebDAV server as “{copyName}”.',
    noticeUploadFailed:
      '“{name}” could not be uploaded to the WebDAV server. Your changes are saved on this PC, and the app will try again.',
    noticeCopyFailed:
      'A copy of “{name}” could not be saved to the WebDAV server. Your changes are on this PC only.',
    noticeSignIn:
      'The server refused the sign-in, so “{name}” was not uploaded. Your changes are saved on this PC and will go up once you enter the password again in Settings → Integrations.',
    noticeCertificate:
      'This PC doesn’t trust the server’s certificate, so “{name}” was not uploaded. Your changes are saved on this PC. Check the certificate in Settings → Integrations.',
    ok: 'OK',
  } satisfies Keys,
  ja: {
    dialogTitle: 'WebDAV',
    askChanged: '「{name}」は開いた後に WebDAV サーバー上で変更されました。',
    askReadOnly: 'WebDAV サーバー上の「{name}」を編集する権限がありません。',
    askGone: '「{name}」は WebDAV サーバーにないか、フォルダーが削除されています。',
    askDetail: '変更はこの PC に保存されています。サーバーではどうしますか？',
    btnOverwrite: 'サーバーのファイルを上書き',
    btnCopy: 'コピーをサーバーに保存',
    btnLocal: 'この PC にだけ保存',
    copySuffix: 'コピー',
    noticeCopy: '変更を WebDAV サーバーに「{copyName}」として保存しました。',
    noticeUploadFailed:
      '「{name}」を WebDAV サーバーにアップロードできませんでした。変更はこの PC に保存されており、アプリが再度アップロードを試みます。',
    noticeCopyFailed:
      '「{name}」のコピーを WebDAV サーバーに保存できませんでした。変更はこの PC にだけあります。',
    noticeSignIn:
      'サーバーがサインインを拒否したため、「{name}」をアップロードできませんでした。変更はこの PC に保存されています。設定 → 連携でパスワードを入力し直すとアップロードします。',
    noticeCertificate:
      'この PC はサーバーの証明書を信頼していないため、「{name}」をアップロードできませんでした。変更はこの PC に保存されています。設定 → 連携で証明書を確認してください。',
    ok: 'OK',
  } satisfies Keys,
  ko: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}”을(를) 연 뒤에 WebDAV 서버에서 누군가 고쳤습니다.',
    askReadOnly: 'WebDAV 서버에서 “{name}”을(를) 고칠 권한이 없습니다.',
    askGone: '“{name}”이(가) WebDAV 서버에 없거나, 들어 있던 폴더가 없어졌습니다.',
    askDetail: '고친 내용은 이 PC에 저장돼 있습니다. 서버는 어떻게 할까요?',
    btnOverwrite: '서버의 파일 덮어쓰기',
    btnCopy: '서버에 사본으로 저장',
    btnLocal: '이 PC에만 저장',
    copySuffix: '사본',
    noticeCopy: '고친 내용을 WebDAV 서버에 “{copyName}”(으)로 저장했습니다.',
    noticeUploadFailed:
      '“{name}”을(를) WebDAV 서버에 올리지 못했습니다. 고친 내용은 이 PC에 저장돼 있고, 앱이 다시 올려 봅니다.',
    noticeCopyFailed:
      '“{name}”의 사본을 WebDAV 서버에 저장하지 못했습니다. 고친 내용은 이 PC에만 있습니다.',
    noticeSignIn:
      '서버가 로그인을 거절해 “{name}”을(를) 올리지 못했습니다. 고친 내용은 이 PC에 저장돼 있고, 설정 → 연동에서 비밀번호를 다시 입력하면 올립니다.',
    noticeCertificate:
      '이 PC가 서버의 인증서를 믿지 않아 “{name}”을(를) 올리지 못했습니다. 고친 내용은 이 PC에 저장돼 있습니다. 설정 → 연동에서 인증서를 확인하세요.',
    ok: '확인',
  } satisfies Keys,
  fr: {
    dialogTitle: 'WebDAV',
    askChanged: '« {name} » a été modifié sur le serveur WebDAV après son ouverture.',
    askReadOnly: 'Vous ne pouvez pas modifier « {name} » sur le serveur WebDAV.',
    askGone: "« {name} » n'est plus sur le serveur WebDAV, ou son dossier a disparu.",
    askDetail: 'Vos modifications sont enregistrées sur ce PC. Que faire sur le serveur ?',
    btnOverwrite: 'Le remplacer sur le serveur',
    btnCopy: 'Enregistrer une copie sur le serveur',
    btnLocal: 'Garder sur ce PC uniquement',
    copySuffix: 'copie',
    noticeCopy: 'Vos modifications ont été enregistrées sur le serveur WebDAV sous « {copyName} ».',
    noticeUploadFailed:
      "« {name} » n'a pas pu être envoyé au serveur WebDAV. Vos modifications sont enregistrées sur ce PC, et l'application réessaiera.",
    noticeCopyFailed:
      'Impossible d’enregistrer une copie de « {name} » sur le serveur WebDAV. Vos modifications sont uniquement sur ce PC.',
    noticeSignIn:
      'Le serveur a refusé la connexion : « {name} » n’a pas été envoyé. Vos modifications sont enregistrées sur ce PC et partiront dès que vous aurez ressaisi le mot de passe dans Paramètres → Intégrations.',
    noticeCertificate:
      'Ce PC ne fait pas confiance au certificat du serveur : « {name} » n’a pas été envoyé. Vos modifications sont enregistrées sur ce PC. Vérifiez le certificat dans Paramètres → Intégrations.',
    ok: 'OK',
  } satisfies Keys,
  de: {
    dialogTitle: 'WebDAV',
    askChanged: '„{name}“ wurde auf dem WebDAV-Server geändert, nachdem Sie es geöffnet haben.',
    askReadOnly: 'Sie dürfen „{name}“ auf dem WebDAV-Server nicht bearbeiten.',
    askGone: '„{name}“ ist nicht mehr auf dem WebDAV-Server, oder der Ordner existiert nicht mehr.',
    askDetail: 'Ihre Änderungen sind auf diesem PC gespeichert. Was soll auf dem Server geschehen?',
    btnOverwrite: 'Auf dem Server überschreiben',
    btnCopy: 'Kopie auf dem Server speichern',
    btnLocal: 'Nur auf diesem PC behalten',
    copySuffix: 'Kopie',
    noticeCopy: 'Ihre Änderungen wurden als „{copyName}“ auf dem WebDAV-Server gespeichert.',
    noticeUploadFailed:
      '„{name}“ konnte nicht auf den WebDAV-Server hochgeladen werden. Ihre Änderungen sind auf diesem PC gespeichert, die App versucht es erneut.',
    noticeCopyFailed:
      'Eine Kopie von „{name}“ konnte nicht auf dem WebDAV-Server gespeichert werden. Ihre Änderungen sind nur auf diesem PC.',
    noticeSignIn:
      'Der Server hat die Anmeldung abgelehnt, „{name}“ wurde nicht hochgeladen. Ihre Änderungen sind auf diesem PC gespeichert und werden hochgeladen, sobald Sie das Passwort unter Einstellungen → Integrationen neu eingeben.',
    noticeCertificate:
      'Dieser PC vertraut dem Zertifikat des Servers nicht, „{name}“ wurde nicht hochgeladen. Ihre Änderungen sind auf diesem PC gespeichert. Prüfen Sie das Zertifikat unter Einstellungen → Integrationen.',
    ok: 'OK',
  } satisfies Keys,
  es: {
    dialogTitle: 'WebDAV',
    askChanged: '«{name}» se modificó en el servidor WebDAV después de abrirlo.',
    askReadOnly: 'No puedes editar «{name}» en el servidor WebDAV.',
    askGone: '«{name}» ya no está en el servidor WebDAV, o su carpeta ya no existe.',
    askDetail: 'Tus cambios están guardados en este PC. ¿Qué hacer en el servidor?',
    btnOverwrite: 'Sobrescribirlo en el servidor',
    btnCopy: 'Guardar una copia en el servidor',
    btnLocal: 'Conservar solo en este PC',
    copySuffix: 'copia',
    noticeCopy: 'Tus cambios se guardaron en el servidor WebDAV como «{copyName}».',
    noticeUploadFailed:
      'No se pudo subir «{name}» al servidor WebDAV. Tus cambios están guardados en este PC y la aplicación lo intentará de nuevo.',
    noticeCopyFailed:
      'No se pudo guardar una copia de «{name}» en el servidor WebDAV. Tus cambios están solo en este PC.',
    noticeSignIn:
      'El servidor rechazó el inicio de sesión y «{name}» no se subió. Tus cambios están guardados en este PC y se subirán cuando vuelvas a introducir la contraseña en Ajustes → Integraciones.',
    noticeCertificate:
      'Este PC no confía en el certificado del servidor y «{name}» no se subió. Tus cambios están guardados en este PC. Revisa el certificado en Ajustes → Integraciones.',
    ok: 'Aceptar',
  } satisfies Keys,
  th: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” ถูกแก้ไขบนเซิร์ฟเวอร์ WebDAV หลังจากที่คุณเปิดไฟล์',
    askReadOnly: 'คุณไม่มีสิทธิ์แก้ไข “{name}” บนเซิร์ฟเวอร์ WebDAV',
    askGone: '“{name}” ไม่อยู่บนเซิร์ฟเวอร์ WebDAV แล้ว หรือโฟลเดอร์ของไฟล์หายไป',
    askDetail:
      'การเปลี่ยนแปลงของคุณบันทึกไว้ในพีซีเครื่องนี้แล้ว ต้องการให้ทำอย่างไรกับเซิร์ฟเวอร์',
    btnOverwrite: 'เขียนทับไฟล์บนเซิร์ฟเวอร์',
    btnCopy: 'บันทึกสำเนาไปยังเซิร์ฟเวอร์',
    btnLocal: 'เก็บไว้ในพีซีเครื่องนี้เท่านั้น',
    copySuffix: 'สำเนา',
    noticeCopy: 'บันทึกการเปลี่ยนแปลงของคุณไปยังเซิร์ฟเวอร์ WebDAV เป็น “{copyName}” แล้ว',
    noticeUploadFailed:
      'อัปโหลด “{name}” ไปยังเซิร์ฟเวอร์ WebDAV ไม่สำเร็จ การเปลี่ยนแปลงบันทึกไว้ในพีซีเครื่องนี้แล้ว และแอปจะลองอัปโหลดอีกครั้ง',
    noticeCopyFailed:
      'บันทึกสำเนาของ “{name}” ไปยังเซิร์ฟเวอร์ WebDAV ไม่ได้ การแก้ไขของคุณอยู่ในพีซีเครื่องนี้เท่านั้น',
    noticeSignIn:
      'เซิร์ฟเวอร์ปฏิเสธการลงชื่อเข้าใช้ จึงไม่ได้อัปโหลด “{name}” การแก้ไขของคุณบันทึกอยู่ในพีซีเครื่องนี้ และจะอัปโหลดเมื่อคุณกรอกรหัสผ่านอีกครั้งที่ การตั้งค่า → การเชื่อมต่อ',
    noticeCertificate:
      'พีซีเครื่องนี้ไม่เชื่อถือใบรับรองของเซิร์ฟเวอร์ จึงไม่ได้อัปโหลด “{name}” การแก้ไขของคุณบันทึกอยู่ในพีซีเครื่องนี้ โปรดตรวจสอบใบรับรองที่ การตั้งค่า → การเชื่อมต่อ',
    ok: 'ตกลง',
  } satisfies Keys,
  id: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” diubah di server WebDAV setelah Anda membukanya.',
    askReadOnly: 'Anda tidak dapat mengedit “{name}” di server WebDAV.',
    askGone: '“{name}” sudah tidak ada di server WebDAV, atau foldernya sudah hilang.',
    askDetail: 'Perubahan Anda tersimpan di PC ini. Apa yang harus dilakukan di server?',
    btnOverwrite: 'Timpa file di server',
    btnCopy: 'Simpan salinan ke server',
    btnLocal: 'Simpan hanya di PC ini',
    copySuffix: 'salinan',
    noticeCopy: 'Perubahan Anda disimpan ke server WebDAV sebagai “{copyName}”.',
    noticeUploadFailed:
      '“{name}” tidak dapat diunggah ke server WebDAV. Perubahan Anda tersimpan di PC ini, dan aplikasi akan mencoba lagi.',
    noticeCopyFailed:
      'Salinan “{name}” tidak dapat disimpan ke server WebDAV. Perubahan Anda hanya ada di PC ini.',
    noticeSignIn:
      'Server menolak login, jadi “{name}” tidak diunggah. Perubahan Anda tersimpan di PC ini dan akan diunggah setelah Anda memasukkan lagi kata sandi di Pengaturan → Integrasi.',
    noticeCertificate:
      'PC ini tidak memercayai sertifikat server, jadi “{name}” tidak diunggah. Perubahan Anda tersimpan di PC ini. Periksa sertifikat di Pengaturan → Integrasi.',
    ok: 'OK',
  } satisfies Keys,
  ru: {
    dialogTitle: 'WebDAV',
    askChanged: 'Файл «{name}» был изменён на сервере WebDAV после того, как вы его открыли.',
    askReadOnly: 'У вас нет прав на редактирование «{name}» на сервере WebDAV.',
    askGone: 'Файла «{name}» больше нет на сервере WebDAV, или его папка удалена.',
    askDetail: 'Ваши изменения сохранены на этом ПК. Что сделать на сервере?',
    btnOverwrite: 'Перезаписать файл на сервере',
    btnCopy: 'Сохранить копию на сервере',
    btnLocal: 'Оставить только на этом ПК',
    copySuffix: 'копия',
    noticeCopy: 'Ваши изменения сохранены на сервере WebDAV как «{copyName}».',
    noticeUploadFailed:
      'Не удалось загрузить «{name}» на сервер WebDAV. Изменения сохранены на этом ПК, приложение попробует ещё раз.',
    noticeCopyFailed:
      'Не удалось сохранить копию «{name}» на сервере WebDAV. Ваши изменения есть только на этом ПК.',
    noticeSignIn:
      'Сервер отклонил вход, поэтому «{name}» не загружен. Изменения сохранены на этом ПК и будут загружены, когда вы снова введёте пароль в Настройки → Интеграции.',
    noticeCertificate:
      'Этот ПК не доверяет сертификату сервера, поэтому «{name}» не загружен. Изменения сохранены на этом ПК. Проверьте сертификат в Настройки → Интеграции.',
    ok: 'ОК',
  } satisfies Keys,
  ar: {
    dialogTitle: 'WebDAV',
    askChanged: 'تم تغيير «{name}» على خادم WebDAV بعد أن فتحته.',
    askReadOnly: 'لا يمكنك تعديل «{name}» على خادم WebDAV.',
    askGone: 'لم يعد «{name}» موجودًا على خادم WebDAV، أو أن مجلده لم يعد موجودًا.',
    askDetail: 'تم حفظ تغييراتك على هذا الكمبيوتر. ماذا تريد أن يحدث على الخادم؟',
    btnOverwrite: 'استبدال الملف على الخادم',
    btnCopy: 'حفظ نسخة على الخادم',
    btnLocal: 'الاحتفاظ على هذا الكمبيوتر فقط',
    copySuffix: 'نسخة',
    noticeCopy: 'تم حفظ تغييراتك على خادم WebDAV باسم «{copyName}».',
    noticeUploadFailed:
      'تعذّر رفع «{name}» إلى خادم WebDAV. تغييراتك محفوظة على هذا الكمبيوتر وسيعيد التطبيق المحاولة.',
    noticeCopyFailed:
      'تعذّر حفظ نسخة من «{name}» على خادم WebDAV. تغييراتك موجودة على هذا الكمبيوتر فقط.',
    noticeSignIn:
      'رفض الخادم تسجيل الدخول، فلم يُرفع «{name}». تغييراتك محفوظة على هذا الكمبيوتر، وستُرفع بعد إدخال كلمة المرور مجددًا في الإعدادات ← التكاملات.',
    noticeCertificate:
      'لا يثق هذا الكمبيوتر بشهادة الخادم، فلم يُرفع «{name}». تغييراتك محفوظة على هذا الكمبيوتر. تحقق من الشهادة في الإعدادات ← التكاملات.',
    ok: 'موافق',
  } satisfies Keys,
  pt: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” foi alterado no servidor WebDAV depois de você abri-lo.',
    askReadOnly: 'Você não pode editar “{name}” no servidor WebDAV.',
    askGone: '“{name}” não está mais no servidor WebDAV, ou a pasta dele não existe mais.',
    askDetail: 'Suas alterações estão salvas neste PC. O que fazer no servidor?',
    btnOverwrite: 'Substituir no servidor',
    btnCopy: 'Salvar uma cópia no servidor',
    btnLocal: 'Manter somente neste PC',
    copySuffix: 'cópia',
    noticeCopy: 'Suas alterações foram salvas no servidor WebDAV como “{copyName}”.',
    noticeUploadFailed:
      'Não foi possível enviar “{name}” ao servidor WebDAV. Suas alterações estão salvas neste PC e o aplicativo tentará novamente.',
    noticeCopyFailed:
      'Não foi possível salvar uma cópia de “{name}” no servidor WebDAV. Suas alterações estão somente neste PC.',
    noticeSignIn:
      'O servidor recusou o login e “{name}” não foi enviado. Suas alterações estão salvas neste PC e serão enviadas quando você digitar a senha de novo em Configurações → Integrações.',
    noticeCertificate:
      'Este PC não confia no certificado do servidor e “{name}” não foi enviado. Suas alterações estão salvas neste PC. Verifique o certificado em Configurações → Integrações.',
    ok: 'OK',
  } satisfies Keys,
  it: {
    dialogTitle: 'WebDAV',
    askChanged: '«{name}» è stato modificato sul server WebDAV dopo la sua apertura.',
    askReadOnly: 'Non puoi modificare «{name}» sul server WebDAV.',
    askGone: '«{name}» non è più sul server WebDAV, oppure la sua cartella non esiste più.',
    askDetail: 'Le tue modifiche sono salvate su questo PC. Cosa fare sul server?',
    btnOverwrite: 'Sovrascrivi sul server',
    btnCopy: 'Salva una copia sul server',
    btnLocal: 'Tieni solo su questo PC',
    copySuffix: 'copia',
    noticeCopy: 'Le tue modifiche sono state salvate sul server WebDAV come «{copyName}».',
    noticeUploadFailed:
      'Impossibile caricare «{name}» sul server WebDAV. Le tue modifiche sono salvate su questo PC e l’app riproverà.',
    noticeCopyFailed:
      'Impossibile salvare una copia di “{name}” sul server WebDAV. Le modifiche sono solo su questo PC.',
    noticeSignIn:
      'Il server ha rifiutato l’accesso e “{name}” non è stato caricato. Le modifiche sono salvate su questo PC e verranno caricate quando reinserirai la password in Impostazioni → Integrazioni.',
    noticeCertificate:
      'Questo PC non considera attendibile il certificato del server e “{name}” non è stato caricato. Le modifiche sono salvate su questo PC. Controlla il certificato in Impostazioni → Integrazioni.',
    ok: 'OK',
  } satisfies Keys,
  pl: {
    dialogTitle: 'WebDAV',
    askChanged: 'Plik „{name}” został zmieniony na serwerze WebDAV po jego otwarciu.',
    askReadOnly: 'Nie możesz edytować „{name}” na serwerze WebDAV.',
    askGone: 'Pliku „{name}” nie ma już na serwerze WebDAV albo jego folder został usunięty.',
    askDetail: 'Twoje zmiany są zapisane na tym komputerze. Co zrobić na serwerze?',
    btnOverwrite: 'Nadpisz plik na serwerze',
    btnCopy: 'Zapisz kopię na serwerze',
    btnLocal: 'Zachowaj tylko na tym komputerze',
    copySuffix: 'kopia',
    noticeCopy: 'Twoje zmiany zapisano na serwerze WebDAV jako „{copyName}”.',
    noticeUploadFailed:
      'Nie udało się przesłać „{name}” na serwer WebDAV. Zmiany są zapisane na tym komputerze, a aplikacja spróbuje ponownie.',
    noticeCopyFailed:
      'Nie udało się zapisać kopii „{name}” na serwerze WebDAV. Zmiany są tylko na tym komputerze.',
    noticeSignIn:
      'Serwer odrzucił logowanie, więc „{name}” nie został przesłany. Zmiany są zapisane na tym komputerze i zostaną przesłane po ponownym wpisaniu hasła w Ustawienia → Integracje.',
    noticeCertificate:
      'Ten komputer nie ufa certyfikatowi serwera, więc „{name}” nie został przesłany. Zmiany są zapisane na tym komputerze. Sprawdź certyfikat w Ustawienia → Integracje.',
    ok: 'OK',
  } satisfies Keys,
  cs: {
    dialogTitle: 'WebDAV',
    askChanged: 'Soubor „{name}“ byl na serveru WebDAV změněn po jeho otevření.',
    askReadOnly: 'Soubor „{name}“ na serveru WebDAV nemůžete upravovat.',
    askGone: 'Soubor „{name}“ už na serveru WebDAV není, nebo jeho složka zmizela.',
    askDetail: 'Vaše změny jsou uloženy v tomto počítači. Co udělat na serveru?',
    btnOverwrite: 'Přepsat soubor na serveru',
    btnCopy: 'Uložit kopii na server',
    btnLocal: 'Ponechat jen v tomto počítači',
    copySuffix: 'kopie',
    noticeCopy: 'Vaše změny byly uloženy na server WebDAV jako „{copyName}“.',
    noticeUploadFailed:
      'Soubor „{name}“ se nepodařilo nahrát na server WebDAV. Změny jsou uloženy v tomto počítači a aplikace to zkusí znovu.',
    noticeCopyFailed:
      'Kopii souboru „{name}“ se nepodařilo uložit na server WebDAV. Vaše změny jsou jen v tomto počítači.',
    noticeSignIn:
      'Server odmítl přihlášení, takže se soubor „{name}“ nenahrál. Změny jsou uložené v tomto počítači a nahrají se, jakmile znovu zadáte heslo v Nastavení → Integrace.',
    noticeCertificate:
      'Tento počítač nedůvěřuje certifikátu serveru, takže se soubor „{name}“ nenahrál. Změny jsou uložené v tomto počítači. Zkontrolujte certifikát v Nastavení → Integrace.',
    ok: 'OK',
  } satisfies Keys,
  nl: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” is op de WebDAV-server gewijzigd nadat u het opende.',
    askReadOnly: 'U mag “{name}” op de WebDAV-server niet bewerken.',
    askGone: '“{name}” staat niet meer op de WebDAV-server, of de map bestaat niet meer.',
    askDetail: 'Uw wijzigingen zijn op deze pc opgeslagen. Wat moet er op de server gebeuren?',
    btnOverwrite: 'Overschrijven op de server',
    btnCopy: 'Kopie op de server opslaan',
    btnLocal: 'Alleen op deze pc bewaren',
    copySuffix: 'kopie',
    noticeCopy: 'Uw wijzigingen zijn als “{copyName}” op de WebDAV-server opgeslagen.',
    noticeUploadFailed:
      '“{name}” kon niet naar de WebDAV-server worden geüpload. Uw wijzigingen zijn op deze pc opgeslagen en de app probeert het opnieuw.',
    noticeCopyFailed:
      'Er kon geen kopie van “{name}” op de WebDAV-server worden opgeslagen. Uw wijzigingen staan alleen op deze pc.',
    noticeSignIn:
      'De server weigerde de aanmelding, dus “{name}” is niet geüpload. Uw wijzigingen staan op deze pc en worden geüpload zodra u het wachtwoord opnieuw invoert via Instellingen → Integraties.',
    noticeCertificate:
      'Deze pc vertrouwt het certificaat van de server niet, dus “{name}” is niet geüpload. Uw wijzigingen staan op deze pc. Controleer het certificaat via Instellingen → Integraties.',
    ok: 'OK',
  } satisfies Keys,
  ms: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” telah diubah pada pelayan WebDAV selepas anda membukanya.',
    askReadOnly: 'Anda tidak boleh mengedit “{name}” pada pelayan WebDAV.',
    askGone: '“{name}” tiada lagi pada pelayan WebDAV, atau foldernya telah hilang.',
    askDetail: 'Perubahan anda disimpan pada PC ini. Apa yang perlu dilakukan pada pelayan?',
    btnOverwrite: 'Tulis ganti fail pada pelayan',
    btnCopy: 'Simpan salinan ke pelayan',
    btnLocal: 'Simpan pada PC ini sahaja',
    copySuffix: 'salinan',
    noticeCopy: 'Perubahan anda disimpan ke pelayan WebDAV sebagai “{copyName}”.',
    noticeUploadFailed:
      '“{name}” tidak dapat dimuat naik ke pelayan WebDAV. Perubahan anda disimpan pada PC ini, dan aplikasi akan mencuba lagi.',
    noticeCopyFailed:
      'Salinan “{name}” tidak dapat disimpan ke pelayan WebDAV. Perubahan anda hanya ada pada PC ini.',
    noticeSignIn:
      'Pelayan menolak log masuk, jadi “{name}” tidak dimuat naik. Perubahan anda disimpan pada PC ini dan akan dimuat naik selepas anda memasukkan semula kata laluan dalam Tetapan → Integrasi.',
    noticeCertificate:
      'PC ini tidak mempercayai sijil pelayan, jadi “{name}” tidak dimuat naik. Perubahan anda disimpan pada PC ini. Semak sijil dalam Tetapan → Integrasi.',
    ok: 'OK',
  } satisfies Keys,
  he: {
    dialogTitle: 'WebDAV',
    askChanged: 'הקובץ “{name}” שונה בשרת WebDAV לאחר שפתחת אותו.',
    askReadOnly: 'אין לך הרשאה לערוך את “{name}” בשרת WebDAV.',
    askGone: 'הקובץ “{name}” כבר לא נמצא בשרת WebDAV, או שהתיקייה שלו נמחקה.',
    askDetail: 'השינויים שלך נשמרו במחשב זה. מה לעשות בשרת?',
    btnOverwrite: 'להחליף את הקובץ בשרת',
    btnCopy: 'לשמור עותק בשרת',
    btnLocal: 'להשאיר במחשב זה בלבד',
    copySuffix: 'עותק',
    noticeCopy: 'השינויים שלך נשמרו בשרת WebDAV בשם “{copyName}”.',
    noticeUploadFailed:
      'לא ניתן היה להעלות את “{name}” לשרת WebDAV. השינויים שלך נשמרו במחשב זה והאפליקציה תנסה שוב.',
    noticeCopyFailed:
      'לא ניתן היה לשמור עותק של “{name}” בשרת WebDAV. השינויים שלך נמצאים רק במחשב זה.',
    noticeSignIn:
      'השרת דחה את ההתחברות ולכן “{name}” לא הועלה. השינויים שמורים במחשב זה ויועלו לאחר שתזין שוב את הסיסמה בהגדרות ← אינטגרציות.',
    noticeCertificate:
      'מחשב זה אינו סומך על האישור של השרת ולכן “{name}” לא הועלה. השינויים שמורים במחשב זה. בדוק את האישור בהגדרות ← אינטגרציות.',
    ok: 'אישור',
  } satisfies Keys,
  hi: {
    dialogTitle: 'WebDAV',
    askChanged: 'आपके “{name}” खोलने के बाद WebDAV सर्वर पर वह बदल दी गई।',
    askReadOnly: 'आप WebDAV सर्वर पर “{name}” को संपादित नहीं कर सकते।',
    askGone: '“{name}” अब WebDAV सर्वर पर नहीं है, या उसका फ़ोल्डर हट चुका है।',
    askDetail: 'आपके बदलाव इस PC पर सहेजे हुए हैं। सर्वर पर क्या किया जाए?',
    btnOverwrite: 'सर्वर की फ़ाइल को अधिलेखित करें',
    btnCopy: 'सर्वर पर प्रतिलिपि सहेजें',
    btnLocal: 'केवल इस PC पर रखें',
    copySuffix: 'प्रतिलिपि',
    noticeCopy: 'आपके बदलाव WebDAV सर्वर पर “{copyName}” के रूप में सहेजे गए।',
    noticeUploadFailed:
      '“{name}” को WebDAV सर्वर पर अपलोड नहीं किया जा सका। आपके बदलाव इस PC पर सहेजे हैं, और ऐप दोबारा कोशिश करेगा।',
    noticeCopyFailed:
      '“{name}” की प्रति WebDAV सर्वर पर सहेजी नहीं जा सकी। आपके बदलाव सिर्फ़ इस PC पर हैं।',
    noticeSignIn:
      'सर्वर ने साइन-इन अस्वीकार कर दिया, इसलिए “{name}” अपलोड नहीं हुई। आपके बदलाव इस PC पर सहेजे हैं और सेटिंग → इंटीग्रेशन में पासवर्ड फिर दर्ज करने पर अपलोड होंगे।',
    noticeCertificate:
      'यह PC सर्वर के प्रमाणपत्र पर भरोसा नहीं करता, इसलिए “{name}” अपलोड नहीं हुई। आपके बदलाव इस PC पर सहेजे हैं। सेटिंग → इंटीग्रेशन में प्रमाणपत्र जाँचें।',
    ok: 'ठीक है',
  } satisfies Keys,
  'zh-TW': {
    dialogTitle: 'WebDAV',
    askChanged: '開啟「{name}」之後，它在 WebDAV 伺服器上被更改了。',
    askReadOnly: '你無權在 WebDAV 伺服器上編輯「{name}」。',
    askGone: '「{name}」已不在 WebDAV 伺服器上，或其所在資料夾已不存在。',
    askDetail: '你的變更已儲存在這台電腦上。要如何處理伺服器上的檔案？',
    btnOverwrite: '覆寫伺服器上的檔案',
    btnCopy: '另存副本到伺服器',
    btnLocal: '只儲存在這台電腦上',
    copySuffix: '副本',
    noticeCopy: '你的變更已作為「{copyName}」儲存到 WebDAV 伺服器。',
    noticeUploadFailed:
      '「{name}」未能上傳到 WebDAV 伺服器。變更已儲存在這台電腦上，應用程式會再次嘗試上傳。',
    noticeCopyFailed: '無法將「{name}」的副本儲存到 WebDAV 伺服器。你的變更只儲存在這台電腦上。',
    noticeSignIn:
      '伺服器拒絕了登入，「{name}」未能上傳。變更已儲存在這台電腦上，在設定 → 整合中重新輸入密碼後會再次上傳。',
    noticeCertificate:
      '這台電腦不信任伺服器的憑證，「{name}」未能上傳。變更已儲存在這台電腦上。請在設定 → 整合中檢視該憑證。',
    ok: '確定',
  } satisfies Keys,
  vi: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}” đã bị thay đổi trên máy chủ WebDAV sau khi bạn mở nó.',
    askReadOnly: 'Bạn không thể chỉnh sửa “{name}” trên máy chủ WebDAV.',
    askGone: '“{name}” không còn trên máy chủ WebDAV, hoặc thư mục của nó đã mất.',
    askDetail: 'Thay đổi của bạn đã được lưu trên PC này. Cần làm gì trên máy chủ?',
    btnOverwrite: 'Ghi đè tệp trên máy chủ',
    btnCopy: 'Lưu một bản sao lên máy chủ',
    btnLocal: 'Chỉ giữ trên PC này',
    copySuffix: 'bản sao',
    noticeCopy: 'Thay đổi của bạn đã được lưu lên máy chủ WebDAV với tên “{copyName}”.',
    noticeUploadFailed:
      'Không thể tải “{name}” lên máy chủ WebDAV. Thay đổi của bạn đã được lưu trên PC này và ứng dụng sẽ thử lại.',
    noticeCopyFailed:
      'Không thể lưu bản sao của “{name}” lên máy chủ WebDAV. Thay đổi của bạn chỉ có trên PC này.',
    noticeSignIn:
      'Máy chủ từ chối đăng nhập nên “{name}” chưa được tải lên. Thay đổi của bạn đã lưu trên PC này và sẽ được tải lên khi bạn nhập lại mật khẩu trong Cài đặt → Tích hợp.',
    noticeCertificate:
      'PC này không tin cậy chứng chỉ của máy chủ nên “{name}” chưa được tải lên. Thay đổi của bạn đã lưu trên PC này. Hãy kiểm tra chứng chỉ trong Cài đặt → Tích hợp.',
    ok: 'OK',
  } satisfies Keys,
  tr: {
    dialogTitle: 'WebDAV',
    askChanged: '“{name}”, siz açtıktan sonra WebDAV sunucusunda değiştirildi.',
    askReadOnly: 'WebDAV sunucusunda “{name}” dosyasını düzenleme izniniz yok.',
    askGone: '“{name}” artık WebDAV sunucusunda yok veya klasörü silinmiş.',
    askDetail: 'Değişiklikleriniz bu bilgisayara kaydedildi. Sunucuda ne yapılsın?',
    btnOverwrite: 'Sunucudaki dosyanın üzerine yaz',
    btnCopy: 'Sunucuya bir kopya kaydet',
    btnLocal: 'Yalnızca bu bilgisayarda tut',
    copySuffix: 'kopya',
    noticeCopy: 'Değişiklikleriniz WebDAV sunucusuna “{copyName}” olarak kaydedildi.',
    noticeUploadFailed:
      '“{name}” WebDAV sunucusuna yüklenemedi. Değişiklikleriniz bu bilgisayara kaydedildi ve uygulama yeniden deneyecek.',
    noticeCopyFailed:
      '“{name}” dosyasının kopyası WebDAV sunucusuna kaydedilemedi. Değişiklikleriniz yalnızca bu bilgisayarda.',
    noticeSignIn:
      'Sunucu oturum açmayı reddettiği için “{name}” yüklenmedi. Değişiklikleriniz bu bilgisayarda kayıtlı; Ayarlar → Entegrasyonlar bölümünde parolayı yeniden girdiğinizde yüklenecek.',
    noticeCertificate:
      'Bu bilgisayar sunucunun sertifikasına güvenmediği için “{name}” yüklenmedi. Değişiklikleriniz bu bilgisayarda kayıtlı. Sertifikayı Ayarlar → Entegrasyonlar bölümünde denetleyin.',
    ok: 'Tamam',
  } satisfies Keys,
})

export const webdavText = createI18n(WEBDAV_MAIN_STRINGS)

/** "report (copy).docx": the suffix goes before the extension */
export function copyFileName(name: string, suffix: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (${suffix})${name.slice(dot)}` : `${name} (${suffix})`
}
