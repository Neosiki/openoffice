# Projekty

Projekt to jeden folder na twoim komputerze. Gdy wybierzesz projekt w panelu AI, AI pracuje, znając pliki, instrukcje, pamięć i rozmowy z tego folderu. Trzymaj dokumenty jednej sprawy w jednym folderze, a rozmowę zaczętą w Docs będzie można dokończyć w Hangul lub Slides, bez ponownego tłumaczenia kontekstu w każdym dokumencie.

Projekt otwiera się we własnej karcie, w której utrzymujesz zgodność dokumentów jednej pracy. Gdy zmienia się data, godzina, kwota lub miejsce wspólne dla kilku dokumentów, aplikacja znajduje stary zapis w każdym z nich i zmienia wszystko naraz. Robi to na Twoim komputerze bez AI, więc działa też przy wyłączonym AI.

## Wybieranie projektu

- W panelu AI każdego edytora nazwa bieżącego projektu jest po lewej, pod polem wpisywania. Gdy żaden nie jest wybrany, widać **Bez projektu**. **Ask AI** na stronie głównej dotyczy plików oznaczonych gwiazdką i nie ma projektu.
- Kliknij ją, aby otworzyć listę: projekty **Przypięte** i **Ostatnie**, **Nowy projekt**, **Dodaj folder** i **Bez projektu**. Pisz w polu u góry, aby wyszukiwać; gdy żaden projekt nie pasuje, możesz utworzyć nowy o tej nazwie.
- Po najechaniu na wiersz pojawiają się przypięcie, **Otwórz folder** i **Usuń z listy**. Usunięcie projektu z listy nie rusza folderu ani plików w nim.
- Projekt, którego folder przeniesiono lub usunięto, jest wyszarzony z napisem **Brak folderu**. Kliknij go i wskaż przeniesiony folder, aby dalej pracować z tym samym projektem.
- Gdy otworzysz dokument leżący w folderze projektu, ten projekt jest już wybrany. Jeśli przełączysz ten dokument na **Bez projektu**, tak zostanie przy następnym otwarciu. Projekt wybrany dla dokumentu spoza folderu też jest zapamiętywany dla tego dokumentu.
- Wybrany projekt obowiązuje od następnego zapytania w tym panelu. Zmiana w trakcie rozmowy zaczyna nową rozmowę; poprzednia zostaje tam, gdzie była.
- Gdy projekt jest wybrany, obok jego nazwy jest mały przycisk z samą ikoną. Wskaż go myszą, aby zobaczyć jego nazwę: **Otwórz projekt**. Przycisk otwiera kartę projektu.

## Nowy projekt i Dodaj folder

- **Nowy projekt**: wpisz nazwę, a w domyślnym folderze zapisu (na początku `Dokumenty\GenOffice`; można to zmienić w Ustawieniach) powstanie folder o tej nazwie. **Utwórz w innym miejscu…** pozwala wybrać inne miejsce. Jeśli folder o tej nazwie już istnieje, aplikacja zapyta, czy użyć go jako projektu, a **Użyj tego folderu** zaczyna od niego. Jeśli ten folder jest już projektem z twojej listy, otworzy się od razu, bez pytania.
- **Dodaj folder** (na ekranie Projekty strony głównej: **Użyj istniejącego folderu**): użyj folderu, który już masz. Jego podfoldery też się liczą. Nie można wybrać całego dysku, całego folderu użytkownika ani folderów z danymi logowania lub danymi aplikacji.
- Gdy otworzysz dokument z folderu projektu, którego nie ma na twojej liście, pod polem wpisywania pojawi się „Ten dokument jest w folderze projektu »…«” z przyciskiem **Użyj**. Kliknięcie go działa tak samo jak Dodaj folder.
- Jeśli folder otrzymany od kogoś innego zawiera już instrukcje lub pamięć, `AGENTS.md` albo `CLAUDE.md` czy rozmowy napisane na innym komputerze, aplikacja raz je pokazuje i pyta. **Pokaż wszystko** pozwala najpierw przeczytać całość. **Użyj z instrukcjami** korzysta ze wszystkiego. **Użyj bez instrukcji** nie przekazuje tych instrukcji ani tej pamięci do AI, ukrywa rozmowy z innych komputerów i przestaje dopisywać pamięć; czytanie plików nadal działa. Później możesz to zmienić przyciskiem **Użyj też instrukcji** w ustawieniach projektu. **Anuluj** albo zamknięcie pytania bez wyboru nie dodaje folderu.
- Potem pytanie już nie wraca. Jeśli instrukcje lub pamięć zmienią się poza GenOffice, panel AI raz pokaże „Instrukcje się zmieniły”, a **Pokaż** otworzy tę część ustawień projektu.

