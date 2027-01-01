# Projekty

Projekt je jedna složka ve vašem počítači. Když v panelu AI vyberete projekt, AI pracuje se znalostí souborů, pokynů, paměti a konverzací z této složky. Dokumenty k jedné práci mějte v jedné složce: konverzaci začatou v Docs pak můžete dokončit v hangulu nebo Slides a nemusíte v každém dokumentu znovu vysvětlovat souvislosti.

Projekt se otevírá na vlastní kartě, kde udržujete dokumenty jedné práce ve shodě. Když se změní datum, čas, částka nebo místo, které mají dokumenty společné, aplikace najde starý údaj v každém z nich a vše změní najednou. Dělá to na vašem počítači bez AI, takže to funguje i s vypnutou AI.

## Výběr projektu

- V panelu AI každého editoru je název aktuálního projektu vlevo pod vstupním polem. Když žádný vybraný není, stojí tam **Bez projektu**. **Ask AI** na stránce Domů se ptá na soubory s hvězdičkou a projekt nemá.
- Kliknutím otevřete seznam: projekty **Připnuté** a **Nedávné**, **Nový projekt**, **Přidat složku** a **Bez projektu**. Hledat můžete psaním do pole nahoře; když žádný projekt neodpovídá, můžete rovnou vytvořit nový s tímto názvem.
- Po najetí myší na řádek se objeví připnutí, **Otevřít složku** a **Odebrat ze seznamu**. Odebrání projektu ze seznamu složku ani její soubory nijak nemění.
- Projekt, jehož složka byla přesunuta nebo smazána, je zašedlý a označený **Složka nenalezena**. Klikněte na něj a vyberte přesunutou složku; projekt pak pokračuje beze změny.
- Když otevřete dokument ze složky projektu, je tento projekt už vybraný. Pokud dokument přepnete na **Bez projektu**, zůstane tak i při dalším otevření. Projekt vybraný pro dokument mimo složku si tento dokument také pamatuje.
- Vybraný projekt platí od dalšího požadavku v daném panelu. Pokud ho změníte uprostřed konverzace, začne nová konverzace a ta předchozí zůstane, kde byla.
- Když je vybraný projekt, je vedle jeho názvu malé tlačítko jen s ikonou. Když na něj najedete myší, zobrazí se jeho název **Otevřít projekt**. Tlačítko otevře kartu projektu.

## Nový projekt a přidání složky

- **Nový projekt**: zadejte název a ve výchozí složce pro ukládání vznikne složka s tímto názvem (zpočátku je to `Dokumenty\GenOffice`, změnit ji lze v Nastavení). Tlačítkem **Vytvořit jinde…** zvolíte jiné umístění. Pokud složka s tímto názvem už existuje, aplikace se zeptá, zda ji použít jako projekt, a **Použít tuto složku** s ní začne. Pokud je tato složka už projektem ve vašem seznamu, rovnou se otevře bez dotazu.
- **Přidat složku** (na obrazovce Projekty na stránce Domů **Použít existující složku**): jako projekt poslouží složka, kterou už máte, i se všemi podsložkami. Nelze vybrat celý disk, celou uživatelskou složku ani složky s přihlašovacími údaji nebo s daty aplikace.
- Když otevřete dokument ze složky projektu, který ve vašem seznamu není, objeví se pod vstupním polem „Tento dokument je ve složce projektu ‚…‘“ a tlačítko **Použít**. Kliknutí na něj má stejný účinek jako Přidat složku.
- Pokud složka, kterou jste od někoho dostali, už obsahuje pokyny nebo paměť, soubory `AGENTS.md` či `CLAUDE.md` nebo konverzace z jiného počítače, aplikace vám je jednou ukáže a zeptá se. Tlačítkem **Zobrazit vše** si nejdřív přečtete všechno. **Použít i s pokyny** převezme vše. **Použít bez pokynů** tyto pokyny a tuto paměť AI neposílá, skryje konverzace z jiných počítačů a do paměti nic nepřidává; čtení souborů funguje dál. V nastavení projektu to můžete později změnit tlačítkem **Použít i pokyny**. Když kliknete na **Zrušit** nebo dotaz zavřete bez volby, složka se nepřidá.
- Potom už se aplikace neptá. Pokud se pokyny nebo paměť změní mimo GenOffice, panel AI jednou zobrazí „Pokyny se změnily“ a tlačítko **Zobrazit** otevře příslušnou část nastavení projektu.

