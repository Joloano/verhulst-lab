# Knowledge 03 — Interface Autoral, Estúdio 60fps e Recorte de PDF/Foto

## 1. Identidade Visual (Caderno Técnico-Científico)
Regras visuais estritas:
- **Conceito:** quadro de sala de aula. O fundo é um quadro verde `#24483C` com moldura de madeira `#6B4527` e contas reais dos modelos escritas a giz; o trabalho acontece em folhas brancas sobre ele.
- **Fundo:** `src/assets/math-backdrop.svg`, gerado por `npm run backdrop`. Nenhum texto da interface fica direto sobre as contas. Com `prefers-contrast: more` ou na impressão, as contas somem.
- **Superfícies:** folhas `#FFFFFF`, superfície secundária `#EEF3EE`, bordas finas `1px solid #D5DCD5`, contorno de campos e botões `#74837A` (3:1 ou mais).
- **Texto e dados:** primário `#181B1A`, secundário `#57605C`; métricas, coordenadas, passos `dt`, erros numéricos e códigos de turma sempre em fonte monoespaçada com `font-variant-numeric: tabular-nums`.
- **Cor de ação:** verde-quadro `#1F6048` (hover `#164736`) para ação primária, seleção e foco (`focus-visible:outline-2`); sobre madeira ou quadro, o foco é giz amarelo `#F2D06B`. A curva principal (RK4) continua `#0F5C6E`. Curvas secundárias em cores de contraste científico: Euler `#C2591A` (terracota), Analítica `#181B1A` (tracejada), Equilíbrio estável `#1F7A4D`, Instável `#B42318`.
- **Botões:** uma ação `primary` por área; as demais são `secondary`; exclusão usa `danger`. Altura de 36 px, ou 44 px em telas de toque. Botão desabilitado tem cor própria e, quando o motivo não é óbvio, a tela o explica.
- **Proibições:** sem gradientes roxo/azul, sem hero de marketing em telas de trabalho, sem grades de 3 cards idênticos empilhados, sem sombras difusas pesadas.

### Usabilidade (Nielsen e Krug)
- Toda ação concluída gera confirmação (`notify`); erro aparece junto do campo ou botão.
- Parâmetro de modelo conhecido mostra o significado. Em equação própria, não: `a` pode ser qualquer coisa.
- O Estúdio guarda rascunho de todo trabalho, por pessoa e turma, e permite começar de novo e restaurar valores.
- Cada aba é baixada ao ser aberta (`lazyPage`) e contém a própria falha (`Part`, em `ui/parts.tsx`): a barra e as outras abas continuam. Se o arquivo não chega, como depois de uma atualização do sistema, a página recarrega sozinha uma vez, desde que o servidor responda; depois, a tela explica. Campos de um formulário nunca recarregam a página, que apagaria o que a pessoa digitou.
- Ações da barra têm texto visível, e cada tipo de publicação tem ícone e rótulo.
- Em tela larga, o mural abre a publicação mais recente: nenhum painel fica vazio pedindo uma escolha.
- A Ajuda responde por tarefa ("Resolver e publicar"), não por tela.

