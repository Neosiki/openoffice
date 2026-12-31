# Le panneau d’assistant IA

Chaque éditeur peut appeler le panneau IA: sélectionnez quelque chose, donnez une instruction, regardez le résultat en flux.

## L’ouvrir et s’en servir

- Le panneau a besoin d’une IA connectée. Si aucune ne l’est, il affiche les cartes de connexion au lieu d’une erreur ; voir [Connexion par abonnement](help://subscription).
- Entrées: le **bouton IA** du ruban de chaque éditeur, **Demander à l’IA** dans les menus contextuels, ou Demander à l’IA sur la barre de marquage.
- Décrivez la tâche en langage naturel (réécrire ceci / transformer cette colonne en pourcentages / remettre cette page en page…) et appuyez sur Entrée.
- Les réponses sont rendues **en flux**; lorsque l’IA a besoin d’outils (lire le document, le modifier), elle les exécute et continue jusqu’au bout.
- **Arrêter**: interrompez le tour en cours à tout moment.
- **File d'attente** : pendant qu'une réponse arrive, Entrée met votre message en file plutôt que de le jeter — une bande au-dessus de la saisie les compte ; ouvrez-la pour modifier, retirer, réordonner, mettre en pause ou vider. Le message suivant part tout seul à la fin du tour ; Échap arrête toujours le tour.

## Dicter au lieu de taper

Ce que vous dites est transcrit sur cet ordinateur. Votre voix n’est envoyée nulle part et n’est pas conservée dans un fichier.

- Cliquez sur le **microphone** à côté du bouton d’envoi et parlez. Les mots apparaissent dans la zone de saisie à mesure que vous parlez ; ceux qui sont pâles peuvent encore changer.
- **✓** ou Entrée écrit les derniers mots et termine la dictée. Rien n’est envoyé tout seul : relisez, corrigez, puis envoyez.
- **×** retire seulement ce que vous venez de dire. Si vous tapez ou cliquez dans la zone de saisie, la dictée se termine et les mots visibles restent.
- La première fois, l’app demande si elle peut télécharger un fichier de reconnaissance vocale (386 Mo). Si vous avez déjà transcrit des enregistrements dans une note vocale, il n’y a rien de plus à télécharger.
- La dictée écoute la langue d’affichage de l’app ; faites un clic droit sur le microphone pour en choisir une autre. Elle connaît le français, l’anglais, le coréen, le japonais, le chinois, l’allemand, l’italien, l’espagnol, le portugais, le grec, le néerlandais, le polonais, le vietnamien et l’arabe.
- La dictée s’arrête d’elle-même après 60 secondes sans parole ou quand la fenêtre est masquée. Elle n’est pas possible pendant un enregistrement.
- Si le microphone ne peut pas être utilisé, autorisez-le dans les réglages du système : sous Windows, Confidentialité et sécurité ▸ Microphone, y compris pour les applications de bureau ; sur Mac, Confidentialité et sécurité ▸ Microphone.
- Il n’y a pas de bouton microphone en mode agent, à côté d’une note vocale, ni sur les PC Windows à processeur ARM.

## Quelle IA répond

- La liste des modèles en bas du panneau montre l’IA utilisée et permet d’en choisir une autre : vos abonnements d’abord, puis les fournisseurs à clé que vous avez configurés.
- Dès que vous avez utilisé 80 % ou plus de la limite d’un abonnement, une ligne telle que « 85 % utilisés · réinitialisation à 15:00 » apparaît dans le panneau.
- Si une requête est arrêtée — la limite est atteinte, ou la connexion au compte a expiré —, le panneau dit pourquoi et ne bascule pas de lui-même vers une autre IA. Lorsque votre autre abonnement est connecté, un bouton **Continuer avec …** le propose.

## Ce qu’il sait faire

- **Docs**: réécriture/développement/traduction/résumé, insertion de tableaux et d’images, ajustement de la mise en forme; chaque tour enregistre d’abord un instantané.
- **Sheets**: formules, remplissage de données, transformations par lots, mise en forme.
- **Slides**: génération d’un diaporama complet, ajustement de la disposition, réécriture des textes.
- **PDF**: questions et résumés sur le texte ou les pages sélectionnées.
- **Markdown / HTML**: réécriture, développement, traduction.
- **Accueil ▸ Ask AI** répond à partir de vos fichiers étoilés et les cite — le panneau de base de connaissances a sa propre section au chapitre Accueil, et le panneau IA de Docs porte la même compétence.

## Joindre des documents ouverts

Dans le panneau IA des éditeurs Docs, Sheets, Slides, Hangul, HTML et carte mentale, vous pouvez joindre comme documentation d’autres documents ouverts dans GenOffice, ou ouverts récemment. Un document joint est traité exactement comme un fichier choisi sur votre PC.

- **`@` dans la saisie** : tapez `@` au début de la saisie ou après une espace pour ouvrir une liste de documents. Si la fenêtre est partagée, le document de l’autre volet vient en premier, puis les autres documents ouverts et les documents récents ; le document dans lequel vous êtes n’y figure pas. Affinez avec quelques lettres du nom (les espaces sont acceptées) et choisissez avec Entrée ou un clic : `@nom du document` s’insère dans la saisie et le document est joint. **Chercher d’autres…**, tout en bas, ouvre la fenêtre de choix de documents décrite ci-dessous.
- **Joindre depuis les documents GenOffice** : ce bouton, à côté du bouton de pièce jointe, ouvre la même liste dans une fenêtre où vous pouvez cocher plusieurs documents et les joindre en une fois.
- Les documents qui ont des modifications non enregistrées et les nouveaux documents jamais enregistrés apparaissent grisés et ne peuvent pas être choisis. Enregistrez-les puis choisissez-les à nouveau : l’IA lit le fichier enregistré.
- Quand deux documents portent le même nom dans des dossiers différents, le nom du dossier juste au-dessus est ajouté, comme dans `@plan.docx(2e trimestre)`, et ce nom de dossier est aussi transmis à l’IA.
- Dans chaque éditeur, tapez `@` une fois, puis cochez jusqu’à 20 documents avec la souris ou Tab. Entrée les joint et Échap annule.

## Projets

- Cliquez sur le nom du projet, à gauche sous la zone de saisie, pour choisir un projet (un dossier de votre PC). L’IA répond alors en connaissant les fichiers, les consignes et la mémoire de ce dossier, et la conversation est conservée dans le dossier : vous pouvez donc la poursuivre dans un autre éditeur. Le petit bouton à icône à côté du nom, **Ouvrir le projet**, ouvre son onglet. Voir [Projets](help://projects).
- Quand un projet est choisi, le titre de la conversation en cours apparaît en haut du panneau. Cliquez dessus pour voir la liste des conversations de ce projet et **Nouvelle conversation**.
- La liste `@` de la zone de saisie affiche « Fichiers de ce projet » après les documents ouverts.
- Une requête faite avec un projet choisi envoie aussi à l’IA que vous utilisez les consignes (avec `AGENTS.md` et `CLAUDE.md` à la racine du dossier, que vous pouvez désactiver dans les paramètres du projet), la mémoire, le contenu commun et la liste des noms de fichiers de ce projet, un court extrait de chaque fichier que l’IA trouve en cherchant dans le dossier, ainsi que le texte de chaque fichier que l’IA lit.

## Retour arrière et sécurité

- Un tour au cours duquel l’IA a modifié le document reçoit, sous sa réponse, une carte **Modifications apportées au document : N**, et les endroits modifiés sont marqués en jaune dans le document. Ces marques ne sont qu’à l’écran — elles ne sont jamais enregistrées, imprimées ni exportées — et elles disparaissent quand vous envoyez la demande suivante ou cliquez sur **Masquer les marques**. **Annuler ces modifications** défait tout le tour d’un coup. Dans Docs, Markdown, HTML, Slides, la carte mentale et le diagramme, annuler un tour antérieur annule aussi les tours qui le suivent ; dans Hangul, Sheets, PDF et EPUB, seul le dernier tour peut être annulé, et seulement si le document n’a pas été modifié depuis. Quand l’annulation n’est pas possible, utilisez l’annulation propre à l’éditeur (Ctrl+Z).
- Les modifications de l’IA passent par le même pipeline d’édition que les modifications manuelles (annulables, soumises à l’enregistrement) — rien ne contourne votre confirmation d’enregistrement.

## Masquer une sélection à l'IA

- Dans Slides, HTML et Markdown, une sélection peut être soustraite aux yeux du modèle : clic droit ▸ **Masquer la sélection à l'IA**, nommez l'espace réservé, et le modèle lit `{{nom}}` à la place. (Markdown arme l'entrée via la bascule œil barré de son ruban ; celle de HTML vit dans le panneau source.)
- Le fichier garde le vrai texte — enregistrement, export et impression restent intacts, et la marque survit à la réouverture. La même entrée retire le masque (Markdown a une entrée distincte **Réafficher la sélection à l'IA**).
- HTML masque contenus d'éléments, valeurs d'attributs et littéraux de chaîne des scripts ; la page rendue ne change jamais.
- Slides masque aussi images, vidéos et audios entiers, et une diapositive au contenu masqué n'est jamais envoyée en capture : le contrôle automatique de mise en page saute la page et le dit.
- Cela ne vaut que pour l'IA de l'application — la CLI, les outils MCP et l'export headless lisent le fichier directement et voient toujours le texte.

## Confidentialité

- Les instructions et le contenu pertinent du document vont à l’**IA que vous utilisez** : à Anthropic ou à OpenAI sous votre propre compte lorsque vous utilisez un abonnement, ou au fournisseur dont vous avez saisi la clé. Si aucune IA n’est connectée, rien n’est envoyé.
- L’utilisation du contenu d’un abonnement pour entraîner l’IA dépend des paramètres de votre propre compte auprès de cette société.
- Les fichiers locaux ne sont envoyés nulle part ailleurs; les clés API sont stockées dans le fichier de paramètres de l'application sur cet ordinateur et envoyées uniquement dans les en-têtes de requête.