## Karta projektu

Projekt otevřete v části **Projekty** na Domů nebo tlačítkem **Otevřít projekt** v panelu AI. Vlevo je konverzace projektu a uprostřed vaše dokumenty.

- **Dokumenty, které vytváříte**, se vzájemně sjednocují. Napoprvé se vás karta zeptá, které to mají být. **Přeskočit** to odloží. Dokud nejsou vybrané aspoň dva dokumenty, otevře výběr znovu **Vybrat dokumenty** v části **Společný obsah**, potom tlačítko **Dokumenty**. Dokumenty, které AI v tomto projektu vytvoří, a dokumenty ze složky, které v aplikaci upravíte a uložíte, se pak přidávají samy.
- **Referenční dokumenty** jsou ostatní soubory. Sjednocení je nikdy nezmění a AI je nezmění, dokud v plánu nestisknete **Spustit**. Dokument přesunete do druhého seznamu přetažením řádku nebo z jeho nabídky. Zůstane tam, kam ho dáte.
- Každý řádek říká, co zbývá: stará místa, změněná místa ke kontrole, nebo **Nelze sjednotit** a důvod, třeba heslo, neuložené změny nebo jiný program, který soubor používá. Domů ukazuje tyto počty vedle názvu projektu.
- Kartu můžete dát vedle dokumentu v rozděleném zobrazení, ale nelze ji přesunout do samostatného okna.

## Společný obsah

**Společný obsah** je to, co mají dokumenty společné: data, časy, částky a text, například místo nebo název.

- **Přidat společný obsah** přidá jednu položku. Text může mít krátkou podobu, třeba „Radnice“ pro „Radnice, sál ve 2. patře“.
- Aplikace sama najde i data, časy a částky, které se opakují ve dvou nebo více dokumentech. Klikněte na **Zobrazit**, zaškrtněte, co chcete, opravte názvy a přidejte je. **Příště nezobrazovat** položku natrvalo vyřadí. Text aplikace nenavrhuje.
- Pokud je navržená částka také v buňce Excelu, lze je propojit. Aplikace oznámí, když se buňka změní, a společný obsah se změní teprve po kliknutí na **Změnit**.
- **Upravit** změní hodnotu. Aplikace si starou pamatuje a hledá ji v dokumentech, které vytváříte. Když přidaná hodnota není v žádném dokumentu, zeptá se, co v nich stojí teď.

## Místa ke sjednocení

**Zobrazit místa ke sjednocení** ukáže u každého dokumentu, co by se na co změnilo. Zatím se nic nezměnilo.

- Stejná hodnota se najde v různých podobách, například „13. března 2027“, „sobota 13. března“ a „2027-03-13“. Nová se zapíše tak, jak ji píše daný dokument, se správným dnem v týdnu.
- Místa, kterými si je aplikace jistá, jsou zaškrtnutá. Jiná, třeba datum za slovy „loni“ nebo číslo bez měny, zaškrtnutá nejsou a důvod je uveden.
- **Sjednotit N míst** změní zaškrtnutá místa. Změní se jen text, formátování zůstane.
- Jisté místo, u kterého zaškrtnutí zrušíte nebo kliknete na **Ponechat, jak je**, se už nepočítá jako staré. **Znovu zobrazit** ho vrátí.
- **Podobný text** a **K ruční úpravě** jsou místa, která aplikace jen ukazuje, například text ve vzorci. Otevřete dokument a změňte je tam.
- Otevřený dokument se po sjednocení otevře znovu. Přijde přitom o historii vrácení zpět a o text, který právě píšete v jeho panelu AI. Dokument s neuloženými změnami se vynechá, proto ho nejdřív uložte.
- V dokumentu se sledováním změn není zaškrtnuto nic a to, co aplikace změní, se nesleduje.
- Funguje to se soubory `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` a `.xmind`.

## Co se nehledá

Nakonec aplikace dokumenty znovu přečte a řekne, co zbylo. Následující věci nehledá, zkontrolujte je tedy sami.

