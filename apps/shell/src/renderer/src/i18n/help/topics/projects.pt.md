# Projetos

Um projeto é uma pasta do seu PC. Escolha um projeto em um painel de IA e a IA passa a trabalhar conhecendo os arquivos, as instruções, a memória e as conversas dessa pasta. Junte em uma pasta os documentos de um mesmo trabalho e uma conversa começada no Docs pode continuar no Hangul ou no Slides, sem que você precise explicar o contexto de novo em cada documento.

Um projeto abre em sua própria aba, onde você mantém coerentes os documentos de um mesmo trabalho. Quando muda uma data, um horário, um valor ou um local que vários documentos têm em comum, o app encontra o antigo em cada documento e altera tudo de uma vez. Ele faz isso no seu PC, sem IA, então funciona também com a IA desativada.

## Escolher um projeto

- No painel de IA de todos os editores, o nome do projeto atual fica à esquerda, abaixo do campo de entrada. Quando nenhum está escolhido, aparece **Sem projeto**. O **Ask AI** do Início pergunta sobre seus arquivos com estrela e não tem projeto.
- Clique nele para abrir a lista: projetos **Fixados** e **Recentes**, **Novo projeto**, **Adicionar pasta** e **Sem projeto**. Digite na caixa do topo para pesquisar; se nenhum projeto corresponder, você pode criar um novo com esse nome.
- Ao passar o cursor sobre uma linha aparecem fixar, **Abrir pasta** e **Remover da lista**. Remover um projeto da lista não mexe na pasta nem nos arquivos dela.
- Um projeto cuja pasta foi movida ou apagada aparece esmaecido como **Pasta não encontrada**. Clique nele e escolha a pasta no novo lugar para continuar com o mesmo projeto.
- Ao abrir um documento que está dentro da pasta de um projeto, esse projeto já vem escolhido. Se você mudar esse documento para **Sem projeto**, ele continua assim da próxima vez que for aberto. O projeto que você escolher para um documento fora da pasta também fica guardado para esse documento.
- O projeto escolhido vale a partir do próximo pedido daquele painel. Trocá-lo no meio de uma conversa começa uma conversa nova; a conversa em que você estava continua onde estava.
- Quando há um projeto escolhido, ao lado do nome fica um botão pequeno só com um ícone. Passe o mouse sobre ele para ver o nome, **Abrir o projeto**. Ele abre a aba do projeto.

## Novo projeto e Adicionar pasta

- **Novo projeto**: digite um nome e uma pasta com esse nome é criada na sua pasta padrão de salvamento (no início, `Documentos\GenOffice`; você pode mudá-la nas Configurações). **Criar em outro lugar…** permite escolher outro local. Se já existir uma pasta com esse nome, o app pergunta se você quer usá-la como projeto, e **Usar esta pasta** começa com ela. Se essa pasta já é um projeto da sua lista, ela abre direto, sem perguntar.
- **Adicionar pasta** (**Usar uma pasta existente** na tela Projetos do Início): usa uma pasta que você já tem. As subpastas dela entram também. Não é possível escolher uma unidade inteira, a sua pasta de usuário inteira nem pastas que guardam dados de login ou os dados do app.
- Ao abrir um documento que está dentro da pasta de um projeto que não está na sua lista, aparece abaixo do campo de entrada "Este documento está na pasta do projeto '…'" com um botão **Usar**. Clicar nele é o mesmo que Adicionar pasta.
- Quando uma pasta recebida de outra pessoa já traz instruções ou memória, `AGENTS.md` ou `CLAUDE.md`, ou conversas escritas em outro PC, o app mostra isso uma vez e pergunta. **Ver tudo** deixa você ler tudo antes. **Usar com instruções** aproveita tudo. **Usar sem instruções** mantém essas instruções e essa memória longe da IA, esconde as conversas de outros PCs e para de acrescentar memória; a leitura de arquivos continua funcionando. Mais tarde você pode mudar com **Usar também as instruções** nas configurações do projeto. Clicar em **Cancelar** ou fechar a pergunta sem escolher não adiciona a pasta.
- Depois disso, o app não pergunta de novo. Se as instruções ou a memória mudarem fora do GenOffice, o painel de IA mostra uma vez "As instruções mudaram", e **Ver** abre essa parte das configurações do projeto.

## A aba do projeto

Abra um projeto em **Projetos** no Início ou com **Abrir o projeto** em um painel de IA. À esquerda fica a conversa do projeto e, no centro, seus documentos.

