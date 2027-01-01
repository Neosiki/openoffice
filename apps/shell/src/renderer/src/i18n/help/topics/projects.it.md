# Progetti

Un progetto è una cartella del tuo PC. Scegli un progetto in un pannello IA e l'IA lavora conoscendo i file, le istruzioni, la memoria e le chat di quella cartella. Tieni in un'unica cartella i documenti di uno stesso lavoro: una chat iniziata in Docs può continuare in Hangul o in Slides, senza dover rispiegare il contesto in ogni documento.

Un progetto si apre in una scheda tutta sua, dove mantieni coerenti i documenti di uno stesso lavoro. Quando cambia una data, un orario, un importo o un luogo che più documenti hanno in comune, l'app trova quello vecchio in ogni documento e cambia tutto in una volta. Lo fa sul tuo PC senza IA, quindi funziona anche con l'IA disattivata.

## Scegliere un progetto

- Nel pannello IA di ogni editor, il nome del progetto attuale si trova a sinistra, sotto il campo di input. Se non ne hai scelto nessuno, c'è scritto **Nessun progetto**. **Ask AI** della Home risponde sui tuoi file preferiti e non ha un progetto.
- Fai clic sul nome per aprire l'elenco: progetti **Fissati** e **Recenti**, **Nuovo progetto**, **Aggiungi cartella** e **Nessun progetto**. Scrivi nella casella in alto per cercare; se nessun progetto corrisponde, puoi crearne uno nuovo con quel nome.
- Passando il puntatore su una riga compaiono fissa, **Apri cartella** e **Togli dall'elenco**. Togliere un progetto dall'elenco lascia la cartella e i suoi file come sono.
- Un progetto la cui cartella è stata spostata o eliminata appare attenuato come **Cartella mancante**. Fai clic e scegli la cartella spostata per continuare con lo stesso progetto.
- Se apri un documento che si trova nella cartella di un progetto, quel progetto è già scelto. Se per quel documento passi a **Nessun progetto**, resta così anche la volta successiva che lo apri. Anche il progetto che scegli per un documento fuori dalla cartella viene ricordato per quel documento.
- Il progetto scelto vale dalla richiesta successiva di quel pannello. Cambiarlo a metà di una chat avvia una nuova chat; quella in cui eri rimane dov'era.
- Quando un progetto è scelto, accanto al suo nome c'è un piccolo pulsante con la sola icona. Passaci sopra il mouse per leggerne il nome, **Apri il progetto**. Apre la scheda del progetto.

## Nuovo progetto e Aggiungi cartella