## 2. Estrutura de Navegação e Telas
- **Barra superior fixa (`48px`):** seletor de turma (com badge copiável do código `EDO-XXXX`), abas enxutas (`Mural`, `Estúdio`, `Biblioteca de Gráficos`) e ação contextual à direita. Uma linha a partir de 1024 px; abaixo de 1600 px, os rótulos são encurtados; abaixo de 1280 px, Ajuda, Minha conta e Nova turma mostram só o ícone, com o nome ao passar o mouse.
- **Mural da turma:** layout mestre-detalhe ou lista cronológica limpa com filtros imediatos (`Todos`, `Exercícios`, `Soluções PDF/Foto`, `Interativas`). Cada anexo PDF/Foto tem ação direta `Abrir & Recortar Equação`.
- **Rodadas:** problemas com prazo; as soluções abrem juntas. Encerrar antes da hora sempre pede confirmação (`rounds/CloseRoundDialog.tsx`), seja pelo botão ou por um prazo que o servidor recusou por já ter passado. Todo envio que não parte de um exercício (foto, PDF, Estúdio livre ou gráfico) pergunta de qual problema é, enquanto houver rodada aberta (`rounds/problemChoice.tsx`): solto, ele ficaria visível à turma. A apresentação (`rounds/Presentation.tsx`) mostra problema, teoria, um passo por vez e o gráfico, com as setas do teclado; foto e PDF enviados aparecem uma página por vez, inteira ou ampliada (`documents/FittedPage.tsx`).
- **Corrigir:** o que foi feito no Estúdio se corrige lá, com a teoria, o formato e o texto de volta; foto e PDF, pelo mesmo diálogo do envio. `rounds/usePublication.tsx` decide se a publicação é nova ou toma o lugar de uma anterior, e o diálogo avisa antes. Fora de uma rodada, a pessoa escolhe entre trocar e publicar à parte.
- **Fotos:** `mural/FilePicker.tsx` junta as páginas uma a uma, como elas saem da câmera do celular, e deixa mudar a ordem. As grandes são reduzidas no aparelho (`mural/photos.ts`), o que também tira a localização antes do envio.
- **Excluir:** sempre por `ui/ConfirmDialog.tsx`, que diz o que some, para quem, e o que acontece com o que os outros fizeram. Quem publicou exclui o próprio envio e o próprio comentário; o professor, os de todos. Com a rodada aberta, excluir a entrega chama-se "Retirar entrega" e diz até quando dá para mandar outra. Tirar um problema de uma rodada aberta abre as soluções, e o diálogo avisa.
- **Problemas prontos:** `problems/catalog.ts`, na ordem da teoria. Todo problema começa por uma pergunta, pede uma previsão e tem gabarito numérico em `checks`, conferido por teste. A equação fica oculta à turma, salvo se o professor marcar "Entregar a equação pronta". Com ela oculta, o Estúdio não oferece modelos prontos, e a solução exata e o diagnóstico só aparecem quando a solução do aluno conferir ou o prazo terminar. Os valores de exemplo em `lab/presets.ts` não podem ser a resposta de um problema.
- **Rascunho do Estúdio:** `DraftGate` busca o rascunho antes de abrir a tela, e `useDraft` o guarda. Há um por exercício, e publicar o apaga.
- **Gravação automática:** o caderno e o rascunho usam `sync/useSync.ts`. O que ainda não chegou ao servidor fica no navegador, em uma cópia por aba, e volta ao reabrir. Falta de resposta é tentada de novo sozinha, e uma versão mais nova no servidor nunca é sobrescrita sem a pessoa escolher. Sair da conta espera a gravação terminar (`beforeSignOut`, em `api/account.ts`).
- **Avisos:** em Minha conta, o aluno escolhe os e-mails que recebe. O link de um e-mail traz a turma, como `#rodadas/<id>`, e o endereço volta ao normal depois de abri-la.
- **Turma:** só o professor dono vê a aba, com nome, código de convite, arquivo e exclusão em cima e os alunos embaixo. Arquivada, a turma vai para o fim do seletor, uma faixa avisa, e as telas escondem o que o servidor recusaria: consulte `useReadOnly` (`classroom/readOnly.ts`) antes de mostrar um botão que muda algo da turma.
- **Caderno de pesquisa:** uma parte por vez, com roteiro, gravação automática e exportação em PDF e LaTeX (`notebook/`). A autoria é opcional: sem ela, sai o nome da conta (`authorship.ts`). Dá para baixar sem identificação, para avaliação às cegas, e então o nome também não vai nas propriedades do PDF. A lista aponta referências não citadas no texto. O caderno é da pessoa: a aba abre mesmo para quem não está em nenhuma turma. A barra conta as devolutivas que o autor ainda não abriu, e a lista mostra ao professor o que mudou depois da dele. Quando outra aba ou aparelho salvou antes, a pessoa escolhe entre salvar como novo caderno, copiar o texto ou ficar com a versão salva. Uma parte acima de 20 mil caracteres não impede de salvar as outras.
- **Dúvidas:** a conversa abre nas mensagens recentes, e **Ver mensagens anteriores** volta até a primeira sem tirar a pessoa do ponto em que lia. A consulta periódica pede só o que mudou (`doubts/useConversation.ts`), e a tela desce quando muda a última mensagem.
- **Enunciado do exercício:** editor visual (`writing/VisualEditor.tsx`), sem código à mostra. `$` digitado é sempre cifrão; fórmulas entram por `Inserir conta` ou `Conta à mão`. Formato novo precisa existir em `writing/richMarkdown.ts` e em `export/PdfMarkdown.tsx`.
- **Texto nos PDFs:** vai com as fontes dentro do arquivo (`export/fonts.ts`): Arimo e, para o que falta nela, DejaVu Sans. Texto escrito pela pessoa sai por `PdfMarkdown` ou `TextLine`, palavra por palavra: em um `<Text>` só, o react-pdf parte a palavra onde ela troca de fonte, como em Šolín. No LaTeX, letras gregas e símbolos soltos viram comandos (`escapeLatex`, em `notebook/latex.ts`), porque o pdflatex não os aceita no texto.
- **Contas digitadas:** o MathLive usa comandos só dele, como `\differentialD`. `math/plainLatex.ts` é a única tradução para LaTeX comum: vale para o que sai do campo, para a exibição e para a exportação. Os atalhos de digitação ficam em `MathLiveField.tsx`: `sen` e `tg` viram funções, e os que trocam uma conta por outra, como `gt` por `>`, são desligados.
- **Endereço do Estúdio:** `#estudio/exercicio/<id>`, `solucao/<id>`, `grafico/<id>`, `calor` ou `corda`; sem nada, estudo livre. `studio/Workbench.tsx` carrega tudo a partir dele, então recarregar a página ou usar o botão de voltar mantém enunciado, rodada e rascunho. Uma solução ou um gráfico ligado a um exercício sempre abre com ele: é o que garante o sigilo ao publicar de novo.
- **Estúdio de Resolução Rápida (Split-pane assimétrico 42% / 58%):**
  - Esquerda: enunciado do exercício (colapsável), editor de equação (`MathLive`), passos de resolução em blocos (conta digitada, conta à mão ou explicação), cada conta com `Conferir` e, a partir da segunda, `Conferir todos os passos`, que aponta o primeiro a deixar de valer e controles numéricos (`r`, `K`, `P0`, `dt`, intervalo `t_max`).
  - Segunda ordem: controle da velocidade inicial, `Plano de Fase` no lugar de linha de fase e campo, e classificação do amortecimento. A solução exata existe para coeficientes constantes sem força variável (`engine/secondOrder.ts`).
  - Calor em barra e corda vibrante (`field/`, `engine/pde.ts`): animação, série de Fourier com N termos e malha explícita, que pode ultrapassar o limite de estabilidade de propósito. O estudo fica em `params_json.field`.
  - Conferência (`lab/attempt.ts`): testa a solução final na equação e na condição inicial, com os valores atuais, e desenha "Sua solução" em `#7A4FA3`. Diferença de até 1% nas constantes é aceita como arredondamento, com aviso próprio. Integrais e formas implícitas não são conferidas.
  - Arraste dos controles: `lab/preview.ts` desenha em canvas e o Plotly refaz ao parar. Mudou a aparência em `lab/figure.ts`? Atualize os dois.
  - Direita: abas de visualização (`Evolução P(t)` | `Linha de Fase` | `Campo de Direções`), toggles de curvas (`Analítica`, `RK4`, `Euler`), tabela compacta de diagnóstico (equilíbrios, inflexão, erro máximo Euler vs RK4).
  - Ações de envio rápido no topo do Estúdio:
    - `Exportar & Enviar PDF ao Grupo`: gera PDF vetorial/alta nitidez (`@react-pdf/renderer` combinando enunciado + passos + snapshot PNG em alta resolução do gráfico) e publica direto em `POST /submissions` (ou baixa localmente).
    - `Enviar como Foto (PNG)`: renderiza cartão-resumo limpo (equação + parâmetros + gráfico) em PNG 2x pronto para o mural ou WhatsApp/Telegram.