## Karta projektu

Otwórz projekt w sekcji **Projekty** na stronie głównej albo przyciskiem **Otwórz projekt** w panelu AI. Po lewej jest czat projektu, a pośrodku Twoje dokumenty.

- **Dokumenty, które tworzysz**, są ze sobą uzgadniane. Za pierwszym razem karta prosi o ich wybranie. **Pomiń** odkłada to na później. Dopóki wybrano mniej niż dwa, wybór otwiera ponownie **Wybierz dokumenty** w części **Wspólne treści**, a potem przycisk **Dokumenty**. Po wybraniu dokumenty, które AI tworzy w tym projekcie, oraz dokumenty z folderu, które edytujesz i zapisujesz w aplikacji, dołączają same.
- **Materiały źródłowe** to pozostałe pliki. Ujednolicanie nigdy ich nie zmienia, a AI zmienia je tylko wtedy, gdy naciśniesz **Rozpocznij** w planie. Aby przenieść dokument na drugą listę, przeciągnij wiersz lub użyj jego menu. Zostanie tam, gdzie go umieścisz.
- Każdy wiersz mówi, co jeszcze zostało: stare miejsca, zmienione miejsca do sprawdzenia albo **Nie można ujednolicić** i powód, na przykład hasło, niezapisane zmiany lub inny program używający pliku. Strona główna pokazuje te liczby obok nazwy projektu.
- Kartę można ustawić obok dokumentu w widoku podzielonym, ale nie da się jej przenieść do osobnego okna.

## Wspólne treści

**Wspólne treści** to dane, które powtarzają się w kilku dokumentach: daty, godziny, kwoty oraz tekst, taki jak miejsce lub nazwa.

- **Dodaj wspólną treść** dodaje jedną pozycję. Tekst może mieć krótką formę, na przykład „Ratusz” dla „Ratusz, sala na drugim piętrze”.
- Aplikacja sama znajduje też daty, godziny i kwoty powtarzające się w co najmniej dwóch dokumentach. Naciśnij **Pokaż**, zaznacz potrzebne, popraw nazwy i dodaj je. **Nie pokazuj więcej** odrzuca pozycję na dobre. Tekstu aplikacja nie podpowiada.
- Jeśli podpowiedziana kwota jest też w komórce Excela, można je połączyć. Aplikacja powie, gdy komórka się zmieni, a wspólne treści zmienią się dopiero po naciśnięciu **Zmień**.
- **Edytuj** zmienia wartość. Aplikacja pamięta starą i szuka jej w dokumentach, które tworzysz. Jeśli dodanej wartości nie ma w żadnym dokumencie, zapyta, co jest w nich teraz zapisane.

## Miejsca do ujednolicenia

**Pokaż miejsca do ujednolicenia** pokazuje dla każdego dokumentu, co zmieniłoby się na co. Nic nie jest jeszcze zmienione.

