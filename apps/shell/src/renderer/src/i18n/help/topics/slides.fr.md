# Slides: présentations

Slides est l’éditeur de présentations : il ouvre et enregistre des fichiers .pptx.

**Révision → Mot de passe d'ouverture** (`.pptx`). Les changements prennent effet à l’enregistrement. Les copies déjà enregistrées gardent leur mot de passe.

## L’interface

- **Ruban**: l’onglet Accueil porte l’insertion et la mise en forme (zone de texte/forme/image/tableau/graphique), la police et le paragraphe, l’alignement et la disposition (ordre de superposition, alignement, répartition).
- **Rail de miniatures** (gauche): cliquez pour changer, faites glisser pour réordonner, clic droit pour nouveau/dupliquer/supprimer.
- **Canevas**: édition en WYSIWYG; glissement, poignées de redimensionnement, repères.
- **Notes**: notes du présentateur par diapositive, conservées lors des exports.

- **Commentaires** : les commentaires de révision sont enregistrés dans le pptx. Le volet Commentaires affiche la diapositive active par défaut ; passez à **Toutes les pages** pour voir ceux de toute la présentation, et l'IA les lit sur demande.

## Onglets du ruban

La barre d’onglets (macOS commence à Accueil; Windows ajoute un onglet Fichier):

- **Accueil**: presse-papiers, diapositives et dispositions, police et paragraphe, alignement et disposition, recherche. Le petit bouton à la fin des groupes police et paragraphe ouvre la boîte de dialogue complète **Police** ou **Paragraphe**; dans la première, la police latine et la police est-asiatique se choisissent séparément. **Coller** ▾ contient **Collage spécial**, et **Rechercher** ▾ contient **Remplacer la police**, qui remplace une police dans toute la présentation.
- **Insertion**: zone de texte, tableau (lignes et colonnes au choix), images, numéro de page, un bouton de saut (cliquez dessus pendant la présentation pour aller à une diapositive) et plus encore. **Équation** et **Symbole** s’insèrent à l’endroit où vous écrivez.
- **Dessin**: le **stylet** (dessiner à la main sur la diapositive, enregistré comme encre sur la page) et le **surligneur** (traits translucides et plus épais), avec l’épaisseur du trait; cliquez de nouveau sur l’outil pour annuler.
- **Création**: thèmes, jeu de couleurs et arrière-plan; masques et dispositions.
- **Transitions**: choisissez la façon dont la diapositive courante apparaît. **Options d'effet** règle la direction ; à côté se trouvent la durée et le son. Avec **Après**, le diaporama avance tout seul une fois ce temps écoulé. **Appliquer à toutes** donne la même transition à toutes les diapositives ; **Aucune** la supprime.

![L’onglet Transitions](img/slides-transitions.png)

- **Animations**: effets **Entrée**, **Accentuation** et **Sortie** pour les objets sélectionnés, et **Animation de trajectoire** pour les déplacer le long d’un chemin. **Options d'effet** règle la direction et l’arrivée du texte, d’un bloc ou paragraphe par paragraphe ; **Déclencheur** lance un effet au clic sur un autre objet. Le **Volet Animation** liste les effets dans l’ordre avec leur minutage. **Aperçu** les joue sur le canevas ; **Aucune** les supprime.

![L’onglet Animations](img/slides-animations.png)

Essayez: sélectionnez la zone de texte du titre ▸ onglet Animations ▸ choisissez un effet d’entrée ▸ **Aperçu** le joue sur le canevas.