## 3. Fluxo do Botão "Recortar Equação" (PDF e Foto)
1. O `DocumentViewer` renderiza PDFs com `pdfjs-dist` (paginação + zoom) ou fotos (`<img>` em `<canvas>`).
2. No topo do visualizador existe o botão proeminente **`Recortar equação`** (atalho `S`).
3. Ao ativar o modo de recorte:
   - O cursor muda para mira (`crosshair`) sobre um `<canvas>` de overlay transparente.
   - O usuário arrasta um retângulo sobre qualquer equação na página.
   - Ao soltar o mouse, o frontend calcula `crop_rect` normalizado `[0, 1]` e extrai a sub-imagem da fonte em alta resolução (para PDF, re-renderiza a região ou usa canvas em escala >= 2.0x; para imagem, recorta das dimensões `naturalWidth x naturalHeight`).
4. Envia o PNG recortado para `POST /api/v1/ocr/equation` mostrando estado de carregamento inline ("Lendo equação…").
5. Um **Drawer lateral** abre à direita sem tirar o PDF de vista contendo:
   - Miniatura do recorte + campo `MathLive` editável com o LaTeX reconhecido (editar recalcula via `/math/parse` com debounce de 300ms).
   - Gráfico interativo ao vivo com sliders gerados automaticamente para os parâmetros detectados.
   - Botão **`Salvar gráfico`** (persiste em `/graphs` com snapshot PNG + `source_attachment_id`, `source_page_number` e `crop_rect`).
6. Pinos persistidos: ao reabrir o PDF/foto, todos os gráficos salvos naquela página aparecem como marcadores sutis ancorados ao canto superior direito do `crop_rect`, abrindo o gráfico salvo em 1 clique.
