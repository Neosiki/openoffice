# Projets

Un projet, c’est un dossier de votre PC. Choisissez un projet dans un panneau IA, et l’IA travaille en connaissant les fichiers, les consignes, la mémoire et les conversations de ce dossier. Rangez les documents d’un même travail dans un même dossier : une conversation commencée dans Docs peut se poursuivre dans Hangul ou Slides, sans qu’il faille réexpliquer le contexte dans chaque document.

Un projet s’ouvre dans son propre onglet, où vous gardez cohérents les documents d’un même travail. Quand une date, une heure, un montant ou un lieu commun à plusieurs documents change, l’application retrouve l’ancien dans chaque document et corrige tout en une fois. Elle le fait sur votre PC, sans IA, donc aussi quand l’IA est désactivée.

## Choisir un projet

- Dans le panneau IA de chaque éditeur, le nom du projet en cours s’affiche à gauche, sous la zone de saisie. Si aucun n’est choisi, on lit **Sans projet**. **Demander à l’IA** sur l’Accueil porte sur vos fichiers favoris et n’a pas de projet.
- Cliquez dessus pour ouvrir la liste : les projets **Épinglés** et **Récents**, **Nouveau projet**, **Ajouter un dossier** et **Sans projet**. Tapez dans la case du haut pour chercher ; si aucun projet ne correspond, vous pouvez en créer un portant ce nom.
- Au survol d’une ligne apparaissent l’épingle, **Ouvrir le dossier** et **Retirer de la liste**. Retirer un projet de la liste ne touche ni au dossier ni à ses fichiers.
- Un projet dont le dossier a été déplacé ou supprimé apparaît en grisé avec la mention **Dossier introuvable**. Cliquez dessus et choisissez le dossier à son nouvel emplacement pour continuer avec le même projet.
- Quand vous ouvrez un document situé dans un dossier de projet, ce projet est déjà choisi. Si vous passez ce document sur **Sans projet**, il le reste à sa prochaine ouverture. Un projet choisi pour un document hors du dossier est lui aussi mémorisé pour ce document.
- Le projet choisi s’applique à partir de la requête suivante dans ce panneau. En changer en pleine conversation en démarre une nouvelle ; celle que vous aviez reste à sa place.
- Quand un projet est choisi, un petit bouton ne portant qu’une icône se trouve à côté de son nom. Pointez-le pour voir son nom, **Ouvrir le projet**. Il ouvre l’onglet du projet.

## Nouveau projet et Ajouter un dossier

- **Nouveau projet** : saisissez un nom, et un dossier de ce nom est créé dans votre dossier d’enregistrement par défaut (`Documents\GenOffice` au départ, modifiable dans les Paramètres). **Créer ailleurs…** permet de choisir un autre emplacement. Si un dossier de ce nom existe déjà, on vous demande s’il faut l’utiliser comme projet ; **Utiliser ce dossier** démarre avec lui. Si ce dossier est déjà un projet de votre liste, il s’ouvre directement, sans question.
- **Ajouter un dossier** (**Utiliser un dossier existant** sur l’écran Projets de l’Accueil) : utilise un dossier que vous avez déjà, sous-dossiers compris. Un lecteur entier, tout votre dossier utilisateur et les dossiers qui contiennent des données de connexion ou les données de l’application ne peuvent pas être choisis.
- Si vous ouvrez un document situé dans un dossier de projet absent de votre liste, « Ce document se trouve dans le dossier de projet “…” » s’affiche sous la zone de saisie, avec un bouton **Utiliser**. Cliquer dessus revient à ajouter le dossier.
- Quand un dossier reçu de quelqu’un d’autre contient déjà des consignes ou une mémoire, un `AGENTS.md` ou un `CLAUDE.md`, ou des conversations écrites sur un autre PC, l’application vous les montre une fois et vous demande quoi faire. **Tout afficher** permet de tout lire d’abord. **Utiliser avec les consignes** prend le tout. **Utiliser sans les consignes** tient ces consignes et cette mémoire à l’écart de l’IA, masque les conversations venues d’autres PC et cesse d’ajouter à la mémoire ; la lecture des fichiers continue de fonctionner. Vous pourrez changer plus tard avec **Utiliser aussi les consignes** dans les paramètres du projet. **Annuler**, ou fermer la question sans choisir, n’ajoute pas le dossier.
- Ensuite, la question ne revient plus. Si les consignes ou la mémoire sont modifiées en dehors de GenOffice, le panneau IA affiche une fois « Les consignes ont changé », et **Voir** ouvre la partie correspondante des paramètres du projet.