- **Documentos que você prepara**: os que ficam coerentes entre si. Na primeira vez, a aba pede que você os escolha. **Pular** deixa para depois. Enquanto houver menos de dois escolhidos, **Escolher documentos**, em **Conteúdo comum**, abre a escolha de novo; a partir daí, é o botão **Documentos**. Feita a escolha, os documentos que a IA cria neste projeto e os da pasta que você edita e salva no app entram sozinhos.
- **Documentos de referência**: os outros arquivos. A uniformização nunca os altera, e a IA também não, a menos que você clique em **Começar** em um plano. Para passar um documento de uma lista para a outra, arraste a linha ou use o menu dela. Ele fica onde você o colocar.
- Cada linha diz o que falta fazer: lugares antigos, lugares alterados a verificar, ou **Não dá para uniformizar** e o motivo, como uma senha, alterações não salvas ou outro programa usando o arquivo. O Início mostra esses números ao lado do nome do projeto.
- Você pode deixar a aba ao lado de um documento na tela dividida, mas não movê-la para uma janela separada.

## Conteúdo comum

O **Conteúdo comum** é o que vários documentos têm em comum: datas, horários, valores e textos como um local ou um nome.

- **Adicionar conteúdo comum** acrescenta um. Um texto pode ter uma forma curta, como "Centro Cultural" para "Centro Cultural, auditório do 2º andar".
- O app também encontra datas, horários e valores que se repetem em dois ou mais documentos. Clique em **Ver**, marque os que quiser, corrija os nomes e adicione. **Não mostrar mais** descarta um de vez. O app não sugere textos.
- Quando um valor sugerido também está em uma célula do Excel, os dois podem ser vinculados. O app avisa quando essa célula muda, e o conteúdo comum só muda quando você clica em **Alterar**.
- **Editar** altera um valor. O app lembra o antigo e o procura nos documentos que você prepara. Se nenhum documento tiver o valor adicionado, ele pergunta o que está escrito neles agora.

## Lugares a uniformizar

**Ver lugares a uniformizar** mostra, documento por documento, o que viraria o quê. Nada foi alterado ainda.

- O mesmo valor é encontrado em formas diferentes, como "13 de março de 2027", "sábado, 13 de março" e "2027-03-13". O novo é escrito do jeito que aquele documento escreve, com o dia da semana certo.
- Os lugares de que o app tem certeza vêm marcados. Outros, como uma data depois de "ano passado" ou um número sem moeda, não vêm, e o motivo aparece.
- **Uniformizar N lugares** altera os lugares marcados. Só o texto muda; a formatação continua igual.
- Um lugar certo que você desmarca, ou em que clica em **Deixar como está**, deixa de contar como antigo. **Mostrar de novo** o traz de volta.
- **Texto parecido** e **Para você alterar** são lugares que o app só mostra, como o texto de uma fórmula. Abra o documento e altere-os lá.
- Um documento aberto é aberto de novo depois da uniformização, e com isso se perdem o histórico de desfazer e o que você estava digitando no painel de IA dele. Um documento com alterações não salvas fica de fora; salve-o antes.
- Em um documento com controle de alterações, nada vem marcado, e o que o app altera não fica registrado.
- Funciona com arquivos `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` e `.xmind`.

## O que não é procurado

No fim, o app lê os documentos de novo e diz o que sobrou. Ele não procura o que segue, então confira você mesmo.

- Expressões contadas a partir de uma data, como "duas semanas antes do evento".
- Texto em imagens, endereços de links, propriedades do documento como título e autor, e macros.
- Documentos que ele não conseguiu ler. Nos documentos de referência, ele só conta os lugares antigos.

## Lugares alterados e como voltar atrás

- O app guarda uma cópia do documento de antes de cada alteração, tanto se você o uniformizou como se pediu à IA para alterá-lo. Clique em **Verificar** na linha do documento para ver os lugares alterados.
- **Voltar atrás** deixa o arquivo como estava antes da última alteração, mesmo depois de fechar o app. Se você editou o documento depois disso, o app pergunta antes, porque essas edições também se perdem. O conteúdo comum mantém seu valor. **Refazer as alterações** traz a alteração de volta.
- **Verificação concluída** apaga as cópias. Elas são apagadas depois de 30 dias de qualquer forma.
- Ao abrir o documento, os lugares alterados aparecem marcados em amarelo até você clicar em **Verificação concluída** ou **Voltar atrás**, ou fazer ali um novo pedido à IA. As marcas nunca são salvas, impressas nem exportadas. Alguns lugares, como cabeçalhos e rodapés, não recebem marca.

## Quando você altera um valor em um documento

