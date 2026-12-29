# Slides: apresentações

O Slides é o editor de apresentações: abre e guarda ficheiros .pptx.

**Revisão → Senha para abrir** (`.pptx`). As alterações são aplicadas ao salvar. As cópias já salvas mantêm suas senhas.

## A interface

- **Friso**: o separador Página Inicial traz inserção e formatação (caixa de texto/forma/imagem/tabela/gráfico), fonte e parágrafo, e alinhar e dispor (ordem z, alinhamento, distribuir).
- **Faixa de miniaturas** (à esquerda): clique para mudar, arraste para reordenar, e um menu de contexto para novo/duplicar/excluir.
- **Tela**: edição WYSIWYG; arrastar, alças de dimensionamento, guias.
- **Anotações**: notas do orador para cada slide, mantidas nos fluxos de exportação.

- **Comentários**: os comentários de revisão ficam no pptx. O painel de comentários mostra o slide atual por padrão; mude para **Todas as páginas** para ver os de toda a apresentação, e a IA os lê quando pedido.

## Separadores do friso

A faixa de separadores (no macOS começa em Página Inicial; o Windows acrescenta o separador Arquivo):

- **Página Inicial**: área de transferência, slides e layouts, fonte e parágrafo, alinhar e dispor, localizar. O botão pequeno no fim dos grupos de fonte e de parágrafo abre a caixa completa **Fonte** ou **Parágrafo**; na de fonte, a fonte latina e a do leste asiático são escolhidas em separado. Em **Colar** ▾ está **Colar especial**, e em **Localizar/Substituir** ▾ está **Substituir Fonte**, que troca uma fonte em toda a apresentação.
- **Inserir**: caixa de texto, tabela (pode escolher linhas e colunas), imagens, número de página, um botão de salto (clique durante a apresentação para saltar para um slide) e mais. **Equação** e **Símbolo** entram no ponto em que você está digitando.
- **Desenhar**: a **caneta** (desenhe à mão no slide, guardado como tinta na página) e o **marca-texto** (translúcido, com traços mais grossos), com espessura da caneta; clicar outra vez na ferramenta cancela-a.
- **Design**: temas, esquema de cores e plano de fundo; mestres e layouts.
- **Transições**: escolha como o slide atual aparece. **Opções de Efeito** define a direção; ao lado estão a duração e o som. Com **Após**, a apresentação avança sozinha quando esse tempo passa. **Aplicar a Todos** dá a mesma transição a todos os slides; **Nenhuma** remove-a.

![O separador Transições](img/slides-transitions.png)

- **Animações**: efeitos de **Entrada**, **Ênfase** e **Saída** para os objetos selecionados, e **Animação de trajetória** para os mover ao longo de um caminho. **Opções de Efeito** define a direção e se o texto entra de uma vez ou parágrafo a parágrafo; **Disparador** inicia um efeito com um clique noutro objeto. O **Painel de Animação** lista os efeitos por ordem, com os seus tempos. **Visualizar** reproduz os efeitos na tela; **Nenhuma** remove-os.

![O separador Animações](img/slides-animations.png)

Experimente: selecione a caixa de texto do título ▸ separador Animações ▸ escolha um efeito de entrada ▸ **Visualizar** reproduz-o na tela.

- **Apresentação de Slides**: apresentar do início ou do slide atual, além das definições da apresentação. Um arquivo guardado com intervalos avança sozinho; para mudar isso, abra **Configurar Apresentação de Slides**.
- **Revisão**: **novo comentário** no slide atual (gravado no pptx e visível no PowerPoint). Em **Correção Automática** você define o que é corrigido durante a digitação.
- **Exibir**: **Normal** (miniaturas + tela), **Estrutura** (navegar e saltar pelo texto), **Classificação de Slides** (visão em grelha, clique duplo para editar), **Modo de Exibição de Leitura** (ecrã inteiro, página a página; Esc sai); além disso **Slide Mestre**, **Modo de Exibição do Apresentador**, **Apresentação Personalizada** e **Ocultar Slide**, e interruptores para **Régua**, **Linhas de Grade**, **Guias**, **Anotações** e o **Painel de Miniaturas**. Reduzir/ampliar/100 % e **Ajustar à Janela** também ficam aqui.
  - Esses interruptores são por sessão — voltam ao valor predefinido quando reabre a aplicação. As exceções são as que não quereria perder: as posições das **guias** são guardadas com a apresentação, e o painel de miniaturas recorda a sua largura.
  - **Apresentação Personalizada** escolhe que slides uma sessão de quiosque reproduz, e é guardada com a apresentação.

## Digitar texto

- Comece uma linha com `- `, `* ` ou `1. `, escreva algo e pressione Enter: ela vira uma lista. Backspace no início de um item remove o marcador, e Tab o recua um nível.
- Durante a digitação, `1/2` vira ½, o st de `1st` fica sobrescrito, `--` vira um travessão e as aspas retas ficam curvas. Pressione Ctrl+Z (⌘Z) logo em seguida para voltar ao que você digitou. Em **Revisão → Correção Automática** é possível desativar cada correção.
- Em um texto misto, uma fonte latina muda só as letras latinas e os números; o texto em coreano, chinês ou japonês mantém a própria fonte. Uma fonte coreana muda os dois.

## Tabelas

- Ao selecionar uma tabela, a faixa de opções ganha mais duas guias. Em **Design da Tabela** estão os estilos de tabela, o sombreamento e as bordas. Em **Layout da Tabela** você insere e exclui linhas e colunas, mescla e divide células e define tamanho, alinhamento e margens.