## L’onglet du projet

Ouvrez un projet depuis **Projets** sur l’Accueil, ou avec **Ouvrir le projet** dans un panneau IA. La conversation du projet est à gauche et vos documents sont au centre.

- **Documents que vous créez** : les documents à garder cohérents entre eux. La première fois, l’onglet vous demande de les choisir. **Passer** remet ce choix à plus tard. Tant que moins de deux documents sont choisis, **Choisir les documents**, sous **Contenu commun**, le rouvre ; ensuite, c’est le bouton **Documents**. Une fois le choix fait, les documents créés par l’IA dans ce projet et ceux du dossier que vous modifiez et enregistrez dans l’application s’ajoutent d’eux-mêmes.
- **Documents de référence** : les autres fichiers. L’harmonisation ne les modifie jamais, et l’IA non plus, sauf si vous appuyez sur **Commencer** dans un plan. Pour passer un document d’une liste à l’autre, faites glisser sa ligne ou utilisez son menu. Il reste là où vous l’avez mis.
- Chaque ligne indique ce qu’il reste à faire : anciens endroits, endroits modifiés à vérifier, ou **Harmonisation impossible** avec la raison, par exemple un mot de passe, des modifications non enregistrées ou un autre programme qui utilise le fichier. L’Accueil affiche ces nombres à côté du nom du projet.
- Vous pouvez afficher cet onglet à côté d’un document en vue partagée, mais pas le déplacer dans une fenêtre à part.

## Contenu commun

Le **Contenu commun** réunit ce que plusieurs documents ont en commun : dates, heures, montants, et du texte comme un lieu ou un nom.

- **Ajouter un contenu commun** en ajoute un. Un texte peut avoir une forme courte, par exemple « Hôtel de ville » pour « Hôtel de ville, auditorium du 2e étage ».
- L’application trouve aussi les dates, heures et montants répétés dans au moins deux documents. Appuyez sur **Voir**, cochez ceux que vous voulez, corrigez leur nom et ajoutez-les. **Ne plus afficher** en écarte un définitivement. L’application ne propose pas de texte.
- Quand un montant proposé se trouve aussi dans une cellule Excel, les deux peuvent être liés. L’application vous signale tout changement de la cellule, et le contenu commun ne change que si vous appuyez sur **Modifier**.
- **Modifier** change une valeur. L’application retient l’ancienne et la cherche dans les documents que vous créez. Si aucun document ne contient la valeur ajoutée, elle vous demande ce qui y est écrit pour l’instant.

## Endroits à harmoniser

**Voir les endroits à harmoniser** montre, document par document, ce qui deviendrait quoi. Rien n’est encore modifié.

- Une même valeur est reconnue sous plusieurs formes, comme « 13 mars 2027 », « samedi 13 mars » et « 2027-03-13 ». La nouvelle est écrite à la manière du document, avec le bon jour de la semaine.
- Les endroits dont l’application est sûre sont cochés. Les autres, comme une date après « l’an dernier » ou un nombre sans devise, ne le sont pas, et la raison est indiquée.
- **Harmoniser N endroits** modifie les endroits cochés. Seul le texte change, la mise en forme reste.
- Un endroit sûr que vous décochez, ou pour lequel vous choisissez **Laisser tel quel**, n’est plus compté comme ancien. **Afficher à nouveau** le fait revenir.
- **Texte ressemblant** et **À modifier vous-même** regroupent des endroits que l’application montre sans les modifier, par exemple du texte dans une formule. Ouvrez le document et corrigez-les vous-même.
- Un document ouvert est rouvert après l’harmonisation : son historique d’annulation et le texte en cours de saisie dans son panneau IA sont perdus. Un document dont les modifications ne sont pas enregistrées est laissé de côté ; enregistrez-le d’abord.
- Dans un document avec suivi des modifications, rien n’est coché, et ce que l’application change n’est pas suivi.
- Cela fonctionne avec les fichiers `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` et `.xmind`.

## Ce qui n’est pas cherché

À la fin, l’application relit les documents et indique ce qui reste. Elle ne cherche pas ce qui suit ; vérifiez-le vous-même.