- Údaje počítané od data, například „dva týdny před akcí“.
- Text v obrázcích, adresy odkazů, vlastnosti dokumentu, jako je název a autor, a makra.
- Dokumenty, které nešlo přečíst. V referenčních dokumentech stará místa jen počítá.

## Změněná místa a návrat zpět

- Aplikace si nechává kopii dokumentu z doby před každou změnou, ať jste ho sjednotili, nebo ho nechali upravit AI. Kliknutím na **Zkontrolovat** v řádku dokumentu uvidíte změněná místa.
- **Vrátit zpět** vrátí soubor do stavu před poslední změnou, a to i po zavření aplikace. Pokud jste dokument potom upravili, aplikace se nejdřív zeptá, protože o tyto úpravy také přijdete. Společný obsah si hodnotu ponechá. **Zrušit vrácení** změnu obnoví.
- **Zkontrolováno** kopie smaže. Po 30 dnech se smažou tak jako tak.
- Když dokument otevřete, jsou změněná místa označená žlutě, dokud nekliknete na **Zkontrolováno** nebo **Vrátit zpět**, případně tam AI nepošlete nový požadavek. Označení se nikdy neukládá, netiskne ani neexportuje. Některá místa, třeba záhlaví a zápatí, označení nemají.

## Když změníte hodnotu v dokumentu

- Když v některém z dokumentů, které vytváříte, ručně změníte společnou hodnotu a dokument uložíte, řádek nad dokumentem řekne, kolik starých míst zbývá v ostatních.
- **Zobrazit místa ke sjednocení** převezme vaši hodnotu do společného obsahu a otevře místa. **Jen v tomto dokumentu** nechá ostatní dokumenty být. Když řádek zavřete, zůstane u dokumentu na kartě projektu **Zde jiná hodnota** s tlačítkem **Rozhodnout**.
- Ctrl+F6 přejde z dokumentu na tento řádek a Esc zpět.
- Částky, kterou v buňce Excelu změníte jen jako číslo bez měny, si aplikace nevšimne. Společný obsah pak změňte sami.

## Společný obsah a AI

- V projektu používaném i s pokyny se společný obsah posílá spolu s vašimi požadavky. Hodnotu vynecháte, když u ní vypnete **Posílat spolu s požadavky na AI**.
- Hodnota, která stojí i v dokumentu s částmi skrytými před AI, se neposílá. Když si aplikace nemůže být jistá, například proto, že jiný dokument má neuložené změny, odejde požadavek bez jakéhokoli společného obsahu.
- Napište v konverzaci projektu, že se něco změnilo, třeba „akce se přesouvá na 21. března“, a AI to navrhne na kartičce **Změnit společný obsah**. Společný obsah se změní teprve po kliknutí na **Změnit a zobrazit místa ke sjednocení** a dokumenty teprve tehdy, když je sjednotíte.

## Zadávání práce

Napište v konverzaci projektu třeba „Připrav letošní dokumenty podle loňského jarního workshopu“. AI rozdělí práci na dokumenty a aplikace je píše na pozadí. Mohou to být nové dokumenty, nebo změny v těch, které už máte, jak popisuje část **Úpravy dokumentů, které už máte** níže. Najednou můžete zadat až dvanáct dokumentů Hangul, Word, Excel, PowerPoint a Markdown.