- Ta sama wartość jest rozpoznawana w różnych zapisach, na przykład „13 marca 2027”, „sobota, 13 marca” i „2027-03-13”. Nowa zostaje zapisana tak, jak robi to dany dokument, z właściwym dniem tygodnia.
- Miejsca, których aplikacja jest pewna, są zaznaczone. Inne, na przykład data po słowach „w zeszłym roku” albo liczba bez waluty, nie są, a powód jest podany.
- **Ujednolić N miejsc** zmienia zaznaczone miejsca. Zmienia się tylko tekst, formatowanie zostaje.
- Pewne miejsce, które odznaczysz lub przy którym naciśniesz **Zostaw bez zmian**, nie liczy się już jako stare. **Pokaż ponownie** przywraca je na listę.
- **Podobny tekst** i **Do ręcznej zmiany** to miejsca, które aplikacja tylko pokazuje, na przykład tekst w formule. Otwórz dokument i zmień je tam.
- Otwarty dokument po ujednoliceniu otwiera się ponownie, a jego historia cofania i tekst wpisywany w jego panelu AI przepadają. Dokument z niezapisanymi zmianami jest pomijany, więc najpierw go zapisz.
- W dokumencie ze śledzonymi zmianami nic nie jest zaznaczone, a tego, co zmieni aplikacja, śledzenie nie obejmuje.
- Działa to dla plików `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` i `.xmind`.

## Czego aplikacja nie szuka

Na koniec aplikacja czyta dokumenty jeszcze raz i podaje, co zostało. Poniższych rzeczy nie szuka, więc sprawdź je samodzielnie.

- Określeń liczonych od daty, takich jak „dwa tygodnie przed wydarzeniem”.
- Tekstu na obrazach, adresów linków, właściwości dokumentu, takich jak tytuł i autor, oraz makr.
- Dokumentów, których nie dało się odczytać. W materiałach źródłowych tylko liczy stare miejsca.

## Zmienione miejsca i wycofywanie

- Aplikacja przechowuje kopię dokumentu sprzed każdej zmiany, czy to po ujednoliceniu, czy po zmianach wprowadzonych przez AI. Naciśnij **Sprawdź** w wierszu dokumentu, aby zobaczyć zmienione miejsca.
- **Wycofaj** przywraca plik do stanu sprzed ostatniej zmiany, także po zamknięciu aplikacji. Jeśli dokument był potem edytowany, aplikacja najpierw zapyta, bo te poprawki też przepadną. Wspólne treści zachowują swoją wartość. **Cofnij wycofanie** przywraca zmianę.
- **Sprawdzone** usuwa kopie. Po 30 dniach i tak zostaną usunięte.
- Po otwarciu dokumentu zmienione miejsca są oznaczone na żółto, dopóki nie naciśniesz **Sprawdzone** lub **Wycofaj** albo nie wyślesz w nim nowej prośby do AI. Oznaczenia nigdy nie są zapisywane, drukowane ani eksportowane. Niektóre miejsca, na przykład nagłówki i stopki, nie mają oznaczenia.

## Gdy zmieniasz wartość w dokumencie

- Jeśli ręcznie zmienisz wspólną wartość w jednym z dokumentów, które tworzysz, i zapiszesz go, wiersz nad dokumentem powie, ile starych miejsc zostało w pozostałych.
- **Pokaż miejsca do ujednolicenia** przenosi Twoją wartość do wspólnych treści i otwiera miejsca. **Tylko w tym dokumencie** zostawia inne dokumenty bez zmian. Jeśli zamkniesz ten wiersz, przy dokumencie w karcie projektu zostanie **Tu jest inna wartość** z przyciskiem **Zdecyduj**.
- Ctrl+F6 przechodzi z dokumentu do tego wiersza, a Esc wraca.
- Kwoty zmienionej w komórce Excela na zwykłą liczbę, bez waluty, aplikacja nie zauważy. Zmień wtedy wspólne treści samodzielnie.

## Wspólne treści a AI