- Les formules calculées à partir d’une date, comme « deux semaines avant l’événement ».
- Le texte dans les images, les adresses des liens, les propriétés du document comme le titre et l’auteur, et les macros.
- Les documents qu’elle n’a pas pu lire. Dans les documents de référence, elle compte seulement les anciens endroits.

## Endroits modifiés et retour en arrière

- L’application garde une copie du document d’avant chaque modification, que vous l’ayez harmonisé ou fait modifier par l’IA. Appuyez sur **Vérifier** dans la ligne du document pour voir ses endroits modifiés.
- **Revenir en arrière** remet le fichier dans l’état d’avant la dernière modification, même après avoir fermé l’application. Si vous avez modifié le document depuis, elle vous le demande d’abord, car ce que vous avez fait disparaît aussi. Le contenu commun garde sa valeur. **Rétablir les modifications** remet la modification en place.
- **Vérification terminée** supprime les copies. Elles sont de toute façon supprimées au bout de 30 jours.
- À l’ouverture du document, les endroits modifiés sont marqués en jaune jusqu’à ce que vous appuyiez sur **Vérification terminée** ou **Revenir en arrière**, ou que vous y fassiez une nouvelle demande à l’IA. Ces marques ne sont jamais enregistrées, imprimées ni exportées. Certains endroits, comme les en-têtes et les pieds de page, n’ont pas de marque.

## Quand vous changez une valeur dans un document

- Si vous changez à la main une valeur commune dans l’un des documents que vous créez et que vous l’enregistrez, une ligne au-dessus du document indique combien d’anciens endroits restent dans les autres.
- **Voir les endroits à harmoniser** reprend votre valeur dans le contenu commun et ouvre les endroits. **Seulement dans ce document** laisse les autres documents tels quels. Si vous fermez la ligne, le document garde dans l’onglet du projet la mention **Valeur différente ici** avec **Décider**.
- Ctrl+F6 va du document à cette ligne, et Échap y revient.
- Un montant changé dans une cellule Excel en simple nombre, sans devise, n’est pas remarqué. Changez vous-même le contenu commun.

## Contenu commun et IA

- Dans un projet utilisé avec ses consignes, le contenu commun accompagne vos demandes. Désactivez **Joindre aux demandes faites à l’IA** pour une valeur que vous ne voulez pas envoyer.
- Une valeur qui figure aussi dans un document dont certaines parties sont masquées à l’IA n’est pas envoyée. Quand l’application ne peut pas en être sûre, par exemple parce qu’un autre document a des modifications non enregistrées, la demande part sans aucun contenu commun.
- Dites à la conversation du projet que quelque chose a changé, par exemple « l’événement est déplacé au 21 mars », et l’IA le propose dans une carte **Modifier le contenu commun**. Le contenu commun ne change que si vous appuyez sur **Modifier et voir les endroits à harmoniser**, et les documents seulement quand vous les harmonisez.

## Confier du travail

Dans la conversation du projet, écrivez par exemple « Prépare les documents de cette année à partir de l’atelier de printemps de l’an dernier ». L’IA répartit le travail en documents, et l’application les rédige en arrière-plan. Il peut s’agir de nouveaux documents ou de modifications dans ceux que vous avez déjà, comme expliqué plus bas sous **Modifier les documents que vous avez déjà**. Vous pouvez confier jusqu’à douze documents Hangul, Word, Excel, PowerPoint et Markdown à la fois.