- Když jde o dva nebo více dokumentů, když jsou k dispozici hodnoty pro společný obsah nebo když se má změnit dokument, který už máte, otevře se nejdřív **Před spuštěním zkontrolujte**. Dokument, který nechcete, odeberete tlačítkem **Vynechat**, datum nebo místo změníte tlačítkem **Upravit** a pak stisknete **Spustit**. Předtím se nic nepíše. Jediný nový dokument se začne psát hned.
- **Postupně** dokončí jeden dokument, než začne další. **Současně** je hotovo dřív, ale rychleji se vyčerpá i limit předplatného. Když počítači dochází paměť, ostatní dokumenty počkají. Bezplatné AI, AI ve vašem počítači, Antigravity a GitHub Copilot píšou vždy jen jeden dokument.
- Psaní pokračuje, i když otevřete jiné dokumenty nebo zavřete kartu projektu. Řádky v části **Dokumenty, které vytváříte** ukazují, jak daleko který je, a **Zastavit** ho zastaví.
- Když něco není v žádném souboru, AI se u každého dokumentu jednou zeptá. Stiskněte v jeho řádku **Odpovědět**. Co necháte bez odpovědi, zůstane v dokumentu jako ○○○.
- Když se vyčerpá limit nebo s připojením nelze pokračovat, dokumenty psané touto AI se zastaví. Žádná jiná AI je sama nepřevezme a nic se znovu nerozběhne, dokud nestisknete **Pokračovat**, ani když se limit obnoví.
- Zavřením aplikace se práce zastaví. Pokud se dokumenty ještě píšou, aplikace se jednou zeptá. Při dalším otevření tu zastavené dokumenty pořád jsou a ty, které už vznikly, se nevytvářejí znovu.
- Hotový dokument má označení **Nový dokument**, dokud ho neotevřete. Otevřete ho a zkontrolujte, že je to, co AI napsala, správně.
- AI, která dokumenty píše, čte jen soubory tohoto projektu. Nemůže hledat na webu ani přidávat fotky a nepoužívá vaše servery MCP ani dovednosti.
- Nové dokumenty se ukládají do horní úrovně složky projektu. Rozepsaný text a vaše odpovědi zůstávají jen v tomto počítači, dokud dokument nevznikne.

## Úpravy dokumentů, které už máte

Napište v konverzaci projektu třeba „Oběd bude formou bufetu, promítni to do dokumentů“ a AI najde dokumenty, které se o tom zmiňují, a změní je. Než se změní dokument, který už máte, vždy se zobrazí plán, i když jde jen o jeden, a nic se nezmění, dokud nestisknete **Spustit**.

- Požádejte třeba o „letošní zprávu podle té loňské“ a AI upraví kopii. Starý dokument zůstane, jak je, a formátování, tabulky a obrázky se v novém zachovají. V plánu můžete přepnout z **Upravit kopii** na **Napsat znovu**.
- AI mění text, odstavce a řádky tabulek a v souborech Excel hodnoty, vzorce a řádky. Nemůže měnit formátování, obrázky, grafy ani sloupce tabulky a nemůže přidávat nové tabulky ani snímky. K tomu dokument otevřete a změňte to v něm.
- Zatímco AI na dokumentu pracuje, můžete v něm dál psát a ukládat ho. Pokud obsahuje neuložené změny, AI počká, až ho uložíte. Pokud ho má otevřený jiný program, například Word, počká, až se v něm zavře. Při vložení změn se otevřený dokument otevře znovu a kroky, které jste v něm udělali předtím, už nepůjdou vrátit.
- Až bude hotovo, stiskněte v řádku dokumentu **Zkontrolovat** a projděte každé místo, které AI změnila. Pokud je vše správně, stiskněte **Zkontrolováno**. Pokud ne, stiskněte **Vrátit zpět**.
- Místa, která jste mezitím sami upravili a uložili, zůstanou tak, jak jste je napsali. V části **Nevloženo** vidíte vedle sebe svůj text a text od AI a **Použít text od AI** změní jen toto místo. Když aplikace nenajde, kam text patří, použijte **Kopírovat text** a vložte ho sami.
- Dokumenty, které změnit nejde, jsou v plánu uvedeny s důvodem. Dokument se sledovanými změnami, s částmi skrytými před AI, s heslem nebo podpisem nebo dokument, který není stažený v tomto počítači, se nemění ani nekopíruje. U souboru jen pro čtení lze upravit pouze kopii.
- Nemění se ani dokument, který jste sami označili jako referenční. Povolíte to v plánu tlačítkem **Přesunout k dokumentům, které vytváříte**. Každý referenční dokument, který AI změní, se přesune k dokumentům, které vytváříte.
- Když se později změní soubor, který AI pro některý z těchto dokumentů četla, dozvíte se to v řádku dokumentu. **Aktualizovat** připraví plán, který změny zapracuje, a nic se nezmění, dokud nestisknete **Spustit**. Po volbě **Ponechat, jak je** už vás aplikace na tuto změnu neupozorní.

## Pokyny a paměť