- W projekcie używanym z instrukcjami wspólne treści są wysyłane razem z Twoimi prośbami. Wyłącz **Wysyłaj razem z prośbami do AI** przy wartości, której nie chcesz wysyłać.
- Wartość zapisana też w dokumencie z częściami ukrytymi przed AI nie jest wysyłana. Gdy aplikacja nie ma pewności, na przykład dlatego, że inny dokument ma niezapisane zmiany, prośba idzie bez żadnych wspólnych treści.
- Napisz w czacie projektu, że coś się zmieniło, na przykład „wydarzenie przeniesiono na 21 marca”, a AI zaproponuje to na karcie **Zmień wspólne treści**. Wspólne treści zmienią się dopiero po naciśnięciu **Zmień i pokaż miejsca do ujednolicenia**, a dokumenty dopiero wtedy, gdy je ujednolicisz.

## Zlecanie pracy

Napisz w czacie projektu na przykład: „Przygotuj tegoroczne dokumenty na podstawie zeszłorocznych warsztatów wiosennych”. AI podzieli pracę na dokumenty, a aplikacja napisze je w tle. Mogą to być nowe dokumenty albo zmiany w tych, które już masz, co opisuje poniżej część **Zmienianie dokumentów, które już masz**. Jednorazowo można zlecić do dwunastu dokumentów Hangul, Word, Excel, PowerPoint i Markdown.

- Gdy dokumentów jest co najmniej dwa, gdy są wartości do wspólnych treści albo gdy ma zostać zmieniony dokument, który już masz, najpierw otwiera się **Sprawdź przed rozpoczęciem**. Przyciskiem **Pomiń** usuniesz z planu niepotrzebny dokument, a przyciskiem **Edytuj** zmienisz datę lub miejsce. Potem naciśnij **Rozpocznij**. Wcześniej nic nie jest pisane. Pojedynczy nowy dokument zaczyna się od razu.
- **Po kolei** kończy jeden dokument, zanim zacznie następny. **Jednocześnie** kończy się szybciej, ale szybciej zużywa też limit subskrypcji. Gdy na komputerze zabraknie pamięci, pozostałe dokumenty czekają. Darmowe AI, AI na własnym komputerze, Antigravity i GitHub Copilot piszą po jednym dokumencie.
- Pisanie trwa, także gdy otwierasz inne dokumenty lub zamkniesz kartę projektu. Wiersze w części **Dokumenty, które tworzysz** pokazują, na jakim etapie jest każdy z nich, a **Zatrzymaj** go zatrzymuje.
- Gdy czegoś nie ma w żadnym z plików, AI pyta raz dla każdego dokumentu. Naciśnij **Odpowiedz** w jego wierszu. To, co zostawisz bez odpowiedzi, zostaje w dokumencie jako ○○○.
- Gdy limit się wyczerpie albo połączenie nie może dalej działać, dokumenty pisane z tym AI się zatrzymują. Aplikacja sama nie przełącza się na inne AI i niczego nie wznawia, dopóki nie naciśniesz **Wznów**, nawet gdy limit się odnowi.
- Zamknięcie aplikacji zatrzymuje pracę. Jeśli dokumenty są jeszcze pisane, aplikacja raz o to zapyta. Po ponownym otwarciu zatrzymane dokumenty nadal tam są, a te, które już powstały, nie są tworzone drugi raz.
- Gotowy dokument ma oznaczenie **Nowy dokument**, dopóki go nie otworzysz. Otwórz go i sprawdź, czy to, co napisało AI, się zgadza.
- AI, które pisze dokumenty, czyta tylko pliki tego projektu. Nie może szukać w internecie ani dodawać zdjęć i nie używa Twoich serwerów MCP ani umiejętności.
- Nowe dokumenty są zapisywane na górze folderu projektu. To, co już napisano, i Twoje odpowiedzi zostają tylko na tym komputerze, dopóki dokument nie powstanie.

## Zmienianie dokumentów, które już masz

Napisz w czacie projektu na przykład: „Obiad będzie w formie bufetu, uwzględnij to w dokumentach”, a AI znajdzie dokumenty, które o tym wspominają, i je zmieni. Przed zmianą dokumentu, który już masz, zawsze pojawia się plan, nawet gdy chodzi o jeden, i nic się nie zmienia, dopóki nie naciśniesz **Rozpocznij**.