- **Diaporama**: présenter depuis le début ou depuis la diapositive courante, plus les paramètres de présentation. Un fichier enregistré avec des minutages avance tout seul ; pour changer cela, ouvrez **Configurer le diaporama**.
- **Révision**: **nouveau commentaire** sur la diapositive courante (écrit dans le pptx, visible dans PowerPoint). **Correction automatique** définit ce qui est corrigé pendant la frappe.
- **Affichage**: **Normal** (miniatures + canevas), **Mode Plan** (parcourir et sauter par le texte), **Trieuse de diapositives** (vue d’ensemble en grille, double-clic pour éditer), **Mode Lecture** (plein écran, diapositive par diapositive; Échap pour quitter) ; en plus **Masque des diapositives**, **Mode Présentateur**, **Diaporama personnalisé** et **Masquer la diapositive**, ainsi que des cases pour **Règle**, **Quadrillage**, **Repères**, **Notes** et le **Volet Miniatures**. Zoom avant/arrière/100 % et **Ajuster à la fenêtre** se trouvent ici aussi.
  - Ces cases durent le temps d’une session — elles reviennent à leur valeur par défaut quand vous rouvrez l’application. Les exceptions sont celles que vous ne voudriez pas perdre : les positions des **repères** sont enregistrées avec la présentation, et le volet Miniatures retient sa largeur.
  - **Diaporama personnalisé** choisit les diapositives qu’une exhibition en kiosque joue, et il est enregistré avec la présentation.

## Saisir du texte

- Commencez une ligne par `- `, `* ` ou `1. `, écrivez du texte et appuyez sur Entrée: elle devient une liste. Retour arrière au début d’un élément supprime sa puce, et Tab l’abaisse d’un niveau.
- Pendant la frappe, `1/2` devient ½, le st de `1st` passe en exposant, `--` devient un tiret et les guillemets droits deviennent typographiques. Appuyez aussitôt sur Ctrl+Z (⌘Z) pour retrouver ce que vous avez tapé. **Révision → Correction automatique** permet de désactiver chacune de ces corrections.
- Dans un texte mixte, une police latine ne change que les lettres latines et les chiffres; le texte coréen, chinois ou japonais garde sa police. Une police coréenne change les deux.

## Tableaux

- Lorsqu’un tableau est sélectionné, deux onglets s’ajoutent au ruban. **Création de tableau** contient les styles de tableau, la trame de fond et les bordures. **Disposition du tableau** permet d’insérer et de supprimer des lignes et des colonnes, de fusionner et de fractionner des cellules, et de régler la taille, l’alignement et les marges.

![Création de tableau](img/slides-table-design.png)

- Placez le pointeur juste à l’extérieur du bord du tableau : une flèche apparaît. Cliquez pour sélectionner toute la ligne ou la colonne, ou faites glisser pour en sélectionner plusieurs. Lorsque des lignes ou des colonnes entières sont sélectionnées, Retour arrière les supprime et Suppr n’efface que leur texte.
- Faites glisser la ligne entre deux colonnes pour modifier leur largeur, ou double-cliquez dessus pour ajuster la colonne à son texte. Maintenez Maj en faisant glisser un coin du tableau : la taille du texte change avec lui.

## Menus contextuels

Le menu dépend de l’endroit du clic droit:

- **Sur le canevas vide**: nouvelle diapositive (disposition au choix), couper/copier/coller la diapositive (aussi **coller comme image** et **coller en conservant la mise en forme source**), dupliquer/supprimer/masquer la diapositive, **ajouter une section** (avant), renommer/déplacer vers le haut ou le bas/supprimer/replier tout/déplier tout la section, **mise en forme de l’arrière-plan** / **changer l’image d’arrière-plan**, réinitialiser la disposition.
- **Sur un élément sélectionné**: modifier le texte, lien hypertexte, taille et position, **aligner** (gauche/centrage horizontal/droite/haut/centrage vertical/bas) et répartir horizontalement et verticalement, mettre au premier plan / envoyer à l’arrière-plan, grouper/dégrouper/regrouper, miroir horizontal/vertical, rogner l’image / remplacer l’image / enregistrer comme image, changer la forme, **définir comme forme par défaut**, modifier les points; les éléments de texte ont aussi gras/italique/souligné/puces/numérotation. Pendant la modification d’un texte, les boîtes de dialogue **Police…** et **Paragraphe…** s’ouvrent aussi d’ici.
- **Sur un tableau sélectionné**: insérer lignes/colonnes (au-dessus/en dessous/à gauche/à droite), supprimer lignes/colonnes, fusionner les cellules, fractionner les cellules selon le nombre de colonnes et de lignes saisi, **trame de fond de cellule**, ancrage du contenu de la cellule (haut/milieu/bas).

