# Slides: prezentace

Slides je editor prezentací: otevírá a ukládá soubory .pptx.

**Revize → Heslo k otevření** (`.pptx`). Změny se projeví po uložení. Dříve uložené kopie si ponechají původní heslo.

## Rozhraní

- **Pásek**: karta Domů obsahuje vkládání a formátování (textové pole/tvar/obrázek/tabulka/graf), písmo a odstavec, zarovnání a uspořádání (vrstvy, zarovnání, rozložení).
- **Pruh miniatur** (vlevo): kliknutím přepnete, tažením změníte pořadí, kontextová nabídka pro nový/duplikát/odstranění.
- **Plátno**: úpravy WYSIWYG; tažení, úchopy pro změnu velikosti, vodicí čáry.
- **Poznámky**: poznámky přednášejícího ke každému snímku, zachovávané při exportu.

- **Komentáře**: recenzní komentáře se ukládají do pptx. Podokno komentářů ve výchozím stavu zobrazuje aktuální snímek; přepněte na **Všechny stránky** a uvidíte komentáře celé prezentace, a AI je na požádání přečte.

## Karty pásku

Pruh karet (na macOS začíná na Domů; Windows přidává kartu Soubor):

- **Domů**: schránka, snímky a rozvržení, písmo a odstavec, zarovnání a uspořádání, hledání. Malé tlačítko na konci skupin písma a odstavce otevře úplné okno **Písmo** nebo **Odstavec**; v prvním se latinské a východoasijské písmo volí zvlášť. V nabídce **Vložit** ▾ je **Vložit jinak**, v nabídce **Najít/nahradit** ▾ je **Nahradit písmo**, které vymění písmo v celé prezentaci.
- **Vložení**: textové pole, tabulka (s volitelným počtem řádků a sloupců), obrázky, číslo snímku, tlačítko pro přesun (stiskněte během přehrávání, chcete-li přejít na konkrétní snímek) a další. **Rovnice** a **Symbol** se vloží na místo, kde právě píšete.
- **Kreslení**: **pero** (kreslení od ruky na snímek, ukládá se jako stopa pera na stránce) a **zvýrazňovač** (průsvitné, silnější tahy), s tloušťkou pera; opětovné stisknutí nástroje jej zruší.
- **Návrh**: motivy, barevná schéma a pozadí; předlohy a rozvržení.
- **Přechody**: vyberte, jak se aktuální snímek objeví. **Možnosti efektu** určuje směr, vedle jsou doba trvání a zvuk. Když zapnete **Po**, prezentace po uplynutí této doby sama přejde dál. **Použít u všech** dá všem snímkům stejný přechod; **Žádný** jej odstraní.

![Karta Přechody](img/slides-transitions.png)

- **Animace**: efekty **Úvod**, **Zdůraznění** a **Konec** pro vybrané objekty a **Animace dráhy** pro pohyb podél cesty. **Možnosti efektu** určuje směr a to, zda se text objeví najednou, nebo po odstavcích; **Aktivační událost** spustí efekt kliknutím na jiný objekt. **Podokno animací** ukazuje efekty v pořadí i s časy. **Náhled** je přehraje na plátně; **Žádný** je odstraní.

![Karta Animace](img/slides-animations.png)

Vyzkoušejte: vyberte textové pole názvu ▸ karta Animace ▸ zvolte vstupní efekt ▸ **Náhled** jej přehraje na plátně.