- Poproś o „tegoroczne sprawozdanie na podstawie zeszłorocznego”, a AI zmieni kopię. Stary dokument zostanie taki, jaki jest, a formatowanie, tabele i obrazy zostaną zachowane w nowym. W planie możesz przełączyć **Zmień kopię** na **Napisz od nowa**.
- AI zmienia tekst, akapity i wiersze tabel, a w plikach Excel wartości, formuły i wiersze. Nie może zmieniać formatowania, obrazów, wykresów ani kolumn tabeli, ani dodawać nowych tabel czy slajdów. W tym celu otwórz dokument i zmień to w nim.
- Gdy AI pracuje nad dokumentem, możesz dalej w nim pisać i go zapisywać. Jeśli są w nim niezapisane zmiany, AI czeka, aż go zapiszesz. Jeśli ma go otwartego inny program, na przykład Word, AI czeka, aż zostanie tam zamknięty. Przy wstawianiu zmian otwarty dokument otwiera się ponownie i wcześniejszych kroków nie można już w nim cofnąć.
- Gdy praca się skończy, naciśnij **Sprawdź** w wierszu dokumentu, aby obejrzeć każde miejsce zmienione przez AI. Jeśli wszystko się zgadza, naciśnij **Sprawdzone**. Jeśli nie, naciśnij **Wycofaj**.
- Miejsca, które w tym czasie samodzielnie poprawisz i zapiszesz, zostają w Twojej wersji. W części **Niewstawione** widać obok siebie Twój tekst i tekst AI, a **Użyj tekstu AI** zmienia tylko to jedno miejsce. Gdy aplikacja nie znajdzie miejsca na jakiś tekst, użyj **Kopiuj tekst** i wstaw go samodzielnie.
- Dokumenty, których nie można zmienić, są wymienione w planie wraz z powodem. Dokument ze śledzeniem zmian, z częściami ukrytymi przed AI, z hasłem lub podpisem albo niepobrany na ten komputer nie jest ani zmieniany, ani kopiowany. W przypadku pliku tylko do odczytu można zmienić jedynie kopię.
- Nie zmienia się też dokument, który samodzielnie dodasz do materiałów źródłowych. Aby na to pozwolić, naciśnij w planie **Przenieś do dokumentów, które tworzysz**. Każdy materiał źródłowy, który AI zmieni, trafia do dokumentów, które tworzysz.
- Gdy plik, który AI przeczytało na potrzeby jednego z tych dokumentów, później się zmieni, poinformuje o tym wiersz dokumentu. **Zaktualizuj** przygotowuje plan uwzględnienia zmian i nic się nie zmienia, dopóki nie naciśniesz **Rozpocznij**. Po wybraniu **Zostaw bez zmian** aplikacja nie będzie już o tej zmianie przypominać.

## Instrukcje i pamięć

- **Instrukcje** to zasady tego projektu, na przykład „Pisz raporty w punktach i nigdy nie skracaj nazwy instytucji”. Wpisz je w ustawieniach projektu i naciśnij **Zapisz**. Jeśli na górze folderu jest `AGENTS.md` lub `CLAUDE.md`, one też są czytane; możesz je wyłączyć w ustawieniach projektu.
- Dopóki instrukcje są puste, możesz użyć przycisku **Przygotuj szkic z AI**. AI czyta początek wybranych dokumentów i proponuje zdania o tym, jak pracujesz; wybierasz je, poprawiasz i dodajesz. Prośba w czacie projektu, na przykład „Od teraz pomijaj w ogłoszeniach nazwisko osoby do kontaktu”, wywołuje kartę **Dodać to do instrukcji?** W obu przypadkach instrukcje zmienią się dopiero po naciśnięciu przycisku.
- **Pamięć** to notatki, które AI robi w trakcie rozmów: fakty, upodobania i decyzje przydatne później, każda w osobnym wierszu z datą. Za każdym razem, gdy AI coś zapisze, panel AI pokazuje „Zapamiętano: …” z przyciskiem **Usuń**. Jeśli ta notatka została już usunięta, wiersz brzmi „Usunięto z pamięci: …” i nie ma przycisku **Usuń**. AI nie pyta wcześniej o zgodę.
- Gdy pamięć się rozrośnie, panel AI pokazuje „Pamięć zrobiła się długa” z przyciskiem **Uporządkuj**. Naciśnięcie go łączy notatki, które się powtarzają lub są nieaktualne. Poprzednia wersja jest zachowana, a **Cofnij** ją przywraca. Porządkowanie odbywa się tylko po naciśnięciu przycisku i wysyła jedno zapytanie do AI.
- W ustawieniach projektu możesz usuwać notatki, edytować całą pamięć i ją wyłączyć. Wyłączona pamięć nie zbiera nic nowego, a istniejąca jest dalej czytana.
- Z bardzo długich instrukcji odpada końcówka, a panel AI o tym informuje. Pamięć zawsze jest wysyłana w całości, niezależnie od długości.