- Se você altera à mão um valor comum em um dos documentos que prepara e o salva, uma linha acima do documento diz quantos lugares antigos ainda restam nos outros.
- **Ver lugares a uniformizar** leva seu valor para o conteúdo comum e abre os lugares. **Só neste documento** deixa os outros documentos como estão. Se você fechar a linha, o documento mostra na aba do projeto **Valor diferente aqui** com **Decidir**.
- Ctrl+F6 vai do documento para essa linha, e Esc volta.
- Um valor alterado em uma célula do Excel como simples número, sem moeda, não é percebido. Altere você mesmo o conteúdo comum.

## Conteúdo comum e IA

- Em um projeto usado com suas instruções, o conteúdo comum vai junto com seus pedidos. Desative **Enviar junto nos pedidos à IA** em um valor para deixá-lo de fora.
- Um valor que também está escrito em um documento com partes ocultas da IA não é enviado. Quando o app não tem como ter certeza, por exemplo porque outro documento tem alterações não salvas, o pedido vai sem nenhum conteúdo comum.
- Diga na conversa do projeto que algo mudou, como "o evento passou para 21 de março", e a IA propõe isso em um cartão **Alterar o conteúdo comum**. O conteúdo comum só muda quando você clica em **Alterar e ver lugares a uniformizar**, e os documentos, só quando você os uniformiza.

## Delegar trabalho

Na conversa do projeto, escreva algo como "Prepare os documentos deste ano a partir da oficina de primavera do ano passado". A IA divide o trabalho em documentos, e o app os escreve em segundo plano. Podem ser documentos novos ou alterações nos que você já tem, como explicado abaixo em **Alterar documentos que você já tem**. Você pode delegar até doze documentos do Hangul, Word, Excel, PowerPoint e Markdown de uma vez.

- Com dois ou mais documentos, com valores para o conteúdo comum ou quando um documento que você já tem vai ser alterado, **Verifique antes de começar** abre primeiro. Use **Remover** em um documento que você não quer e **Editar** em uma data ou um local, e clique em **Começar**. Nada é escrito antes disso. Um único documento novo começa na hora.
- **Um após o outro** termina um documento antes do próximo. **Ao mesmo tempo** termina antes, mas também gasta mais rápido o limite da sua assinatura, e os outros documentos esperam se faltar memória no PC. As IAs grátis, as IAs do seu próprio PC, o Antigravity e o GitHub Copilot escrevem um documento de cada vez.
- A escrita continua enquanto você abre outros documentos ou fecha a aba do projeto. As linhas em **Documentos que você prepara** mostram em que ponto cada um está, e **Parar** interrompe a escrita.
- Quando algo não está em nenhum dos arquivos, a IA pergunta uma vez por documento. Clique em **Responder** na linha dele. O que você deixar sem resposta fica no documento como ○○○.
- Se um limite for atingido ou uma conexão for bloqueada, os documentos escritos com aquela IA param. Nenhuma outra IA assume sozinha, e nada recomeça até você clicar em **Retomar**, mesmo quando o limite já foi liberado.
- Fechar o app interrompe o trabalho. Se ainda houver documentos sendo escritos, o app pergunta uma vez. Na próxima vez que você o abrir, os documentos parados continuam lá, e os que já foram criados não são criados de novo.
- Um documento terminado leva a marca **Documento novo** até você abri-lo. Abra-o e verifique se o que a IA escreveu está certo.
- A IA que escreve os documentos lê só os arquivos deste projeto. Ela não pode pesquisar na web nem adicionar fotos, e não usa seus servidores MCP nem suas habilidades.
- Os documentos novos são salvos na raiz da pasta do projeto. O que já foi escrito e suas respostas ficam só neste PC até o documento ser criado.

## Alterar documentos que você já tem

Na conversa do projeto, escreva algo como "O almoço agora é um bufê, coloque isso nos documentos", e a IA encontra os documentos que falam disso e os altera. Antes de alterar um documento que você já tem, o plano sempre aparece, mesmo que seja um só, e nada muda até você clicar em **Começar**.

