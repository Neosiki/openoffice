# NAS e servidores WebDAV

Conecte um NAS ou um servidor compatível com WebDAV, como o Nextcloud, para abrir os documentos dele no GenOffice. Ao salvar, o documento volta para o servidor.

## Conectar

1. Ative o WebDAV no servidor e localize o endereço.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: instale o pacote **WebDAV Server** no NAS e use `https://nas.example.com:5006/documents`
2. Abra **Configurações ▸ Integrações** e pressione **Adicionar servidor** em WebDAV.
3. Digite o endereço, o nome de usuário e a senha e pressione **Conectar**.

Se a sua conta usa verificação em duas etapas, crie uma senha de aplicativo no servidor e digite essa senha.

## Quando o certificado não é confiável

Muitos NAS assinam o próprio certificado. Nesse caso, o GenOffice para antes de enviar a senha e mostra a impressão digital do certificado. Compare-a com a exibida na tela do seu NAS e pressione **Confiar neste certificado e conectar** somente se forem iguais. Só esse certificado passa a ser confiável, apenas para esse servidor. Se ele mudar depois, o GenOffice para e pergunta de novo.

## Abrir e salvar

- Pressione **WebDAV** na barra lateral do início, entre na pasta e escolha um arquivo.
- Salve normalmente. Pouco depois, o arquivo é enviado ao servidor.
- Se alguém alterou o arquivo no servidor depois que você o abriu, você escolhe entre substituí-lo, salvar uma cópia ao lado ou manter a alteração somente neste PC.
- Se um envio falhar, suas alterações ficam neste PC e o GenOffice tenta de novo, inclusive na próxima vez que o aplicativo for aberto.

## Bom saber

- Um endereço `http://` envia a senha e os arquivos de forma legível. Use-o somente em uma rede confiável.
- A IA não pode navegar no servidor. Ela vê apenas os documentos que você abre ou anexa.
- Não é possível digitar endereços FTP e SMB. Uma pasta conectada no sistema como unidade de rede abre como qualquer outra.
- O aplicativo móvel ainda não tem esse recurso.

Para desconectar, pressione **Remover servidor** em **Configurações ▸ Integrações**. Os arquivos no servidor não são excluídos.