- S’il y a au moins deux documents, des valeurs pour le contenu commun, ou un document existant à modifier, **À vérifier avant de commencer** s’ouvre d’abord. Utilisez **Retirer** pour un document dont vous ne voulez pas et **Modifier** pour une date ou un lieu, puis appuyez sur **Commencer**. Rien n’est rédigé avant. Un seul nouveau document commence tout de suite.
- **L’un après l’autre** termine un document avant de passer au suivant. **En même temps** est plus rapide, mais la limite de votre abonnement est aussi atteinte plus tôt, et les autres documents attendent si le PC manque de mémoire. Les IA gratuites, les IA de votre propre PC, Antigravity et GitHub Copilot rédigent un seul document à la fois.
- La rédaction continue quand vous ouvrez d’autres documents ou fermez l’onglet du projet. Les lignes sous **Documents que vous créez** montrent où en est chacun, et **Arrêter** interrompt la rédaction.
- Quand une information ne figure dans aucun fichier, l’IA pose ses questions une fois par document. Appuyez sur **Répondre** dans la ligne du document. Ce que vous laissez sans réponse reste dans le document sous la forme ○○○.
- Si une limite est atteinte ou si une connexion est bloquée, les documents rédigés avec cette IA s’arrêtent. Aucune autre IA ne prend le relais d’elle-même, et rien ne repart tant que vous n’appuyez pas sur **Reprendre**, même quand la limite est levée.
- Fermer l’application arrête le travail. Si des documents sont encore en cours de rédaction, elle vous le demande une fois. À la prochaine ouverture, les documents arrêtés sont toujours là, et ceux qui sont déjà créés ne sont pas refaits.
- Un document terminé porte la mention **Nouveau document** jusqu’à ce que vous l’ouvriez. Ouvrez-le et vérifiez que ce que l’IA a écrit est exact.
- L’IA qui rédige les documents ne lit que les fichiers de ce projet. Elle ne peut ni chercher sur le Web ni ajouter de photos, et elle n’utilise aucun de vos serveurs MCP ni aucune de vos compétences.
- Les nouveaux documents sont enregistrés en haut du dossier de projet. Ce qui est déjà rédigé et vos réponses restent uniquement sur ce PC, jusqu’à la création du document.

## Modifier les documents que vous avez déjà

Dans la conversation du projet, écrivez par exemple « Le déjeuner devient un buffet, mets-le dans les documents » : l’IA trouve les documents qui en parlent et les modifie. Avant toute modification d’un document que vous avez déjà, le plan s’affiche toujours, même pour un seul document, et rien ne change tant que vous n’avez pas appuyé sur **Commencer**.

- Demandez « le rapport de cette année à partir de celui de l’an dernier », et l’IA modifie une copie. L’ancien document reste tel quel, et la mise en forme, les tableaux et les images sont conservés dans le nouveau. Dans le plan, vous pouvez passer de **Modifier une copie** à **Rédiger à neuf**.
- L’IA modifie le texte, les paragraphes et les lignes de tableau, et dans les fichiers Excel les valeurs, les formules et les lignes. Elle ne peut pas modifier la mise en forme, les images, les graphiques ni les colonnes d’un tableau, ni ajouter de nouveaux tableaux ou de nouvelles diapositives. Pour cela, ouvrez le document et modifiez-le directement.
- Vous pouvez continuer à écrire dans le document et l’enregistrer pendant que l’IA y travaille. S’il contient des modifications non enregistrées, l’IA attend que vous enregistriez. Si un autre programme comme Word l’a ouvert, elle attend qu’il y soit fermé. Quand les modifications sont insérées, un document que vous avez ouvert est rouvert, et vous ne pouvez plus annuler ce que vous y aviez fait avant.
- Quand c’est terminé, appuyez sur **Vérifier** dans la ligne du document pour voir chaque endroit que l’IA a modifié. Si tout est juste, appuyez sur **Vérification terminée**. Sinon, appuyez sur **Revenir en arrière**.
- Les endroits que vous avez vous-même modifiés et enregistrés entre-temps restent tels que vous les avez écrits. Sous **Non inséré**, vous voyez votre texte et celui de l’IA côte à côte, et **Prendre le texte de l’IA** ne change que cet endroit. Si l’application ne trouve pas où mettre un texte, utilisez **Copier le texte** et insérez-le vous-même.
- Les documents qui ne peuvent pas être modifiés figurent dans le plan avec la raison. Un document avec un suivi des modifications, des parties cachées à l’IA, un mot de passe ou une signature, ou qui n’est pas téléchargé sur ce PC, n’est ni modifié ni copié. D’un fichier en lecture seule, seule une copie peut être modifiée.
- Un document que vous avez vous-même désigné comme document de référence n’est pas modifié non plus. Appuyez sur **Mettre parmi les documents que vous créez** dans le plan pour l’autoriser. Tout document de référence que l’IA modifie passe parmi les documents que vous créez.
- Si un fichier que l’IA a lu pour l’un de ces documents change plus tard, la ligne du document vous le dit. **Mettre à jour** prépare un plan pour reprendre ces changements, et rien ne change tant que vous n’avez pas appuyé sur **Commencer**. Avec **Laisser tel quel**, ce changement ne vous est plus signalé.

## Consignes et mémoire