- **Prezentace**: spuštění od začátku nebo od aktuálního snímku a nastavení prezentace. Soubor s uloženým časováním snímků přechází dál sám; změníte to v okně **Nastavit prezentaci**.
- **Revize**: **nový komentář** k aktuálnímu snímku (zapíše se do souboru.pptx a uvidíte jej v PowerPointu). V části **Automatické opravy** určíte, co se při psaní opravuje.
- **Zobrazení**: **Normální** (miniatury a plátno), **Zobrazení osnovy** (prohlížení a přeskakování podle textu), **Řazení snímků** (mřížkový přehled, dvojklik otevře úpravy), **Zobrazení pro čtení** (celá obrazovka, stránka po stránce; Esc ukončí); navíc **Předloha snímků**, **Zobrazení prezentujícího**, **Vlastní prezentace** a **Skrýt snímek** a přepínače **Pravítko**, **Mřížka**, **Vodítka**, **Poznámky** a **Podokno miniatur**. Oddálit/přiblížit/100 % a **Přizpůsobit oknu** jsou tady také.
  - Tyto přepínače platí pro jednu relaci — po opětovném otevření aplikace se vrátí na výchozí hodnotu. Výjimkou jsou ty, o které byste nechtěli přijít: pozice **vodicích čar** se ukládají s prezentací a podokno miniatur si pamatuje svou šířku.
  - **Vlastní prezentace** určuje, které snímky přehraje běh v režimu kiosku, a ukládá se s prezentací.

## Psaní textu

- Začněte řádek znaky `- `, `* ` nebo `1. `, napište text a stiskněte Enter: vznikne seznam. Backspace na začátku položky odstraní odrážku a Tab ji posune o úroveň níž.
- Při psaní se `1/2` změní na ½, st v `1st` se posune do horního indexu, z `--` bude pomlčka a rovné uvozovky se změní na typografické. Když hned stisknete Ctrl+Z (⌘Z), vrátí se, co jste napsali. V části **Revize → Automatické opravy** lze každou opravu vypnout.
- Latinské písmo změní ve smíšeném textu jen latinská písmena a číslice; korejský, čínský a japonský text si své písmo ponechá. Korejské písmo změní obojí.

## Tabulky

- Po výběru tabulky se na pásu karet objeví další dvě karty. **Návrh tabulky** obsahuje styly tabulky, stínování a ohraničení. **Rozložení tabulky** slouží ke vkládání a odstraňování řádků a sloupců, slučování a dělení buněk a k nastavení velikosti, zarovnání a okrajů.

![Návrh tabulky](img/slides-table-design.png)

- Umístěte ukazatel těsně za okraj tabulky a objeví se šipka. Kliknutím vyberete celý řádek nebo sloupec, tažením několik najednou. Jsou-li vybrány celé řádky nebo sloupce, Backspace je odstraní a Delete vymaže jen jejich text.
- Tažením čáry mezi dvěma sloupci změníte jejich šířku, dvojitým kliknutím přizpůsobíte sloupec textu. Když při tažení rohu tabulky podržíte Shift, změní se s ní i velikost textu.

## Kontextové nabídky

Nabídka závisí na místě, kde jste klikli pravým tlačítkem:

- **Na prázdném plátně**: nový snímek (s volbou rozvržení), vystřihnout/kopírovat/vložit snímek (také **vložit jako obrázek** a **vložit zachovávající formátování zdroje**), duplikovat/odstranit/skrýt snímek, **přidat oddíl** (před), přejmenovat oddíl/posunout nahoru a dolů/odstranit/sbalit vše/rozbalit vše, **formátovat pozadí** / **změnit obrázek pozadí**, obnovit rozvržení snímku.
- **Na vybraném prvku**: úprava textu, hypertextový odkaz, velikost a poloha, **zarovnat** (doleva/vodorovně na střed/doprava/nahoru/svisle na střed/dolů) a rozložit vodorovně i svisle, přenést dopředu / odeslat dozadu, seskupit/rozsksupit/znovu seskupit, převrátit vodorovně/svisle, oříznout obrázek / nahradit obrázek / uložit jako obrázek, změnit tvar, **nastavit jako výchozí tvar**, upravit body; textové prvky dostanou navíc tučné/kurzíva/podtržené/odrážky/číslování. Při úpravě textu odtud otevřete také okna **Písmo…** a **Odstavec…**.
- **Na vybrané tabulce**: vložit řádky/sloupce (nad/pod/vlevo/vpravo), odstranit řádky/sloupce, sloučit buňky, rozdělit buňky na zadaný počet sloupců a řádků, **stínování buňky**, ukotvení obsahu buňky (nahoru/uprostřed/dolů).

