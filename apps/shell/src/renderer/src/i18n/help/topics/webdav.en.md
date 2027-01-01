# NAS and WebDAV servers

Connect a NAS or a server that speaks WebDAV, such as Nextcloud, to open its documents in GenOffice. When you save, the document goes back to the server.

## Connecting

1. Turn on WebDAV on the server and find its address.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: install the **WebDAV Server** package on the NAS, then use `https://nas.example.com:5006/documents`
2. Open **Settings ▸ Integrations** and press **Add a server** under WebDAV.
3. Enter the address, your user name and password, then press **Connect**.

If your account uses two-step verification, create an app password on the server and enter that instead.

## When the certificate is not trusted

Many NAS devices sign their own certificate. GenOffice then stops before it sends your password and shows the certificate’s fingerprint. Compare it with the one on your NAS’s own screen and press **Trust this certificate and connect** only if they match. That one certificate is then trusted for that server only. If it changes later, GenOffice stops and asks you again.

## Opening and saving

- Press **WebDAV** in the home sidebar, go to the folder and choose a file.
- Save as usual. After a moment the file is uploaded to the server.
- If someone changed the file on the server after you opened it, you’re asked whether to overwrite it, save a copy beside it, or keep the change on this PC only.
- If an upload fails, your changes stay on this PC and GenOffice tries again, including the next time the app starts.

## Good to know

- An `http://` address sends the password and files readable. Use it only on a network you trust.
- The AI cannot look around the server. It sees only the documents you open or attach.
- FTP and SMB addresses can’t be entered. A folder you connected in your system as a network drive opens like any other folder.
- The mobile app doesn’t have this feature yet.

To disconnect, press **Remove server** in **Settings ▸ Integrations**. The files on the server are not deleted.
