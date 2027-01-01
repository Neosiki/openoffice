# NAS et serveurs WebDAV

Connectez un NAS ou un serveur compatible WebDAV, comme Nextcloud, pour ouvrir ses documents dans GenOffice. Quand vous enregistrez, le document retourne sur le serveur.

## Se connecter

1. Activez WebDAV sur le serveur et relevez son adresse.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: installez le paquet **WebDAV Server** sur le NAS, puis utilisez `https://nas.example.com:5006/documents`
2. Ouvrez **Paramètres ▸ Intégrations** et appuyez sur **Ajouter un serveur** sous WebDAV.
3. Saisissez l’adresse, votre nom d’utilisateur et votre mot de passe, puis appuyez sur **Connecter**.

Si votre compte utilise la validation en deux étapes, créez un mot de passe d’application sur le serveur et saisissez-le.

## Quand le certificat n’est pas reconnu

Beaucoup de NAS signent eux-mêmes leur certificat. GenOffice s’arrête alors avant d’envoyer votre mot de passe et affiche l’empreinte du certificat. Comparez-la avec celle affichée par votre NAS et n’appuyez sur **Faire confiance et se connecter** que si elles sont identiques. Seul ce certificat est alors accepté, pour ce serveur uniquement. S’il change plus tard, GenOffice s’arrête et vous redemande.

## Ouvrir et enregistrer

- Appuyez sur **WebDAV** dans la barre latérale de l’accueil, ouvrez le dossier et choisissez un fichier.
- Enregistrez comme d’habitude. Peu après, le fichier est envoyé sur le serveur.
- Si quelqu’un a modifié le fichier sur le serveur après son ouverture, vous choisissez de le remplacer, d’enregistrer une copie à côté ou de garder la modification sur ce PC uniquement.
- Si un envoi échoue, vos modifications restent sur ce PC et GenOffice réessaie, y compris au prochain démarrage de l’application.

## Bon à savoir

- Une adresse `http://` envoie le mot de passe et les fichiers en clair. Utilisez-la uniquement sur un réseau de confiance.
- L’IA ne peut pas parcourir le serveur. Elle ne voit que les documents que vous ouvrez ou joignez.
- Les adresses FTP et SMB ne sont pas acceptées. Un dossier connecté comme lecteur réseau dans votre système s’ouvre comme n’importe quel dossier.
- L’application mobile ne propose pas encore cette fonction.

Pour déconnecter, appuyez sur **Supprimer le serveur** dans **Paramètres ▸ Intégrations**. Les fichiers du serveur ne sont pas supprimés.