## Obsah

- Textová pole, tvary (výplň/obrys/stín), obrázky (oříznutí/náhrada), tabulky, grafy (sloupcový/pákový/čárový/kruhový..., s editovatelnými daty).
- Karta **Návrh grafu**: zobrazí se po výběru grafu. **Rychlé rozložení** najednou rozmístí název, legendu a popisky a **Změnit typ grafu** změní druh. Ve vybraném grafu kliknutí na sloupec nebo čáru vybere řadu, další kliknutí jen tento jeden prvek, kterému lze dát vlastní barvu.
- Karta **Návrh obrázku SmartArt**: zobrazí se po výběru obrázku SmartArt. Přidávejte a přesouvejte položky, měňte rozložení, barvy a styl. Dvojím kliknutím na položku upravíte její text přímo na místě, **Podokno textu** ho ukáže jako seznam. Vyberte textové pole a na kartě Domů zvolte **Převést na obrázek SmartArt**: ze seznamu se stane SmartArt.
- Předlohy a rozvržení: sjednocují písma, zástupné symboly a pozadí; nové snímky dědí zvolené rozvržení.
- Barvy a písma motivu se řídí motivem.

## Generování pomocí AI

- Dlaždice **Slides** na domovské stránce: zadejte téma nebo osnovu a AI sestaví prezentaci.
- Když není čím obrázky vytvořit (ani tarif ChatGPT přes program Codex, ani klíč poskytovatele obrázků), AI obrázky generovat nemůže a prezentace místo toho použije obrázky nalezené vyhledáváním obrázků; viz [Modely AI a nastavení](help://ai-models). S připojeným Google Antigravity lze obrázky generovat i přes váš tarif Google AI.
- Dál můžete upravovat panelem AI.
- Pravý klik na výběr textu nebo prvek obrázek/video/audio ▸ **Skrýt výběr před AI** ho schová před očima modelu (detaily v kapitole o AI panelu); snímek se skrytým obsahem přeskočí automatickou kontrolu snímkem.

- V pomocníkovi AI otevřete **Šablona** a vyhledejte podle názvu nebo filtrujte podle účelu. Prohlédněte si titulní snímek, obsah a tabulku nebo diagram a pak zvolte **Použít tento styl** pro další snímky vytvořené pomocníkem.

## Prezentace a export

- **Exportovat jako PDF**: rastrování stránka po stránce ve skrytém okně, s ukazatelem průběhu a časovým limitem pro velké prezentace.
- Export obrázků: PNG na stránku.
- **Exportovat jako video (MP4)** (nabídka Soubor): vytvoří video s přechody, animacemi, videi a zvuky. Může použít nahraný komentář a časování.
- **Prezentace**: prezentujte na celé obrazovce. V místní nabídce zvolte pero nebo zvýrazňovač a na konci rozhodněte, zda kresby zůstanou na snímcích. Nastavení v **Nastavit prezentaci** (opakování, výběr snímků, přechod) se ukládá do souboru.
- **Záznam** (karta **Prezentace**): při prezentaci nahrajte hlas a čas každého snímku. Když nahrávku ponecháte, zvuk se uloží do dokumentu. Nikam se neodesílá.
- Karta **Přehrávání**: zobrazí se po výběru videa nebo zvuku. Lze je oříznout, nastavit hlasitost, opakování a spuštění nebo přehrávat přes všechny snímky.

## Ukládání

Úplný přechod tam a zpět ve formátu.pptx: nedotčené stránky zůstávají beze změny bajt po bajtu; poznámky, předlohy a poznámky v okraji se zachovávají.
