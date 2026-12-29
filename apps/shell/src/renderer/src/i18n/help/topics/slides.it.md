# Slides: presentazioni

Slides è l'editor di presentazioni: apre e salva file .pptx.

**Revisione → Password per l'apertura** (`.pptx`). Le modifiche si applicano al salvataggio. Le copie già salvate mantengono la loro password.

## L'interfaccia

- **Barra multifunzione**: la scheda Home contiene inserimento e formattazione (casella di testo/forma/immagine/tabella/grafico), carattere e paragrafo, allineamento e disposizione (livello, allineamento, distribuzione).
- **Barra delle miniature** (a sinistra): fai clic per cambiare, trascina per riordinare, menu contestuale per nuovo/duplica/elimina.
- **Telaio**: modifica WYSIWYG; trascinamento, maniglie di ridimensionamento, guide.
- **Note**: note per il relatore di ogni diapositiva, conservate nei flussi di esportazione.

- **Commenti**: i commenti di revisione sono salvati nel pptx. Il riquadro Commenti mostra la diapositiva corrente per impostazione predefinita; passando a **Tutte le pagine** si vedono quelli dell'intera presentazione, e l'IA li legge su richiesta.

## Le schede della barra multifunzione

La barra delle schede (su macOS parte da Home; su Windows c'è anche una scheda File):

- **Home**: appunti, diapositive e layout, carattere e paragrafo, allineamento e disposizione, ricerca. Il pulsante piccolo alla fine dei gruppi carattere e paragrafo apre la finestra completa **Carattere** o **Paragrafo**; nella prima il carattere latino e quello dell’Asia orientale si scelgono separatamente. In **Incolla** ▾ c’è **Incolla speciale**, in **Trova/Sostituisci** ▾ c’è **Sostituisci tipo di carattere**, che cambia un carattere in tutta la presentazione.
- **Inserisci**: casella di testo, tabella (con numero di righe/colonne selezionabile), immagini, numero di pagina, un pulsante di salto (premilo durante la presentazione per passare a una diapositiva) e altro. **Equazione** e **Simbolo** si inseriscono nel punto in cui stai scrivendo.
- **Disegno**: la **penna** (disegna a mano sulla diapositiva, salvato come tratto di penna sulla pagina) e il **marcatore** (tratti più spessi e semitrasparenti), con spessore della penna; premi di nuovo lo strumento per annullare.
- **Progettazione**: temi, combinazione di colori e sfondo; master e layout.
- **Transizioni**: scegli come compare la diapositiva corrente. **Opzioni effetto** imposta la direzione; accanto ci sono la durata e l'audio. Con **Dopo** la presentazione avanza da sola passato quel tempo. **Applica a Tutte** dà la stessa transizione a tutte le diapositive; **Nessuna** la rimuove.

![La scheda Transizioni](img/slides-transitions.png)

- **Animazioni**: effetti di **Entrata**, **Enfasi** e **Uscita** per gli oggetti selezionati, e **Animazione percorso** per muoverli lungo un tracciato. **Opzioni effetto** imposta la direzione e se il testo entra tutto insieme o un paragrafo alla volta; **Trigger** avvia un effetto al clic su un altro oggetto. Il **Riquadro Animazione** elenca gli effetti in ordine con i loro tempi. **Anteprima** li riproduce sul telaio; **Nessuna** li rimuove.

![La scheda Animazioni](img/slides-animations.png)

Prova: seleziona la casella di testo del titolo ▸ scheda Animazioni ▸ scegli un effetto di entrata ▸ l'**Anteprima** lo riproduce sul telaio.

- **Presentazione**: presentare dall'inizio o dalla diapositiva corrente, più le impostazioni della presentazione. Un file salvato con gli intervalli avanza da solo; per cambiarlo apri **Imposta Presentazione**.
- **Revisione**: **nuovo commento** sulla diapositiva corrente (scritto nel file.pptx, visibile in PowerPoint). In **Correzione automatica** si decide che cosa correggere durante la digitazione.
- **Visualizza**: **Normale** (miniatura + telaio), **Visualizzazione Struttura** (sfoglia e salta in base al testo), **Sequenza Diapositive** (panoramica a griglia, doppio clic per modificare), **Visualizzazione di Lettura** (a schermo intero, pagina per pagina; Esc per uscire); in più **Schema Diapositiva**, **Visualizzazione Relatore**, **Presentazione Personalizzata** e **Nascondi Diapositiva**, e interruttori per **Righello**, **Griglia**, **Guide**, **Note** e il **Riquadro Miniature**. Riduci/ingrandisci/100 % e **Adatta alla Finestra** si trovano qui.
  - Questi interruttori valgono per la sessione: tornano al valore predefinito quando riapri l'app. Le eccezioni sono quelle che non vorresti perdere: le posizioni delle **guide** vengono salvate con la presentazione, e il riquadro Miniature ricorda la sua larghezza.
  - **Presentazione Personalizzata** sceglie quali diapositive riproduce una sessione chiosco, e viene salvata con la presentazione.

## Scrivere il testo

- Inizia una riga con `- `, `* ` o `1. `, scrivi del testo e premi Invio: diventa un elenco. Backspace all’inizio di una voce toglie il punto elenco e Tab la sposta di un livello.
- Durante la digitazione `1/2` diventa ½, la st di `1st` va in apice, `--` diventa un trattino lungo e le virgolette dritte diventano tipografiche. Premi subito Ctrl+Z (⌘Z) per riavere ciò che hai scritto. In **Revisione → Correzione automatica** puoi disattivare ogni correzione.
- In un testo misto un carattere latino cambia solo le lettere latine e i numeri; il testo coreano, cinese e giapponese mantiene il suo. Un carattere coreano cambia entrambi.

## Tabelle

- Quando si seleziona una tabella, nella barra multifunzione compaiono altre due schede. **Progettazione Tabella** contiene gli stili tabella, lo sfondo e i bordi. **Layout tabella** serve a inserire ed eliminare righe e colonne, unire e dividere celle e impostare dimensioni, allineamento e margini.

![Progettazione Tabella](img/slides-table-design.png)

- Portando il puntatore appena fuori dal bordo della tabella compare una freccia. Fare clic per selezionare tutta la riga o la colonna, oppure trascinare per selezionarne più di una. Con righe o colonne intere selezionate, Backspace le elimina e Canc cancella solo il testo.
- Trascinare la linea tra due colonne per cambiarne la larghezza, oppure fare doppio clic per adattare la colonna al testo. Tenendo premuto Maiusc mentre si trascina un angolo della tabella, anche il testo cambia dimensione.

## Menu contestuali

Il menu cambia in base al punto in cui fai clic destro:

- **Sul telaio vuoto**: nuova diapositiva (layout selezionabile), taglia/copia/incolla della diapositiva (anche **incolla come immagine** e **incolla mantenendo la formattazione originale**), duplica/elimina/nascondi diapositiva, **aggiungi sezione** (prima), rinomina/sposta su/sposta giù/rimuovi/comprimi tutto/espandi tutto la sezione, **formatta sfondo** / **cambia immagine di sfondo**, reimposta il layout della diapositiva.
- **Su un elemento selezionato**: modifica il testo, collegamento ipertestuale, dimensione e posizione, **allinea** (sinistra/centra orizzontalmente/destra/sopra/centra verticalmente/sotto) e distribuisci in orizzontale e in verticale, porta in primo piano / manda in secondo piano, raggruppa/scogruppa/raggruppa di nuovo, capovolgi in orizzontale/verticale, ritaglia immagine / sostituisci immagine / salva come immagine, cambia forma, **imposta come forma predefinita**, modifica punti; per gli elementi di testo si aggiungono anche grassetto/corsivo/sottolineato/elenchi puntati/numerazione. Mentre modifichi il testo, da qui si aprono anche le finestre **Carattere…** e **Paragrafo…**.
- **Su una tabella selezionata**: inserisci righe/colonne (sopra/sotto/a sinistra/a destra), elimina righe/colonne, unisci celle, dividi celle nel numero di colonne e righe indicato, **ombreggiatura cella**, ancoraggio del contenuto della cella (alto/centrato/basso).

## Contenuti

- Caselle di testo, forme (riempimento/contorno/ombra), immagini (ritaglio/sostituzione), tabelle, grafici (a colonne/a barre/a linee/a torta..., dati modificabili).
- Scheda **Progettazione Grafico**: compare quando è selezionato un grafico. **Layout rapido** dispone in un colpo titolo, legenda ed etichette, e **Cambia Tipo di Grafico** cambia il tipo. Nel grafico selezionato, un clic su una barra o una linea sceglie la serie, un altro clic solo quell’elemento, a cui dare un colore proprio.
- Scheda **Struttura SmartArt**: compare quando è selezionato un elemento SmartArt. Aggiungi o sposta voci e cambia layout, colori e stile. Fai doppio clic su una voce per modificarne il testo sul posto, oppure apri **Riquadro di testo** per modificarlo come elenco. Seleziona una casella di testo e scegli **Converti in SmartArt** nella scheda Home per trasformarne l’elenco in SmartArt.
- Master e layout: unificano caratteri, segnaposto e sfondi; le nuove diapositive ereditano il layout scelto.
- I colori e i caratteri del tema seguono il tema.

## Generazione con l'IA

- Il riquadro **Slides** della Home: dai un argomento o uno schema e l'IA costruisce la presentazione.
- Senza un modo per creare immagini (né il tuo piano ChatGPT tramite il programma Codex né la chiave di un provider di immagini) l'IA non può generare immagini, e la presentazione usa al loro posto immagini trovate con la ricerca di immagini; vedi [Modelli IA e impostazioni](help://ai-models). Se Google Antigravity è collegato, le immagini possono essere generate anche con il tuo piano Google AI.
- Continua a mettere a punto con il pannello IA.
- Clic destro su una selezione di testo o su un elemento immagine/video/audio ▸ **Nascondi la selezione all'IA** la toglie dagli occhi del modello (dettagli nel capitolo del pannello IA); una diapositiva con contenuto nascosto salta il controllo automatico via screenshot.

- Apri **Modello** nell’assistente IA e cerca per nome o filtra per finalità. Controlla le anteprime di copertina, contenuto e tabella o diagramma, quindi scegli **Usa questo stile** per le prossime diapositive generate dall’IA.

## Presentare ed esportare

- **Esporta in PDF**: rasterizzazione pagina per pagina in una finestra nascosta, con avanzamento e un controllo di timeout per presentazioni molto grandi.
- Esportazione in immagini: PNG per ogni pagina.
- **Esporta come video (MP4)** (menu File): crea un video con transizioni, animazioni, video e suoni. Può usare i commenti e gli intervalli registrati.
- **Presentazione**: presenta a schermo intero. Scegli una penna o un evidenziatore dal menu contestuale e decidi alla fine se tenere i segni sulle diapositive. Le scelte in **Imposta Presentazione** (ripetizione, diapositive, avanzamento) sono salvate nel file.
- **Registra** (scheda **Presentazione**): registra la voce e il tempo di ogni diapositiva mentre presenti. Se scegli di tenerla, l’audio entra nel documento. Non viene inviato da nessuna parte.
- Scheda **Riproduzione**: compare quando è selezionato un video o un audio. Permette di tagliarlo, regolare volume, ripetizione e avvio, o riprodurlo in tutte le diapositive.

## Salvataggio

Andata e ritorno completo in.pptx: le pagine non toccate restano identiche byte per byte; note, master e annotazioni vengono conservati.