- **Nuovo progetto**: scrivi un nome e nella tua cartella di salvataggio predefinita (all'inizio `Documenti\GenOffice`; puoi cambiarla nelle Impostazioni) viene creata una cartella con quel nome. **Crea altrove…** ti permette di scegliere un'altra posizione. Se una cartella con quel nome esiste già, ti viene chiesto se usarla come progetto, e **Usa questa cartella** parte da lì. Se quella cartella è già un progetto del tuo elenco, si apre subito, senza domande.
- **Aggiungi cartella** (**Usa una cartella esistente** nella schermata Progetti della Home): usa una cartella che hai già. Le sue sottocartelle sono comprese. Non si possono scegliere un'intera unità, l'intera cartella utente né cartelle che contengono dati di accesso o i dati dell'app.
- Se apri un documento che si trova nella cartella di un progetto non presente nel tuo elenco, sotto il campo di input compare «Questo documento è nella cartella del progetto "…"» con un pulsante **Usa**. Fare clic equivale ad Aggiungi cartella.
- Quando una cartella ricevuta da un'altra persona contiene già istruzioni o memoria, `AGENTS.md` o `CLAUDE.md`, oppure chat scritte su un altro PC, l'app te le mostra una volta e chiede. **Mostra tutto** ti fa leggere tutto prima. **Usa con le istruzioni** prende tutto. **Usa senza istruzioni** tiene quelle istruzioni e quella memoria lontane dall'IA, nasconde le chat degli altri PC e smette di aggiungere memoria; la lettura dei file continua a funzionare. Più tardi puoi cambiare con **Usa anche le istruzioni** dalle impostazioni del progetto. Se premi **Annulla** o chiudi la domanda senza scegliere, la cartella non viene aggiunta.
- Dopo di che la domanda non torna. Se le istruzioni o la memoria cambiano fuori da GenOffice, il pannello IA mostra una volta «Le istruzioni sono cambiate», e **Visualizza** apre quella parte delle impostazioni del progetto.

## La scheda del progetto

Apri un progetto da **Progetti** nella Home oppure con **Apri il progetto** in un pannello IA. A sinistra c'è la chat del progetto e al centro i tuoi documenti.

- **Documenti che prepari**: quelli che restano coerenti tra loro. La prima volta la scheda ti chiede di sceglierli. **Salta** rimanda la scelta. Finché i documenti scelti sono meno di due, **Scegli i documenti**, sotto **Contenuti comuni**, la riapre; dopo, lo fa il pulsante **Documenti**. Dopo la scelta, i documenti che l'IA crea in questo progetto e quelli della cartella che modifichi e salvi nell'app si aggiungono da soli.
- **Documenti di riferimento**: gli altri file. L'uniformazione non li cambia mai, e nemmeno l'IA, a meno che tu non prema **Inizia** in un piano. Per spostare un documento da un elenco all'altro, trascina la riga o usa il suo menu. Resta dove lo metti.
- Ogni riga dice che cosa resta da fare: punti vecchi, punti modificati da controllare, oppure **Non si può uniformare** e il motivo, per esempio una password, modifiche non salvate o un altro programma che usa il file. La Home mostra questi numeri accanto al nome del progetto.
- Puoi affiancare la scheda a un documento nella vista divisa, ma non spostarla in una finestra separata.

## Contenuti comuni

I **Contenuti comuni** sono ciò che più documenti hanno in comune: date, orari, importi e testi come un luogo o un nome.

- **Aggiungi contenuto comune** ne aggiunge uno. Un testo può avere una forma breve, per esempio «Palazzo Civico» per «Palazzo Civico, auditorium al secondo piano».
- L'app trova anche date, orari e importi ripetuti in due o più documenti. Premi **Vedi**, spunta quelli che vuoi, correggi i nomi e aggiungili. **Non mostrare più** ne scarta uno per sempre. L'app non suggerisce testi.
- Se un importo suggerito è anche in una cella di Excel, i due si possono collegare. L'app ti avvisa quando la cella cambia, e i contenuti comuni cambiano solo quando premi **Cambia**.
- **Modifica** cambia un valore. L'app ricorda quello vecchio e lo cerca nei documenti che prepari. Se nessun documento contiene il valore aggiunto, ti chiede che cosa c'è scritto adesso.

## Punti da uniformare

**Vedi i punti da uniformare** mostra, documento per documento, che cosa diventerebbe che cosa. Non è ancora cambiato nulla.

- Lo stesso valore viene trovato in forme diverse, come «13 marzo 2027», «sabato 13 marzo» e «2027-03-13». Quello nuovo viene scritto come fa quel documento, con il giorno della settimana giusto.
- I punti di cui l'app è sicura sono spuntati. Altri, come una data dopo «l'anno scorso» o un numero senza valuta, non lo sono, e il motivo è indicato.
- **Uniforma N punti** cambia i punti spuntati. Cambia solo il testo, la formattazione resta.
- Un punto sicuro a cui togli la spunta, o per cui premi **Lascia com’è**, non conta più come vecchio. **Mostra di nuovo** lo riporta.
- **Testo simile** e **Da modificare a mano** sono punti che l'app mostra soltanto, come il testo in una formula. Apri il documento e cambiali lì.
- Un documento aperto viene riaperto dopo l'uniformazione: si perdono la sua cronologia di annullamento e ciò che stavi scrivendo nel suo pannello IA. Un documento con modifiche non salvate resta fuori, quindi salvalo prima.
- In un documento con le revisioni non è spuntato nulla, e ciò che l'app cambia non viene registrato come revisione.
- Funziona con i file `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` e `.xmind`.

## Che cosa non viene cercato

Alla fine l'app rilegge i documenti e dice che cosa resta. Non cerca quanto segue, quindi controllalo tu.

- Le espressioni contate a partire da una data, come «due settimane prima dell'evento».
- Il testo nelle immagini, gli indirizzi dei link, le proprietà del documento come titolo e autore, e le macro.
- I documenti che non è riuscita a leggere. Nei documenti di riferimento conta soltanto i punti vecchi.

## Punti modificati e ritorno indietro

- L'app conserva una copia del documento di prima di ogni modifica, sia che tu l'abbia uniformato sia che l'abbia fatto modificare dall'IA. Premi **Controlla** nella riga del documento per vedere i punti modificati.
- **Torna indietro** riporta il file a com'era prima dell'ultima modifica, anche dopo aver chiuso l'app. Se poi hai modificato il documento, l'app chiede prima, perché anche ciò che hai cambiato va perso. I contenuti comuni mantengono il loro valore. **Ripristina le modifiche** rimette la modifica.
- **Controllo finito** elimina le copie. Vengono comunque eliminate dopo 30 giorni.
- Quando apri il documento, i punti modificati sono segnati in giallo finché non premi **Controllo finito** o **Torna indietro**, o non fai lì una nuova richiesta all'IA. I segni non vengono mai salvati, stampati o esportati. Alcuni punti, come intestazioni e piè di pagina, non hanno segno.

## Quando cambi un valore in un documento

- Se cambi a mano un valore comune in uno dei documenti che prepari e lo salvi, una riga sopra il documento dice quanti punti vecchi restano negli altri.
- **Vedi i punti da uniformare** porta il tuo valore nei contenuti comuni e apre i punti. **Solo in questo documento** lascia gli altri documenti come sono. Se chiudi la riga, il documento mostra nella scheda del progetto **Valore diverso qui** con **Decidi**.
- Ctrl+F6 va dal documento a quella riga, ed Esc torna indietro.
- Un importo cambiato in una cella di Excel come semplice numero, senza valuta, non viene notato. Cambia tu i contenuti comuni.

## Contenuti comuni e IA

- In un progetto usato con le sue istruzioni, i contenuti comuni accompagnano le tue richieste. Disattiva **Invia insieme alle richieste all’IA** per un valore che non vuoi inviare.
- Un valore che compare anche in un documento con parti nascoste all'IA non viene inviato. Se l'app non può esserne sicura, per esempio perché un altro documento ha modifiche non salvate, quella richiesta parte senza alcun contenuto comune.
- Scrivi nella chat del progetto che qualcosa è cambiato, per esempio «l'evento è spostato al 21 marzo», e l'IA lo propone in una scheda **Modifica i contenuti comuni**. I contenuti comuni cambiano solo quando premi **Cambia e vedi i punti da uniformare**, e i documenti solo quando li uniformi.

## Affidare un lavoro

Nella chat del progetto scrivi per esempio «Prepara i documenti di quest'anno a partire dal workshop di primavera dell'anno scorso». L'IA suddivide il lavoro in documenti e l'app li scrive in background. Possono essere documenti nuovi o modifiche a quelli che hai già, come spiegato più sotto in **Modificare i documenti che hai già**. Puoi affidare fino a dodici documenti Hangul, Word, Excel, PowerPoint e Markdown alla volta.

- Con due o più documenti, con valori per i contenuti comuni o quando va modificato un documento che hai già, si apre prima **Controlla prima di iniziare**. Usa **Togli** per un documento che non vuoi e **Modifica** per una data o un luogo, poi premi **Inizia**. Prima di allora non viene scritto nulla. Un solo documento nuovo inizia subito.
- **Uno dopo l’altro** finisce un documento prima del successivo. **Contemporaneamente** finisce prima, ma si esaurisce prima anche il limite del tuo abbonamento, e gli altri documenti aspettano se il PC ha poca memoria. Le IA gratuite, le IA sul tuo PC, Antigravity e GitHub Copilot scrivono un documento alla volta.
- La scrittura continua mentre apri altri documenti o chiudi la scheda del progetto. Le righe sotto **Documenti che prepari** mostrano a che punto è ciascuno, e **Interrompi** lo ferma.
- Quando qualcosa non si trova in nessun file, l'IA chiede una volta per ogni documento. Premi **Rispondi** nella sua riga. Ciò che lasci senza risposta resta nel documento come ○○○.
- Se si raggiunge un limite o una connessione si blocca, i documenti scritti con quell'IA si fermano. Nessun'altra IA subentra da sola, e nulla riparte finché non premi **Riprendi**, anche quando il limite non c'è più.
- Chiudere l'app ferma il lavoro. Se ci sono documenti ancora in scrittura, l'app chiede una volta. Quando la riapri, i documenti interrotti sono ancora lì, e quelli già creati non vengono creati di nuovo.
- Un documento finito porta il segno **Nuovo documento** finché non lo apri. Aprilo e controlla che ciò che ha scritto l'IA sia giusto.
- L'IA che scrive i documenti legge solo i file di questo progetto. Non può cercare sul web né aggiungere foto, e non usa i tuoi server MCP né le tue abilità.
- I nuovi documenti vengono salvati nella cartella principale del progetto. Ciò che è già stato scritto e le tue risposte restano solo su questo PC, finché il documento non viene creato.

## Modificare i documenti che hai già

Nella chat del progetto scrivi per esempio «Il pranzo ora è a buffet, riportalo nei documenti»: l'IA trova i documenti che ne parlano e li modifica. Prima di modificare un documento che hai già, il piano viene sempre mostrato, anche per un solo documento, e nulla cambia finché non premi **Inizia**.

- Chiedi «la relazione di quest'anno a partire da quella dell'anno scorso» e l'IA modifica una copia. Il vecchio documento resta com'è, e formattazione, tabelle e immagini vengono mantenute in quello nuovo. Nel piano puoi passare da **Modifica una copia** a **Scrivi da zero**.
- L'IA modifica testo, paragrafi e righe delle tabelle e, nei file Excel, valori, formule e righe. Non può modificare la formattazione, le immagini, i grafici o le colonne di una tabella, né aggiungere nuove tabelle o diapositive. Per questo apri il documento e modificalo lì.
- Puoi continuare a scrivere nel documento e salvarlo mentre l'IA ci lavora. Se ha modifiche non salvate, l'IA aspetta che tu salvi. Se è aperto in un altro programma come Word, aspetta che venga chiuso lì. Quando le modifiche vengono inserite, un documento che hai aperto viene riaperto e non puoi più annullare ciò che vi avevi fatto prima.
- Al termine premi **Controlla** nella riga del documento per vedere uno per uno i punti modificati dall'IA. Se va bene, premi **Controllo finito**. Altrimenti premi **Torna indietro**.
- I punti che nel frattempo hai modificato e salvato tu restano come li hai scritti. In **Non inserito** vedi il tuo testo e quello dell'IA uno accanto all'altro, e **Usa il testo dell’IA** cambia solo quel punto. Se l'app non trova dove mettere un testo, usa **Copia testo** e inseriscilo tu.
- I documenti che non si possono modificare sono elencati nel piano con il motivo. Un documento con revisioni registrate, con parti nascoste all'IA, con una password o una firma, o non scaricato su questo PC non viene né modificato né copiato. Di un file di sola lettura si può modificare solo una copia.
- Nemmeno un documento che hai scelto tu come documento di riferimento viene modificato. Premi **Sposta tra i documenti che prepari** nel piano per permetterlo. Ogni documento di riferimento che l'IA modifica passa tra i documenti che prepari.
- Se in seguito cambia un file che l'IA ha letto per uno di questi documenti, te lo dice la riga del documento. **Aggiorna** prepara un piano per riportare i cambiamenti, e nulla cambia finché non premi **Inizia**. Con **Lascia com’è** non ti viene più segnalato quel cambiamento.

## Istruzioni e memoria

- Le **istruzioni** sono le regole di questo progetto, per esempio «Scrivi i resoconti per punti e non abbreviare mai il nome dell'ente». Scrivile nelle impostazioni del progetto e premi **Salva**. Se nella cartella principale ci sono `AGENTS.md` o `CLAUDE.md`, vengono letti anche quelli, e puoi disattivarli dalle impostazioni del progetto.
- Finché le istruzioni sono vuote puoi usare **Crea bozza con l’IA**. L'IA legge l'inizio dei documenti che scegli e propone frasi su come lavori; tu le scegli, le modifichi e le aggiungi. Nella chat del progetto, una richiesta come «D'ora in poi non mettere il nome del referente negli avvisi» fa comparire una scheda **Aggiungere questo alle istruzioni?** In entrambi i casi le istruzioni cambiano solo quando premi il pulsante.
- La **memoria** sono appunti che l'IA scrive durante le chat: fatti, preferenze e decisioni che serviranno più avanti, uno per riga con la data. Ogni volta che ne scrive uno, il pannello IA mostra «Ricordato: …» con un pulsante **Cancella**. Se quell'appunto è già stato eliminato, la riga dice «Memoria cancellata: …» e non ha il pulsante **Cancella**. Non ti chiede il permesso prima.
- Quando la memoria si allunga, il pannello IA mostra «La memoria è diventata lunga» con **Riordina**. Premendolo si uniscono gli appunti che si sovrappongono o non sono più attuali. La versione precedente viene conservata e **Annulla** la ripristina. Il riordino avviene solo quando premi il pulsante, e invia una richiesta all'IA.
- Nelle impostazioni del progetto puoi eliminare appunti, modificare tutta la memoria e disattivarla. Disattivata, non si scrive niente di nuovo e la memoria esistente continua a essere letta.
- Le istruzioni molto lunghe perdono la parte finale, e il pannello IA te lo segnala. La memoria viene sempre inviata per intero, per quanto lunga.

## I file che vede l'IA

- A ogni richiesta l'IA riceve il nome del progetto, le istruzioni, la memoria e un elenco con i nomi dei file della cartella. Quando le serve il contenuto di un file, lo legge da sola, come un allegato, quindi le parti nascoste all'IA restano nascoste.
- Non legge i documenti aperti con modifiche non salvate, i file nascosti il cui nome inizia con un punto né la cartella `.ieumoffice`.
- Per tenere un file lontano dall'IA, premi **Nascondi all'IA** nella sezione File delle impostazioni del progetto. Puoi annullarlo. Il file continua a comparire nei risultati di ricerca della Home.
- Nelle cartelle sincronizzate da OneDrive, Google Drive e servizi simili, i file non scaricati su questo PC appaiono come «Non su questo PC». Quando l'IA vuole leggerne uno, ti viene prima chiesto se scaricarlo.
- Digita `@` nel campo di input e dopo i documenti aperti compare «File di questo progetto». Sceglierne uno lo allega. Vedi [Il pannello dell'assistente IA](help://ai-panel).
- I nuovi documenti che l'IA crea in un progetto vengono salvati nella cartella del documento attuale, oppure nella cartella principale del progetto se la richiesta parte dalla chat del progetto. Se il nome è già occupato, viene aggiunto `(2)` così nessun file viene sostituito.

## Chat

- Un pannello IA con un progetto scelto mostra in alto il titolo della chat attuale. Fai clic per vedere l'elenco delle chat di questo progetto, una casella di ricerca e **Nuova chat**. Qualsiasi chat dell'elenco si può riprendere in qualsiasi editor.
- Ciò che è stato fatto in un altro editor appare su una riga sola, per esempio «3 strumenti eseguiti in Hangul "relazione.hwp"». L'IA usa solo gli strumenti dell'editor in cui ti trovi.
- Aprendo un documento compare l'ultima chat usata in quel documento. Se due finestre hanno aperta la stessa chat, un messaggio inviato in una compare subito nell'altra.
- Le chat scritte su un altro PC sono contrassegnate con **Altro PC**.
- Nell'elenco puoi rinominare o eliminare le chat. Una chat eliminata finisce nel cestino.
- Le chat che un documento aveva prima di questa funzione si trovano in fondo all'elenco, sotto **Chat precedenti di questo documento**.
- Le chat con **Nessun progetto** vengono salvate per documento, come prima. In Ask AI della Home, la chat finisce quando chiudi l'app.

## Le impostazioni del progetto

**Impostazioni**, in alto nella scheda del progetto, apre quanto segue.

- **Generale**: il nome (cambiarlo non rinomina la cartella), il percorso della cartella, **Apri in Esplora file** (su Mac **Mostra nel Finder**), lo stato e se l'IA legge `AGENTS.md` e `CLAUDE.md` e conserva la memoria. Quando il progetto è usato senza istruzioni, compare **Usa anche le istruzioni**.
- **Affidare un lavoro**: se mostrare il piano prima di iniziare (prima di modificare un documento che hai già viene sempre mostrato), l'ordine di scrittura e quanti documenti contemporaneamente, se tenere attivo il PC durante la scrittura, e le notifiche. In **IA da usare** puoi scegliere un'IA per la chat di questo progetto e un'altra per scrivere i documenti. Queste impostazioni restano solo su questo PC.
- **Istruzioni**: la casella delle istruzioni, e gli `AGENTS.md` e `CLAUDE.md` letti insieme.
- **Memoria**: l'elenco degli appunti, **Modifica tutto** e **Riordina**.
- **File**: i file che l'IA vede e quelli tenuti fuori. Fai clic sul nome di un file per aprirlo.
- **Chat**: le chat di questo progetto. Fai clic su una per aprire il documento in cui è stata usata l'ultima volta e continuare in quel pannello IA.
- Questa pagina rilegge la cartella ogni volta che viene mostrata, così un appunto che l'IA ha appena memorizzato compare senza uscirne. Se il file delle istruzioni o della memoria è cambiato fuori da GenOffice mentre lo modificavi, **Salva** chiede prima: **Ricarica** legge il file cambiato e **Salva comunque** lo sovrascrive con le tue modifiche.

## Cosa resta nella cartella, e cose da sapere

- Istruzioni, memoria, contenuti comuni e chat sono conservate come file di testo in una cartella `.ieumoffice` dentro la cartella del progetto. Se sposti la cartella o la copi su un altro PC, viaggiano con lei. Sull'altro PC, sceglila una volta con **Aggiungi cartella** in un pannello IA o con **Usa una cartella esistente** nella schermata Progetti della Home.
- La cartella `.ieumoffice` viene creata solo quando c'è qualcosa da scrivere. Puoi aprire e modificare i suoi file con il Blocco note.
- Le copie di prima di una modifica restano su questo PC e non nella cartella, quindi da un altro PC non si può tornare indietro su quella modifica. Anche il testo dei file che l'IA ha letto per creare o modificare un documento resta su questo PC, così l'app può accorgersi quando uno di essi cambia.
- Quello che scrivi in una chat può finire nella memoria. Per tenere fuori qualcosa, eliminalo con **Cancella** sulla riga «Ricordato» oppure disattiva la memoria.
- Se scegli una cartella sincronizzata come progetto, anche istruzioni, memoria e chat vengono caricate su quel servizio. L'app te lo dice una volta, la prima volta che la scegli.
- In una cartella condivisa usata da più persone, memoria e chat possono mescolarsi.
- In una cartella in cui l'app non può scrivere, per esempio una di sola lettura, istruzioni e lettura dei file funzionano ancora, ma chat e memoria non vengono salvate. Il pannello IA te lo segnala. In una cartella così non si possono modificare nemmeno i contenuti comuni e gli elenchi dei documenti.
- La finestra dell'agente non usa ancora i progetti. L'app impedisce a un agente di leggere o modificare i file nella cartella `.ieumoffice`, ma non può impedire tutto ciò che fa un comando. Perciò, in una cartella con materiale che non conosci usa uno dei modi che chiedono prima. Vedi [Modalità agente](help://agent-mode).