- Peça "o relatório deste ano a partir do relatório do ano passado", e a IA altera uma cópia. O documento antigo fica como está, e a formatação, as tabelas e as imagens são mantidas no novo. No plano você pode trocar **Alterar uma cópia** por **Escrever do zero**.
- A IA altera textos, parágrafos e linhas de tabelas e, em arquivos do Excel, valores, fórmulas e linhas. Ela não pode alterar formatação, imagens, gráficos nem colunas de uma tabela, nem adicionar tabelas ou slides novos. Para isso, abra o documento e altere ali.
- Você pode continuar escrevendo no documento e salvá-lo enquanto a IA trabalha nele. Se houver alterações não salvas, a IA espera você salvar. Se outro programa, como o Word, estiver com ele aberto, a IA espera até ele ser fechado lá. Quando as alterações entram, o documento que você tem aberto é aberto de novo, e não dá mais para desfazer o que foi feito nele antes.
- Quando terminar, clique em **Verificar** na linha do documento para ver cada lugar que a IA alterou. Se estiver certo, clique em **Verificação concluída**. Se não, clique em **Voltar atrás**.
- Os lugares que você mesmo editou e salvou nesse meio-tempo ficam como você escreveu. Em **Não incluído** você vê o seu texto e o da IA lado a lado, e **Usar o texto da IA** muda só aquele lugar. Quando o app não encontra lugar para um texto, use **Copiar texto** e coloque-o você mesmo.
- Os documentos que não podem ser alterados aparecem no plano com o motivo. Um documento com alterações controladas, com partes ocultas da IA, com senha ou assinatura, ou que não foi baixado neste PC não é alterado nem copiado. De um arquivo somente leitura só dá para alterar uma cópia.
- Um documento que você mesmo definiu como documento de referência também não é alterado. Clique em **Mover para os documentos que você prepara** no plano para permitir. Todo documento de referência que a IA altera passa para os documentos que você prepara.
- Quando um arquivo que a IA leu para um desses documentos muda depois, a linha do documento avisa. **Atualizar** cria um plano para incluir essas mudanças, e nada muda até você clicar em **Começar**. Com **Deixar como está** você não é mais avisado dessa mudança.

## Instruções e memória

- As **instruções** são as regras deste projeto, como "Escreva os relatórios em tópicos e nunca abrevie o nome da organização". Escreva-as nas configurações do projeto e clique em **Salvar**. Se a raiz da pasta tiver `AGENTS.md` ou `CLAUDE.md`, eles também são lidos, e você pode desativá-los nas configurações do projeto.
- Enquanto as instruções estiverem vazias, você pode usar **Fazer rascunho com IA**. A IA lê o começo dos documentos que você escolher e sugere frases sobre como você trabalha; você as escolhe, altera e adiciona. Na conversa do projeto, um pedido como "De agora em diante, deixe o nome do contato fora dos avisos" mostra um cartão **Adicionar isto às instruções?** Nos dois casos, as instruções só mudam quando você clica no botão.
- A **memória** são anotações que a IA faz durante as conversas: fatos, preferências e decisões que vão ajudar depois, uma por linha, com a data. Cada vez que ela anota algo, o painel de IA mostra "Memorizado: …" com um botão **Apagar**. Se essa anotação já foi excluída, a linha mostra "Memória apagada: …" e não tem o botão **Apagar**. Ela não pede sua permissão antes.
- Quando a memória fica longa, o painel de IA mostra "A memória ficou longa" com **Organizar**. Clicar nele junta as anotações repetidas ou desatualizadas. A versão anterior é guardada, e **Desfazer** a traz de volta. A organização só acontece quando você clica no botão, e ela envia um pedido à IA.
- Nas configurações do projeto você pode excluir anotações, editar a memória inteira e desativá-la. Desativada, nada novo é anotado e a memória existente continua sendo lida.
- Instruções muito longas perdem a parte final, e o painel de IA avisa. A memória é sempre enviada inteira, por mais longa que seja.

## Arquivos que a IA vê