- Les **consignes** sont les règles de ce projet, par exemple « Rédiger les rapports sous forme de puces et ne jamais abréger le nom de l’organisme ». Écrivez-les dans les paramètres du projet, puis appuyez sur **Enregistrer**. Si le haut du dossier contient `AGENTS.md` ou `CLAUDE.md`, ces fichiers sont lus aussi, et vous pouvez les désactiver dans les paramètres du projet.
- Tant que les consignes sont vides, vous pouvez utiliser **Ébaucher avec l’IA**. L’IA lit le début des documents que vous choisissez et propose des phrases sur votre façon de travailler ; vous les choisissez, les modifiez et les ajoutez. Dans la conversation du projet, une demande comme « Désormais, ne mets plus le nom du contact dans les annonces » affiche une carte **Ajouter ceci aux consignes ?** Dans les deux cas, les consignes ne changent que si vous appuyez sur le bouton.
- La **mémoire** rassemble les notes que l’IA prend pendant les conversations : des faits, des préférences et des décisions utiles pour la suite, une ligne datée pour chacune. Chaque fois qu’elle en écrit une, le panneau IA affiche « Mémorisé : … » avec un bouton **Effacer**. Si cette note a déjà été supprimée, la ligne indique « Mémoire effacée : … » et n’a pas de bouton **Effacer**. Elle ne vous demande pas votre accord avant.
- Quand la mémoire s’allonge, le panneau IA affiche « La mémoire est devenue longue » avec **Mettre en ordre**. Ce bouton fusionne les notes qui se recoupent ou qui sont dépassées. La version précédente est conservée, et **Annuler** la rétablit. Le rangement n’a lieu que si vous appuyez sur le bouton, et il envoie une requête à l’IA.
- Dans les paramètres du projet, vous pouvez supprimer des notes, modifier toute la mémoire et désactiver la mémoire. Désactivée, elle ne reçoit plus rien de nouveau, mais la mémoire existante est toujours lue.
- Des consignes très longues perdent leur fin, et le panneau IA vous le signale. La mémoire est toujours envoyée en entier, quelle que soit sa longueur.

## Les fichiers que voit l’IA