## Pliki, które widzi AI

- Przy każdym zapytaniu AI dostaje nazwę projektu, jego instrukcje i pamięć oraz listę nazw plików w folderze. Treść pliku czyta samo, gdy jej potrzebuje, tak samo jak załącznik, więc fragmenty ukryte przed AI pozostają ukryte.
- AI nie czyta otwartych dokumentów z niezapisanymi zmianami, ukrytych plików, których nazwa zaczyna się od kropki, ani folderu `.ieumoffice`.
- Aby ukryć plik przed AI, naciśnij **Ukryj przed AI** w części Pliki w ustawieniach projektu. Można to cofnąć. Plik nadal pojawia się w wynikach wyszukiwania na stronie głównej.
- W folderach synchronizowanych przez OneDrive, Google Drive i podobne usługi pliki niepobrane na ten komputer są oznaczone jako „Nie na tym komputerze”. Gdy AI chce przeczytać taki plik, najpierw padnie pytanie, czy go pobrać.
- Wpisz `@` w polu wpisywania, a po otwartych dokumentach pojawi się „Pliki w tym projekcie”. Wybranie pliku go załącza. Zobacz [Panel asystenta AI](help://ai-panel).
- Nowe dokumenty, które AI tworzy w projekcie, są zapisywane w folderze bieżącego dokumentu albo na górze folderu projektu, gdy prosisz w czacie projektu. Jeśli nazwa jest zajęta, dodawane jest `(2)`, żeby żaden plik nie został zastąpiony.

## Rozmowy

- Panel AI z wybranym projektem pokazuje u góry tytuł bieżącej rozmowy. Kliknij go, aby zobaczyć listę rozmów tego projektu, pole wyszukiwania i **Nowa rozmowa**. Każdą rozmowę z listy można podjąć w dowolnym edytorze.
- To, co zrobiono w innym edytorze, widać w jednym wierszu, np. „Uruchomiono 3 narzędzia w Hangul »raport.hwp«”. AI używa tylko narzędzi edytora, w którym jesteś.
- Po otwarciu dokumentu widać rozmowę używaną w nim ostatnio. Jeśli dwa okna mają otwartą tę samą rozmowę, wiadomość wysłana w jednym od razu pojawia się w drugim.
- Rozmowy napisane na innym komputerze mają oznaczenie **Inny komputer**.
- Na liście możesz zmieniać nazwy rozmów lub je usuwać. Usunięta rozmowa trafia do kosza.
- Rozmowy, które dokument miał przed pojawieniem się tej funkcji, są na dole listy, w części **Wcześniejsze rozmowy w tym dokumencie**.
- Rozmowy **Bez projektu** zapisują się dla każdego dokumentu osobno, jak dawniej. W Ask AI na stronie głównej rozmowa kończy się po zamknięciu aplikacji.

## Ustawienia projektu

**Ustawienia** u góry karty projektu otwierają następujące części.

- **Ogólne**: nazwa (jej zmiana nie zmienia nazwy folderu), ścieżka folderu, **Otwórz w Eksploratorze plików** (na Macu **Pokaż w Finderze**), stan oraz to, czy AI czyta `AGENTS.md` i `CLAUDE.md` i prowadzi pamięć. Gdy projekt jest używany bez instrukcji, widać przycisk **Użyj też instrukcji**.
- **Zlecanie pracy**: czy pokazywać plan przed rozpoczęciem (przed zmianą dokumentu, który już masz, pojawia się zawsze), kolejność pisania i liczba dokumentów pisanych jednocześnie, czy nie usypiać komputera podczas pisania, oraz powiadomienia. W części **Wybór AI** możesz wybrać jedno AI do rozmowy w tym projekcie, a inne do pisania dokumentów. Te ustawienia zostają tylko na tym komputerze.
- **Instrukcje**: pole instrukcji oraz `AGENTS.md` i `CLAUDE.md` czytane razem z nim.
- **Pamięć**: lista notatek, **Edytuj całość** i **Uporządkuj**.
- **Pliki**: pliki widoczne dla AI i te przed nim ukryte. Kliknij nazwę pliku, aby go otworzyć.
- **Rozmowy**: rozmowy tego projektu. Kliknij jedną, aby otworzyć dokument, w którym była używana ostatnio, i kontynuować w tamtym panelu AI.
- Ta strona wczytuje folder od nowa za każdym razem, gdy się pojawia, więc notatka, którą AI właśnie zapamiętało, jest widoczna bez wychodzenia z niej. Jeśli plik instrukcji lub pamięci zmienił się poza GenOffice w trakcie edycji, **Zapisz** najpierw pyta: **Wczytaj ponownie** wczytuje zmieniony plik, a **Zapisz mimo to** nadpisuje go twoimi zmianami.

## Co zostaje w folderze i o czym warto wiedzieć

- Instrukcje, pamięć, wspólne treści i rozmowy są przechowywane jako pliki tekstowe w folderze `.ieumoffice` wewnątrz folderu projektu. Gdy przeniesiesz folder lub skopiujesz go na inny komputer, wędrują razem z nim. Na innym komputerze wybierz go raz przez **Dodaj folder** w panelu AI albo **Użyj istniejącego folderu** na ekranie Projekty strony głównej.
- Folder `.ieumoffice` powstaje dopiero wtedy, gdy jest coś do zapisania. Jego pliki możesz otworzyć i edytować w Notatniku.
- Kopie sprzed zmiany zostają na tym komputerze, a nie w folderze, więc na innym komputerze nie da się jej wycofać. Na tym komputerze zostaje też tekst plików, które AI przeczytało, tworząc lub zmieniając dokument, aby aplikacja mogła zauważyć, że któryś z nich się zmienił.
- To, co wpisujesz w rozmowie, może trafić do pamięci. Aby czegoś tam nie zostawić, usuń to przyciskiem **Usuń** w wierszu „Zapamiętano” albo wyłącz pamięć.
- Jeśli wybierzesz jako projekt folder synchronizowany, jego instrukcje, pamięć i rozmowy też trafią do tej usługi. Aplikacja informuje o tym raz, przy pierwszym wyborze.
- W folderze udostępnionym, z którego korzysta kilka osób, pamięć i rozmowy mogą się wymieszać.
- W folderze, do którego aplikacja nie może zapisywać, na przykład tylko do odczytu, instrukcje i czytanie plików działają, ale rozmowy i pamięć nie są zapisywane. Panel AI o tym informuje. W takim folderze nie można też zmieniać wspólnych treści ani list dokumentów.
- Okno agenta nie korzysta jeszcze z projektów. Aplikacja nie pozwala agentowi czytać ani zmieniać plików w folderze `.ieumoffice`, ale nie może zapobiec wszystkiemu, co robi polecenie. Dlatego w folderze z materiałami, których nie znasz, używaj jednego ze sposobów, które najpierw pytają. Zobacz [Tryb agenta](help://agent-mode).