- A cada pedido, a IA recebe o nome do projeto, as instruções, a memória e uma lista com os nomes dos arquivos da pasta. Quando precisa do conteúdo de um arquivo, ela mesma o lê, do mesmo jeito que um anexo, por isso as partes ocultas da IA continuam ocultas.
- Ela não lê documentos abertos com alterações não salvas, arquivos ocultos cujo nome começa com um ponto nem a pasta `.ieumoffice`.
- Para manter um arquivo longe da IA, clique em **Ocultar da IA** na seção Arquivos das configurações do projeto. Dá para desfazer. O arquivo continua aparecendo nos resultados de pesquisa do Início.
- Em pastas sincronizadas pelo OneDrive, pelo Google Drive e serviços parecidos, os arquivos que não foram baixados para este PC aparecem como "Não está neste PC". Quando a IA quer ler um deles, o app pergunta antes se deve baixá-lo.
- Digite `@` no campo de entrada e "Arquivos deste projeto" aparece depois dos documentos abertos. Escolher um deles o anexa. Veja [O painel do assistente de IA](help://ai-panel).
- Os documentos novos que a IA cria em um projeto são salvos na pasta do documento atual, ou na raiz da pasta do projeto quando o pedido vem da conversa do projeto. Se o nome já existir, `(2)` é acrescentado para que nenhum arquivo seja substituído.

## Conversas

- Um painel de IA com um projeto escolhido mostra no topo o título da conversa atual. Clique nele para ver a lista de conversas do projeto, uma caixa de pesquisa e **Nova conversa**. Qualquer conversa da lista pode ser retomada em qualquer editor.
- O que foi feito em outro editor aparece em uma linha só, como "3 ferramentas executadas no Hangul 'relatorio.hwp'". A IA só usa as ferramentas do editor em que você está.
- Ao abrir um documento, aparece a última conversa usada nele. Se duas janelas estiverem com a mesma conversa aberta, uma mensagem enviada em uma aparece na outra na hora.
- As conversas escritas em outro PC levam a marca **Outro PC**.
- Na lista você pode renomear ou excluir conversas. Uma conversa excluída vai para a lixeira.
- As conversas que um documento já tinha antes deste recurso ficam no fim da lista, em **Conversas anteriores deste documento**.
- As conversas **Sem projeto** são salvas por documento, como antes. No Ask AI do Início, a conversa acaba quando você fecha o app.

## As configurações do projeto

**Configurações**, no alto da aba do projeto, abre o seguinte.

- **Geral**: o nome (renomeá-lo não renomeia a pasta), o caminho da pasta, **Abrir no Explorador de Arquivos** (no Mac, **Mostrar no Finder**), o estado e se a IA lê `AGENTS.md` e `CLAUDE.md` e guarda memória. Quando o projeto é usado sem instruções, aparece **Usar também as instruções**.
- **Delegar trabalho**: se o plano aparece antes de começar (antes de alterar um documento que você já tem, ele sempre aparece), a ordem de escrita e quantos documentos ao mesmo tempo, se o PC deve ficar sem entrar em suspensão durante a escrita, e os avisos. Em **IA a usar** você pode escolher uma IA para a conversa deste projeto e outra para escrever documentos. Essas configurações ficam só neste PC.
- **Instruções**: a caixa de instruções e os `AGENTS.md` e `CLAUDE.md` lidos junto com ela.
- **Memória**: a lista de anotações, **Editar tudo** e **Organizar**.
- **Arquivos**: os arquivos que a IA vê e os que ficam escondidos dela. Clique no nome de um arquivo para abri-lo.
- **Conversas**: as conversas deste projeto. Clique em uma para abrir o documento em que ela foi usada por último e continuar naquele painel de IA.
- Esta página lê a pasta de novo sempre que aparece, então uma anotação que a IA acabou de memorizar aparece sem você sair dela. Se o arquivo de instruções ou de memória mudou fora do GenOffice enquanto você o editava, **Salvar** pergunta antes: **Recarregar** lê o arquivo alterado e **Salvar mesmo assim** o substitui pelas suas alterações.

## O que fica na pasta e o que é bom saber

- As instruções, a memória, o conteúdo comum e as conversas ficam guardadas como arquivos de texto em uma pasta `.ieumoffice` dentro da pasta do projeto. Se você mover a pasta ou copiá-la para outro PC, elas vão junto. No outro PC, escolha a pasta uma vez com **Adicionar pasta** em um painel de IA ou com **Usar uma pasta existente** na tela Projetos do Início.
- A pasta `.ieumoffice` só é criada quando há algo para gravar. Você pode abrir e editar os arquivos dela no Bloco de Notas.
- As cópias de antes de uma alteração ficam neste PC, e não na pasta. Por isso, em outro PC não dá para voltar atrás nessa alteração. O texto dos arquivos que a IA leu para criar ou alterar um documento também fica neste PC, para o app saber quando algum deles muda.
- O que você digita em uma conversa pode ir parar na memória. Para deixar algo de fora, apague com **Apagar** na linha "Memorizado" ou desative a memória.
- Se você escolher uma pasta sincronizada como projeto, as instruções, a memória e as conversas também são enviadas para esse serviço. O app avisa uma vez, na primeira vez que você a escolhe.
- Em uma pasta compartilhada usada por várias pessoas, a memória e as conversas podem se misturar.
- Em uma pasta onde o app não consegue gravar, como uma pasta somente leitura, as instruções e a leitura de arquivos continuam funcionando, mas as conversas e a memória não são salvas. O painel de IA avisa. Em uma pasta assim, também não é possível alterar o conteúdo comum nem as listas de documentos.
- A janela do agente ainda não usa projetos. O app impede que um agente leia ou altere os arquivos da pasta `.ieumoffice`, mas não consegue impedir tudo o que um comando faz. Por isso, em uma pasta com material que você não conhece, use um dos modos que perguntam antes. Veja [Modo agente](help://agent-mode).