- **Pokyny** jsou pravidla tohoto projektu, třeba „Zprávy piš v odrážkách a název organizace nikdy nezkracuj“. Napište je v nastavení projektu a stiskněte **Uložit**. Pokud jsou v horní úrovni složky `AGENTS.md` nebo `CLAUDE.md`, načtou se také; v nastavení projektu je lze vypnout.
- Dokud jsou pokyny prázdné, můžete použít **Navrhnout pomocí AI**. AI si přečte začátek dokumentů, které vyberete, a navrhne věty o tom, jak pracujete; vy je vyberete, upravíte a přidáte. V konverzaci projektu vyvolá požadavek jako „Odteď v pozvánkách vynechávej jméno kontaktní osoby“ kartičku **Přidat to do pokynů?** V obou případech se pokyny změní teprve po stisknutí tlačítka.
- **Paměť** jsou poznámky, které si AI dělá během konverzací: fakta, preference a rozhodnutí, která se budou později hodit, každá na jednom řádku s datem. Pokaždé, když něco zapíše, ukáže panel AI „Zapamatováno: …“ s tlačítkem **Smazat**. Pokud už byla tato poznámka smazána, řádek zní „Smazáno z paměti: …“ a tlačítko **Smazat** nemá. Předem se neptá.
- Když paměť naroste, panel AI ukáže „Paměť je už dlouhá“ s tlačítkem **Uklidit**. Stisknutím se sloučí poznámky, které se překrývají nebo jsou zastaralé. Předchozí verze se uchová a **Zpět** ji vrátí. Úklid proběhne jen po stisknutí tlačítka a odešle jeden požadavek na AI.
- V nastavení projektu můžete mazat poznámky, upravit celou paměť a paměť vypnout. Když je vypnutá, nic nového se nezapisuje a stávající paměť se dál čte.
- Z velmi dlouhých pokynů se konec vynechá a panel AI vás na to upozorní. Paměť se vždy posílá celá, ať je jakkoli dlouhá.

## Soubory, které AI vidí

