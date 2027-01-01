# Panel AI asistenta

Každý editor může vyvolat panel AI: vyberte něco, zadejte pokyn a sledujte výsledek, který se přenáší postupně.

## Otevření a používání

- Panel potřebuje připojenou AI. Není-li žádná připojena, zobrazí místo chyby karty pro připojení; viz [Připojení předplatného](help://subscription).
- Vstupy: **tlačítko AI** na pásku každého editoru, **Zeptat se AI** v kontextových nabídkách nebo Zeptat se AI na liště značení.
- Popište úkol běžnými slovy (přepsat to / udělat z této sloupce procenta / přelayoutovat tuto stránku...) a stiskněte Enter.
- Odpovědi se vykreslují **průběžně**; když AI potřebuje nástroje (přečíst dokument, upravit ho), použije je a pokračuje až do dokončení.
- **Zastavit**: kdykoli přeruší právě probíhající krok.
- **Fronta**: zatímco odpověď běží, Enter zařadí zprávu do fronty, místo aby ji zahodil — pruh nad polem je počítá; rozbalte ho pro úpravu, odebrání, přeřazení, pauzu nebo vymazání. Další zpráva se pošle sama koncem tahu; Esc tahu i nadále ukončuje.

## Diktování místo psaní

To, co řeknete, se převádí na text v tomto počítači. Váš hlas se nikam neposílá ani se neukládá jako soubor.

- Klikněte na **mikrofon** vedle tlačítka pro odeslání a mluvte. Slova se objevují v poli během řeči; světlejší se ještě mohou změnit.
- **✓** nebo Enter zapíše poslední slova a diktování ukončí. Nic se neodešle samo: text si přečtěte, opravte a teprve pak odešlete.
- **×** odstraní jen to, co jste právě řekli. Když začnete psát nebo kliknete do pole, diktování skončí a viditelná slova zůstanou.
- Poprvé se aplikace zeptá, zda má stáhnout soubor pro převod řeči na text (386 MB). Pokud jste už převáděli nahrávky na text v hlasové poznámce, nic dalšího se nestahuje.
- Čeština zatím není podporovaná, proto se vás aplikace napoprvé zeptá, jakým jazykem budete mluvit; později ho změníte kliknutím pravým tlačítkem na mikrofon. Rozumí angličtině, korejštině, japonštině, čínštině, francouzštině, němčině, italštině, španělštině, portugalštině, řečtině, nizozemštině, polštině, vietnamštině a arabštině.
- Diktování skončí samo po 60 sekundách bez řeči nebo když je okno skryté. Během nahrávání diktovat nelze.
- Pokud mikrofon nelze použít, povolte ho v nastavení systému: ve Windows v části Soukromí a zabezpečení ▸ Mikrofon, a to i pro desktopové aplikace; na Macu v části Soukromí a zabezpečení ▸ Mikrofon.
- Tlačítko mikrofonu není v režimu agenta, vedle hlasové poznámky ani na počítačích s Windows a procesorem ARM.

## Která AI odpovídá

- Seznam modelů ve spodní části panelu ukazuje používanou AI a umožňuje zvolit jinou: nejprve vaše předplatná, potom poskytovatele s klíčem, které jste nastavili.
- Jakmile využijete 80 % limitu předplatného nebo více, objeví se v panelu řádek jako „Využito 85 % · obnoví se v 15:00“.
- Pokud se požadavek zastaví — limit je vyčerpán nebo vypršelo přihlášení — panel uvede důvod a sám na jinou AI nepřepne. Je-li připojeno vaše druhé předplatné, nabídne ho tlačítko **Pokračovat s …**.

## Co umí

- **Docs**: přepsat/rozšířit/přeložit/shrnout, vkládat tabulky a obrázky, měnit formátování; každý krok nejprve vytvoří snímek stavu.
- **Sheets**: vzorce, vyplňování dat, hromadné přeměny, formátování.
- **Slides**: vytvoření celé prezentace, úprava rozvržení, přepis textů.
- **PDF**: otázky, odpovědi a shrnutí nad vybraným textem nebo stránkami.
- **Markdown / HTML**: přepsat, rozšířit, přeložit.
- **Domů ▸ Ask AI** odpovídá z vašich souborů s hvězdičkou a cituje je — panel znalostní báze má vlastní sekci v kapitole Domů a AI panel Docs nese tutéž dovednost.

## Připojení otevřených dokumentů

V panelu AI editorů Docs, Sheets, Slides, hangul, HTML a myšlenkových map můžete jako podklad připojit další dokumenty otevřené v GenOffice nebo nedávno otevřené. Připojený dokument se zpracuje úplně stejně jako soubor vybraný z počítače.

- **`@` ve vstupním poli**: napište `@` na začátek pole nebo za mezeru a otevře se seznam dokumentů. Pokud je okno rozdělené, je první dokument z vedlejšího panelu, po něm ostatní otevřené a nedávné dokumenty; dokument, ve kterém právě jste, v seznamu chybí. Zužte ho několika písmeny názvu (mezery nevadí) a vyberte klávesou Enter nebo kliknutím: do pole se vloží `@název dokumentu` a dokument se připojí. **Najít další…** úplně dole otevře okno pro výběr dokumentů popsané níže.
- **Připojit z dokumentů GenOffice**: toto tlačítko vedle tlačítka přílohy otevře stejný seznam v okně, kde můžete zaškrtnout více dokumentů a připojit je najednou.
- Dokumenty s neuloženými změnami a nové dokumenty, které nebyly nikdy uloženy, jsou zašedlé a nelze je vybrat. Uložte je a vyberte znovu — AI čte uložený soubor.
- Když mají dva dokumenty stejný název, ale leží v různých složkách, přidá se název složky bezprostředně nad nimi, například `@plán.docx(2. pololetí)`, a tento název složky dostane i AI.
- V každém editoru zadejte jednou `@` a vyberte až 20 dokumentů pomocí políček nebo klávesy Tab. Enter je přiloží, Esc výběr zruší.

## Projekty

- Projekt (jednu složku ve vašem počítači) vyberete kliknutím na název projektu vlevo pod vstupním polem. AI pak odpovídá se znalostí souborů, pokynů a paměti z této složky a konverzace se uloží do složky, takže v ní můžete pokračovat v jiném editoru. Malé tlačítko s ikonou vedle názvu, **Otevřít projekt**, otevře jeho kartu. Viz [Projekty](help://projects).
- S vybraným projektem se nahoře v panelu zobrazí název aktuální konverzace. Kliknutím na něj otevřete seznam konverzací projektu a **Nová konverzace**.
- Seznam `@` ve vstupním poli ukazuje za otevřenými dokumenty „Soubory v tomto projektu“.
- Požadavek s vybraným projektem posílá AI, kterou používáte, také pokyny projektu (spolu s `AGENTS.md` a `CLAUDE.md` v kořeni složky, které lze vypnout v nastavení projektu), jeho paměť, společný obsah a seznam názvů souborů, krátký úryvek z každého souboru, který AI najde při hledání ve složce, a k tomu text každého souboru, který si AI přečte.

## Vrácení zpět a bezpečnost

- Krok, ve kterém AI změnila dokument, dostane pod odpovědí kartu **Změny v dokumentu: N** a změněná místa se v dokumentu označí žlutě. Označení je vidět jen na obrazovce — nikdy se neukládá, netiskne ani neexportuje — a zmizí, když pošlete další požadavek nebo stisknete **Skrýt označení**. **Vrátit tyto změny** vezme zpět celý krok najednou. V editorech Docs, Markdown, HTML, Slides, myšlenkových map a diagramů se při vrácení dřívějšího kroku vrátí i kroky po něm; v editorech hangul, Sheets, PDF a EPUB lze vrátit jen poslední krok, a to jen tehdy, když jste dokument potom neupravovali. Když to vrátit nejde, použijte Zpět samotného editoru (Ctrl+Z).
- Změny od AI procházejí stejnou cestou úprav jako ruční změny (lze je vrátit, vyžadují uložení) — nic neobchází vaše potvrzení uložení.

## Skrýt výběr před AI

- V Slides, HTML a Markdown lze výběr schovat před očima modelu: pravý klik ▸ **Skrýt výběr před AI**, pojmenujte zástupný text a model čte `{{název}}` místo něj. (Markdown položku zapíná přepínačem přeškrtnutého oka na pásu; ta HTML žije v panelu zdroje.)
- Soubor si ponechá skutečný text — uložení, export i tisk zůstávají nedotčené a značka přežije znovuotevření. Tatáž položka skrytí zruší (Markdown má navíc **Znovu ukázat výběr AI**).
- HTML skrývá obsah prvků, hodnoty atributů a řetězcové literály ve skriptech; vykreslená stránka se nikdy nemění.
- Slides skrývá i celé obrázky, videa a audio a snímek se skrytým obsahem nikdy neodchází jako snímek obrazovky: automatická kontrola rozvržení stránku přeskočí a oznámí to.
- Platí to jen pro AI v aplikaci — CLI, nástroje MCP a bezhlavý export čtou soubor přímo a text stále vidí.

## Soukromí

- Pokyny a příslušný obsah dokumentu putují k **AI, kterou používáte**: společnosti Anthropic nebo OpenAI pod vaším vlastním účtem, pokud používáte předplatné, nebo poskytovateli, jehož klíč jste zadali. Není-li připojena žádná AI, nic se neodesílá.
- Zda se obsah odeslaný přes předplatné použije k trénování AI, určuje nastavení vašeho účtu u dané společnosti.
- Místní soubory se nikam jinam neodesílají; klíče API se ukládají do souboru nastavení aplikace na tomto počítači a odesílají pouze v hlavičkách požadavků.