## Contenu

- Zones de texte, formes (remplissage/contour/ombre), images (rogner/remplacer), tableaux, graphiques (colonnes/barres/lignes/secteurs…, données modifiables).
- Onglet **Création de graphique** : apparaît quand un graphique est sélectionné. **Disposition rapide** dispose en une fois le titre, la légende et les étiquettes, et **Modifier le type de graphique** change de type. Dans le graphique sélectionné, un clic sur une barre ou une ligne choisit sa série, un second clic ce seul élément, auquel vous pouvez donner sa propre couleur.
- Onglet **Création SmartArt** : apparaît quand un graphique SmartArt est sélectionné. Ajoutez ou déplacez des éléments, changez la disposition, les couleurs et le style. Double-cliquez sur un élément pour modifier son texte sur place, ou ouvrez **Volet Texte** pour le modifier en liste. Sélectionnez une zone de texte et choisissez **Convertir en SmartArt** dans l’onglet Accueil pour transformer sa liste en SmartArt.
- Masques et dispositions: unifier polices, espaces réservés et arrière-plans; les nouvelles diapositives héritent de la disposition choisie.
- Les couleurs et polices du thème suivent le thème.

## Génération par IA

- La vignette **Slides** de l’accueil: donnez un sujet ou un plan et l’IA construit le diaporama.
- Sans moyen de créer des images (ni votre forfait ChatGPT via le programme Codex, ni la clé d’un fournisseur d’images), l’IA ne peut pas générer d’images, et un diaporama utilise à la place des images trouvées par la recherche d’images ; voir [Modèles IA et paramètres](help://ai-models). Si Google Antigravity est connecté, les images peuvent aussi être générées avec votre forfait Google AI.
- Continuez à ajuster ensuite avec le panneau IA.
- Clic droit sur une sélection de texte ou un élément image/vidéo/audio ▸ **Masquer la sélection à l'IA** la soustrait aux yeux du modèle (détails au chapitre du panneau IA) ; une diapositive au contenu masqué saute le contrôle automatique par capture.

- Dans l’assistant IA, ouvrez **Modèle** et recherchez par nom ou filtrez par usage. Prévisualisez la couverture, le contenu et le tableau ou le diagramme, puis choisissez **Utiliser ce style** pour les prochaines diapositives générées.

## Présentation et export

- **Exporter en PDF**: rastérisation page par page dans une fenêtre masquée, avec progression et garde-fou de délai pour les gros diaporamas.
- Export d’images: un PNG par page.
- **Exporter en vidéo (MP4)** (menu Fichier) : crée une vidéo avec les transitions, les animations, les vidéos et les sons. Elle peut reprendre la narration et le minutage enregistrés.
- **Diaporama** : présenter en plein écran. Choisissez un stylo ou un surligneur dans le menu contextuel et décidez à la fin si vos tracés restent sur les diapositives. Les réglages de **Configurer le diaporama** (boucle, diapositives, défilement) sont enregistrés dans le fichier.
- **Enregistrer** (onglet **Diaporama**) : enregistrer votre voix et la durée de chaque diapositive pendant la présentation. Si vous le conservez, le son est placé dans le document. Il n’est envoyé nulle part.
- Onglet **Lecture** : apparaît quand une vidéo ou un son est sélectionné. Découpe, volume, boucle, démarrage ou lecture sur toutes les diapositives.

## Enregistrement

Aller-retour complet en.pptx: les pages non modifiées restent identiques octet pour octet; les notes, les masques et les annotations sont conservés.