![Design da Tabela](img/slides-table-design.png)

- Coloque o ponteiro logo fora da borda da tabela e aparece uma seta. Clique para selecionar a linha ou a coluna inteira, ou arraste para selecionar várias. Com linhas ou colunas inteiras selecionadas, Backspace as remove e Delete apaga só o texto.
- Arraste a linha entre duas colunas para mudar a largura, ou clique duas vezes nela para ajustar a coluna ao texto. Segure Shift ao arrastar um canto da tabela e o tamanho do texto muda junto.

## Menus de contexto

O menu depende de onde clicou com o botão direito:

- **Sobre a tela vazia**: novo slide (pode escolher o layout), recortar/copiar/colar o slide (também **colar como imagem** e **colar mantendo a formatação de origem**), duplicar/excluir/ocultar o slide, **adicionar seção** (antes), renomear/mover para cima/mover para baixo/remover/recolher tudo/expandir tudo da seção, **formatar plano de fundo** / **substituir imagem de fundo**, repor o layout do slide.
- **Sobre um elemento selecionado**: editar o texto, a hiperligação, o tamanho e a posição, **alinhar** (à esquerda/centrar horizontalmente/à direita/ao topo/centrar verticalmente/na base) e distribuir na horizontal e na vertical, trazer para a frente / enviar para trás, agrupar/desagrupar/reagrupar, inverter horizontalmente/verticalmente, cortar imagem / substituir imagem / salvar como imagem, alterar a forma, **definir como forma predefinida**, editar pontos; os elementos de texto recebem também negrito/itálico/sublinhado/marcadores/numeração. Durante a edição de texto, as caixas **Fonte…** e **Parágrafo…** também são abertas por aqui.
- **Sobre uma tabela selecionada**: inserir linhas/colunas (acima/abaixo/esquerda/direita), eliminar linhas/colunas, mesclar células, dividir células no número de colunas e linhas indicado, **sombreamento da célula**, ancoragem do conteúdo na célula (topo/centro/base).

## Conteúdo

- Caixas de texto, formas (preenchimento/contorno/sombra), imagens (cortar/substituir), tabelas, gráficos (colunas/barras/linha/pizza, com dados editáveis).
- Guia **Design do Gráfico**: aparece quando um gráfico está selecionado. **Layout Rápido** organiza de uma vez o título, a legenda e os rótulos, e **Alterar Tipo de Gráfico** troca o tipo. No gráfico selecionado, clique em uma barra ou linha para escolher a série e clique de novo para escolher só aquele item e dar a ele uma cor própria.
- Guia **Design de SmartArt**: aparece quando um SmartArt está selecionado. Adicione ou mova itens e mude o layout, as cores e o estilo. Clique duas vezes em um item para editar o texto ali mesmo ou abra **Painel de Texto** para editar como lista. Selecione uma caixa de texto e escolha **Converter em SmartArt** na guia Página Inicial para transformar a lista em SmartArt.
- Mestres e layouts: unificam fontes, marcadores e planos de fundo; os slides novos herdam o layout escolhido.
- As cores e fontes do tema seguem o tema.

## Geração com IA

- O bloco **Slides** no Início: dê um tema ou um esquema e a IA monta a apresentação inteira.
- Sem um meio de criar imagens (nem o seu plano do ChatGPT pelo programa Codex, nem a chave de um fornecedor de imagens), a IA não consegue gerar imagens, e a apresentação usa em vez disso imagens encontradas pela pesquisa de imagens; consulte [Modelos de IA e configurações](help://ai-models). Com o Google Antigravity conectado, as imagens também podem ser geradas com o seu plano do Google AI.
- Continue a ajustar com o painel de IA depois disso.
- Clique direito numa seleção de texto ou num elemento imagem/vídeo/áudio ▸ **Ocultar a seleção da IA** tira-o da vista do modelo (detalhes no capítulo do painel de IA); um slide com conteúdo oculto pula a checagem automática por captura.

- Abra **Modelo** no assistente de IA para procurar pelo nome ou filtrar por finalidade. Veja a capa, o conteúdo e a tabela ou o diagrama e escolha **Usar este estilo** para os próximos slides gerados pela IA.

## Apresentar e exportar

- **Exportar como PDF**: rasterização página a página numa janela oculta, com progresso e um fiscalizador de tempo para apresentações grandes.
- Exportação de imagens: PNG por página.
- **Exportar como vídeo (MP4)** (menu Arquivo): cria um vídeo com as transições, animações, vídeos e sons. Pode usar a narração e os intervalos gravados.
- **Apresentação de Slides**: apresente em tela inteira. Escolha uma caneta ou marca-texto no menu de contexto e decida no fim se o que desenhou fica nos slides. O que você define em **Configurar Apresentação de Slides** (repetição, slides, avanço) é salvo no arquivo.
- **Gravar** (guia **Apresentação de Slides**): grava sua voz e o tempo de cada slide enquanto você apresenta. Se escolher manter, o som vai para o documento. Ele não é enviado a lugar nenhum.
- Guia **Reprodução**: aparece quando um vídeo ou som está selecionado. Permite cortar, ajustar volume, repetição e início, ou reproduzir em todos os slides.

## Salvar

Ida e volta completas em.pptx: as páginas não tocadas permanecem byte a byte iguais; as anotações, os mestres e os comentários persistem.