- À chaque requête, l’IA reçoit le nom du projet, ses consignes et sa mémoire, ainsi que la liste des noms des fichiers du dossier. Elle lit elle-même le contenu d’un fichier quand elle en a besoin, de la même manière qu’une pièce jointe : les parties masquées à l’IA le restent.
- Elle ne lit pas les documents ouverts qui ont des modifications non enregistrées, les fichiers cachés dont le nom commence par un point, ni le dossier `.ieumoffice`.
- Pour tenir un fichier à l’écart de l’IA, appuyez sur **Masquer à l’IA** dans la partie Fichiers des paramètres du projet. C’est réversible. Le fichier apparaît toujours dans les résultats de recherche de l’Accueil.
- Dans les dossiers synchronisés par OneDrive, Google Drive et services semblables, les fichiers qui ne sont pas téléchargés sur ce PC apparaissent comme « Pas sur ce PC ». Quand l’IA veut en lire un, on vous demande d’abord s’il faut le télécharger.
- Tapez `@` dans la zone de saisie : « Fichiers de ce projet » apparaît après les documents ouverts. En choisir un le joint. Voir [Le panneau d’assistant IA](help://ai-panel).
- Les nouveaux documents que l’IA crée dans un projet sont enregistrés dans le dossier du document en cours, ou en haut du dossier de projet si la demande vient de la conversation du projet. Si le nom est déjà pris, `(2)` est ajouté pour qu’aucun fichier ne soit remplacé.

## Conversations

- Un panneau IA où un projet est choisi affiche en haut le titre de la conversation en cours. Cliquez dessus pour voir la liste des conversations de ce projet, une case de recherche et **Nouvelle conversation**. N’importe quelle conversation de la liste peut être reprise dans n’importe quel éditeur.
- Ce qui a été fait dans un autre éditeur s’affiche sur une ligne, par exemple « 3 outils exécutés dans Hangul “rapport.hwp” ». L’IA n’utilise que les outils de l’éditeur où vous êtes.
- À l’ouverture d’un document, c’est la dernière conversation utilisée dans ce document qui s’affiche. Si deux fenêtres ont la même conversation ouverte, un message envoyé dans l’une apparaît aussitôt dans l’autre.
- Les conversations écrites sur un autre PC portent la mention **Autre PC**.
- Vous pouvez renommer ou supprimer des conversations dans la liste. Une conversation supprimée part à la corbeille.
- Les conversations qu’un document avait avant l’arrivée de cette fonction se trouvent en bas de la liste, sous **Conversations précédentes de ce document**.
- Les conversations **Sans projet** sont enregistrées document par document, comme avant. Dans Demander à l’IA sur l’Accueil, la conversation prend fin à la fermeture de l’application.

## Les paramètres du projet

**Paramètres**, en haut de l’onglet du projet, ouvre ce qui suit.

- **Général** : le nom (le changer ne renomme pas le dossier), le chemin du dossier, **Ouvrir dans l’Explorateur de fichiers** (sur Mac, **Afficher dans le Finder**), l’état, et si l’IA lit `AGENTS.md` et `CLAUDE.md` et tient une mémoire. Quand le projet est utilisé sans consignes, **Utiliser aussi les consignes** apparaît.
- **Confier du travail** : s’il faut afficher le plan avant de commencer (il s’affiche toujours avant la modification d’un document que vous avez déjà), l’ordre de rédaction et le nombre de documents en même temps, s’il faut empêcher la mise en veille du PC pendant la rédaction, et les notifications. Sous **IA à utiliser**, vous pouvez choisir une IA pour la conversation de ce projet et une autre pour la rédaction des documents. Ces réglages restent uniquement sur ce PC.
- **Consignes** : la zone des consignes, et les `AGENTS.md` et `CLAUDE.md` lus avec elle.
- **Mémoire** : la liste des notes, **Tout modifier** et **Mettre en ordre**.
- **Fichiers** : les fichiers que voit l’IA et ceux qui lui sont cachés. Cliquez sur un nom de fichier pour l’ouvrir.
- **Conversations** : les conversations de ce projet. Cliquez sur l’une d’elles pour ouvrir le document où elle a servi en dernier et la poursuivre dans ce panneau IA.
- Cette page relit le dossier chaque fois qu’elle s’affiche : une note que l’IA vient de mémoriser apparaît sans la quitter. Si le fichier des consignes ou de la mémoire a changé hors de GenOffice pendant que vous le modifiiez, **Enregistrer** demande d’abord : **Recharger** lit le fichier modifié, **Enregistrer quand même** le remplace par vos modifications.

## Ce qui reste dans le dossier, et ce qu’il faut savoir

- Les consignes, la mémoire, le contenu commun et les conversations sont conservées sous forme de fichiers texte dans un dossier `.ieumoffice`, à l’intérieur du dossier de projet. Déplacez le dossier ou copiez-le sur un autre PC, et elles suivent. Sur l’autre PC, choisissez-le une fois avec **Ajouter un dossier** dans un panneau IA, ou **Utiliser un dossier existant** sur l’écran Projets de l’Accueil.
- Le dossier `.ieumoffice` n’est créé que lorsqu’il y a quelque chose à écrire. Vous pouvez ouvrir et modifier ses fichiers dans le Bloc-notes.
- Les copies d’avant une modification restent sur ce PC et non dans le dossier : un autre PC ne peut donc pas revenir sur cette modification. Le texte des fichiers que l’IA a lus pour créer ou modifier un document reste aussi sur ce PC, pour que l’application sache si l’un d’eux change.
- Ce que vous tapez dans une conversation peut se retrouver dans la mémoire. Pour écarter quelque chose, supprimez-le avec **Effacer** sur la ligne « Mémorisé », ou désactivez la mémoire.
- Si vous choisissez un dossier synchronisé comme projet, ses consignes, sa mémoire et ses conversations sont aussi envoyées vers ce service. L’application vous le dit une fois, la première fois que vous le choisissez.
- Dans un dossier partagé utilisé par plusieurs personnes, la mémoire et les conversations peuvent se mélanger.
- Dans un dossier où l’application ne peut pas écrire, par exemple en lecture seule, les consignes et la lecture des fichiers fonctionnent toujours, mais les conversations et la mémoire ne sont pas enregistrées. Le panneau IA vous le signale. Dans un tel dossier, le contenu commun et les listes de documents ne peuvent pas non plus être modifiés.
- La fenêtre de l’agent n’utilise pas encore les projets. L’application empêche un agent de lire ou de modifier les fichiers du dossier `.ieumoffice` d’un dossier, mais elle ne peut pas empêcher tout ce que fait une commande. Dans un dossier dont vous ne connaissez pas le contenu, utilisez donc l’un des modes qui demandent d’abord. Voir [Mode agent](help://agent-mode).