- S každým požadavkem dostane AI název projektu, jeho pokyny a paměť a seznam názvů souborů ve složce. Obsah souboru si AI přečte sama, když ho potřebuje, stejným způsobem jako přílohu, takže části skryté před AI zůstanou skryté.
- Nečtou se otevřené dokumenty s neuloženými změnami, skryté soubory, jejichž název začíná tečkou, ani složka `.ieumoffice`.
- Pokud nechcete, aby AI nějaký soubor viděla, stiskněte **Skrýt před AI** v části Soubory v nastavení projektu. Dá se to vrátit. Ve výsledcích hledání na Domů se soubor zobrazuje dál.
- Ve složkách synchronizovaných přes OneDrive, Disk Google a podobné služby se soubory, které nejsou stažené do tohoto počítače, zobrazují jako „Není v tomto počítači“. Když je AI chce číst, aplikace se nejprve zeptá, zda je stáhnout.
- Napište do vstupního pole `@` a za otevřenými dokumenty se objeví „Soubory v tomto projektu“. Vybraný soubor se připojí. Viz [Panel AI asistenta](help://ai-panel).
- Nové dokumenty, které AI v projektu vytvoří, se uloží do složky aktuálního dokumentu, nebo do horní úrovně složky projektu, pokud žádáte v konverzaci projektu. Je-li název obsazený, přidá se `(2)`, takže se žádný soubor nepřepíše.

## Konverzace

- Panel AI s vybraným projektem ukazuje nahoře název aktuální konverzace. Kliknutím na něj otevřete seznam konverzací projektu, pole pro hledání a **Nová konverzace**. Kteroukoli konverzaci ze seznamu můžete znovu otevřít v libovolném editoru.
- Co se dělo v jiném editoru, se ukáže jako jeden řádek, například „Spuštěny 3 nástroje v hangulu ‚zpráva.hwp‘“. AI používá jen nástroje editoru, ve kterém právě jste.
- Při otevření dokumentu se zobrazí konverzace, která v něm byla použita naposledy. Pokud je stejná konverzace otevřená ve dvou oknech, zpráva odeslaná v jednom se hned objeví i ve druhém.
- Konverzace z jiného počítače nesou označení **Jiný počítač**.
- V seznamu můžete konverzace přejmenovat nebo smazat. Smazaná konverzace jde do koše.
- Konverzace, které dokument měl ještě před touto funkcí, jsou na konci seznamu v části **Starší konverzace tohoto dokumentu**.
- Konverzace **Bez projektu** se jako dřív ukládají ke každému dokumentu zvlášť. V Ask AI na Domů konverzace skončí zavřením aplikace.

## Nastavení projektu

**Nastavení** nahoře na kartě projektu otevře následující části.

- **Obecné**: název (přejmenováním se složka nepřejmenuje), cesta ke složce, **Otevřít v Průzkumníku souborů** (na Macu **Zobrazit ve Finderu**), stav a to, zda AI čte `AGENTS.md` a `CLAUDE.md` a vede paměť. Když se projekt používá bez pokynů, zobrazí se **Použít i pokyny**.
- **Zadávání práce**: zda se má před spuštěním zobrazit plán (před změnou dokumentu, který už máte, se zobrazí vždy), pořadí psaní a kolik dokumentů se píše současně, zda se počítač během psaní nemá uspávat, a upozornění. V části **Použitá AI** můžete vybrat jednu AI pro konverzaci v tomto projektu a jinou pro psaní dokumentů. Tato nastavení zůstávají jen v tomto počítači.
- **Pokyny**: pole pro pokyny a k němu načítané `AGENTS.md` a `CLAUDE.md`.
- **Paměť**: seznam poznámek, **Upravit vše** a **Uklidit**.
- **Soubory**: soubory, které AI vidí, a ty, které jsou před ní skryté. Kliknutím na název souboru ho otevřete.
- **Konverzace**: konverzace tohoto projektu. Kliknutím otevřete dokument, ve kterém byla použita naposledy, a pokračujete v jeho panelu AI.
- Tato stránka načte složku znovu pokaždé, když se zobrazí, takže poznámku, kterou si AI právě zapamatovala, uvidíte, aniž byste stránku opouštěli. Pokud se soubor s pokyny nebo pamětí během úprav změnil mimo GenOffice, **Uložit** se nejdřív zeptá: **Znovu načíst** načte změněný soubor a **Přesto uložit** ho přepíše vašimi úpravami.

## Co zůstává ve složce a co je dobré vědět

- Pokyny, paměť, společný obsah a konverzace se ukládají jako textové soubory ve složce `.ieumoffice` uvnitř složky projektu. Když složku přesunete nebo zkopírujete na jiný počítač, putují s ní. Na jiném počítači ji stačí jednou vybrat přes **Přidat složku** v panelu AI nebo **Použít existující složku** na obrazovce Projekty na stránce Domů.
- Složka `.ieumoffice` vznikne, až když je do ní co zapsat. Její soubory můžete otevřít a upravit v Poznámkovém bloku.
- Kopie z doby před změnou zůstávají v tomto počítači, ne ve složce, takže z jiného počítače se tato změna vrátit nedá. V tomto počítači zůstává i text souborů, které AI četla při vytváření nebo úpravě dokumentu, aby aplikace poznala, že se některý z nich změnil.
- To, co napíšete do konverzace, se může dostat do paměti. Chcete-li něco vynechat, smažte to tlačítkem **Smazat** na řádku „Zapamatováno“, nebo paměť vypněte.
- Pokud jako projekt vyberete synchronizovanou složku, nahrají se do dané služby i její pokyny, paměť a konverzace. Aplikace na to upozorní jednou, když ji vyberete poprvé.
- Ve sdílené složce, kterou používá více lidí, se paměť a konverzace mohou promíchat.
- Ve složce, do které aplikace nemůže zapisovat, například jen pro čtení, fungují pokyny i čtení souborů, ale konverzace a paměť se neukládají. Panel AI vás na to upozorní. V takové složce nejde měnit ani společný obsah a seznamy dokumentů.
- Okno agenta zatím projekty nepoužívá. Aplikace agentovi brání číst a měnit soubory ve složce `.ieumoffice`, nedokáže ale zabránit všemu, co udělá příkaz. Ve složce s neznámým obsahem proto použijte některý ze způsobů, kdy se nejdřív ptá. Viz [Režim agenta](help://agent-mode).
