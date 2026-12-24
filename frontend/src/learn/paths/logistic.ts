import { logisticSolution } from "../../engine/integrators";
import type { Lesson, LessonPath } from "../types";

const t = String.raw;

/** Condições do lago, as mesmas em todo o percurso (P em mil peixes, t em anos). */
export const LAKE = { r: 0.5, K: 100, P0: 10 } as const;
export const lakeSolution = logisticSolution(LAKE.r, LAKE.K, LAKE.P0);

/** Lago vazio, começo, meio, cheio e lotado. */
const POPULATIONS = [0, 10, 50, 100, 120] as const;

/**
 * Levedura em cultura (T. Carlson, 1913): biomassa a cada hora, de 0 a 18 h.
 * Série clássica, usada por Pearl para defender o modelo logístico.
 */
export const YEAST = [
  9.6, 18.3, 29.0, 47.2, 71.1, 119.1, 174.6, 257.3, 350.7, 441.0, 513.3, 559.7, 594.8, 629.4, 640.8,
  651.1, 655.9, 659.6, 661.8,
] as const;

const LESSONS: readonly Lesson[] = [
  {
    number: 1,
    title: "Quantos peixes haverá no lago?",
    problem: t`Uma cooperativa soltou **10 mil peixes** em um lago fechado, onde não havia nenhum. Os técnicos observaram que, no começo, cada mil peixes acrescenta peixes no ritmo de **0,5 mil por ano**. A cooperativa quer saber quantos peixes haverá daqui a 20 anos.`,
    steps: [
      {
        id: "previsao",
        title: "Previsão inicial",
        kind: "sketch",
        comparedIn: 3,
        prompt:
          "Antes de qualquer conta: como você imagina a quantidade de peixes ao longo dos 20 anos? Desenhe. Não existe resposta errada aqui, e você vai voltar a este desenho.",
        explain: "Um modelo é isto: uma ideia sobre como algo muda, que depois testamos.",
      },
      {
        id: "taxa-10",
        title: "Ritmo com 10 mil peixes",
        kind: "number",
        prompt: "No instante em que há 10 mil peixes, a população aumenta em que ritmo?",
        answer: 5,
        tolerance: 0.001,
        unit: "mil peixes por ano",
        mistakes: [
          { value: 0.5, feedback: "Esse é o ritmo de **cada** mil peixes. E os 10 mil juntos?" },
          {
            value: 15,
            feedback: "15 seria a soma de peixes com ritmo. A pergunta é só sobre o ritmo.",
          },
        ],
        hints: ["Se mil peixes acrescentam 0,5 mil por ano, 2 mil acrescentam 1 mil por ano."],
        explain: t`São 10 grupos de mil, cada um acrescentando 0,5: $0{,}5 \cdot 10 = 5$ mil peixes por ano.`,
      },
      {
        id: "taxa-20",
        title: "Ritmo com 20 mil peixes",
        kind: "number",
        prompt: "E quando houver 20 mil peixes?",
        answer: 10,
        tolerance: 0.001,
        unit: "mil peixes por ano",
        mistakes: [{ value: 5, feedback: "Com o dobro de peixes, o ritmo continua o mesmo?" }],
        explain: "Dobrou a população, dobrou o ritmo. Quanto mais peixes, mais rápido ela cresce.",
      },
      {
        id: "derivada",
        title: "Significado de dP/dt",
        kind: "choice",
        prompt: t`Chamando de $P(t)$ a quantidade de peixes no instante $t$, qual símbolo representa esse **ritmo**?`,
        options: [
          {
            text: "$P(t)$",
            feedback: "$P(t)$ diz quantos peixes **há**, não com que rapidez mudam.",
          },
          {
            text: t`$\frac{dP}{dt}$`,
            correct: true,
            feedback: "Isso: a derivada mede a variação de peixes por unidade de tempo.",
          },
          {
            text: t`$\frac{P}{t}$`,
            feedback:
              "Essa é uma média desde o início. O ritmo que calculamos vale em um instante, e ele muda.",
          },
        ],
        explain: t`$\frac{dP}{dt}$ é o ritmo instantâneo. É por isso que derivadas aparecem ao descrever mudanças.`,
        board: t`$P(t)$: peixes no instante $t$

$\frac{dP}{dt}$: ritmo de crescimento`,
      },
      {
        id: "exponencial",
        title: "Primeira equação",
        kind: "equation",
        prompt: t`Você calculou o ritmo para 10 e para 20. Escreva a regra para **qualquer** quantidade $P$. Use $r$ no lugar de 0,5.`,
        type: "ODE_1ST",
        unknown: "P",
        probes: POPULATIONS,
        expected: "r * P",
        values: { r: 0.5 },
        start: t`\frac{dP}{dt}=`,
        mistakes: [
          {
            expression: "r",
            feedback: "Assim o ritmo seria sempre 0,5, com 10 ou com 20 mil peixes.",
          },
          { expression: "r + P", feedback: "Refaça a conta de 10 mil: você somou ou multiplicou?" },
        ],
        hints: ["Que operação você fez com 0,5 e 10 para chegar a 5?"],
        explain:
          "Esta é a sua primeira **equação diferencial**: ela não diz quanto vale $P$, e sim como $P$ muda a partir do que $P$ é.",
        board: t`$\frac{dP}{dt}=rP$, com $r=0{,}5$`,
      },
      {
        id: "faz-sentido",
        title: "O modelo faz sentido?",
        kind: "choice",
        prompt: t`Essa equação leva a $P(t)=10e^{0{,}5t}$, que em 20 anos dá cerca de **220 milhões** de peixes. O lago comporta uns 100 mil. O que concluímos?`,
        options: [
          {
            text: "A conta está errada.",
            feedback: t`A conta confere: $10e^{10}\approx 220\,265$ mil. O problema está em outro lugar.`,
          },
          {
            text: "O modelo vale no começo, mas ignora algo importante depois.",
            correct: true,
            feedback: "Exatamente. Falta ao modelo o tamanho do lago.",
          },
          {
            text: "Equações não servem para populações.",
            feedback: "Esta serve, enquanto há espaço e comida de sobra. O que muda depois?",
          },
        ],
        explain:
          "Um modelo pode ser bom em uma fase e ruim em outra. Descobrir **por que** falhou é o que leva a um modelo melhor.",
        board: "Problema: cresce sem limite!",
      },
    ],
    synthesis: t`Quando o ritmo de crescimento é proporcional à própria população, temos $\frac{dP}{dt}=rP$, o **modelo exponencial** (ou de Malthus). A constante $r$ é a taxa de crescimento por indivíduo. O modelo descreve bem o início, mas não conhece limites.`,
    teacher: {
      goal: "Dar sentido à derivada como ritmo e chegar à equação exponencial a partir de contas simples.",
      minutes: 50,
      questions: [
        "Mostre as previsões da turma sobrepostas: que ideias diferentes aparecem?",
        "O que o lago tem que a equação não sabe?",
      ],
      watch:
        "Confusão entre quantidade (P) e ritmo (dP/dt). Volte à unidade: peixes ou peixes por ano?",
    },
  },
  {
    number: 2,
    title: "O que freia o crescimento?",
    problem: t`O lago comporta no máximo **100 mil peixes**: acima disso falta comida e oxigênio. Precisamos corrigir $\frac{dP}{dt}=rP$ para que ela conheça esse limite, que chamaremos de $K$.`,
    steps: [
      {
        id: "por-individuo",
        title: "Efeito da lotação",
        kind: "choice",
        prompt: "Conforme o lago enche, o que deve acontecer com o crescimento **de cada peixe**?",
        options: [
          {
            text: "Continua o mesmo.",
            feedback:
              "Foi essa a hipótese do modelo anterior, e ela levou a 220 milhões de peixes.",
          },
          {
            text: "Diminui aos poucos, até zerar com o lago cheio.",
            correct: true,
            feedback: "Sim: menos comida para cada um, menos crescimento.",
          },
          {
            text: "Fica igual e para de repente no limite.",
            feedback: "A comida acaba de uma vez ou vai ficando disputada?",
          },
        ],
        explain:
          "Vamos supor o caso mais simples: o crescimento de cada peixe cai em proporção ao espaço que resta.",
      },
      {
        id: "espaco-livre",
        title: "Fração livre com 25 mil",
        kind: "number",
        prompt: "Com 25 mil peixes, que **fração** do lago ainda está livre? Responda entre 0 e 1.",
        answer: 0.75,
        tolerance: 0.001,
        unit: "do lago",
        mistakes: [
          { value: 0.25, feedback: "0,25 é a fração **ocupada**. E a livre?" },
          { value: 75, feedback: "75 mil é o que falta. Que fração de 100 mil isso representa?" },
        ],
        hints: ["Primeiro ache a fração ocupada. O lago inteiro vale 1."],
        explain: t`Ocupada: $\frac{25}{100}$. Livre: $1-\frac{25}{100}=0{,}75$.`,
      },
      {
        id: "fator",
        title: "O fator de freio",
        kind: "choice",
        prompt:
          "Queremos multiplicar $rP$ por um fator que valha quase 1 com o lago vazio e 0 com o lago cheio. Qual serve?",
        options: [
          {
            text: t`$\frac{P}{K}$`,
            feedback: "Teste: com o lago vazio dá 0 e cheio dá 1. É o contrário do que queremos.",
          },
          {
            text: "$K-P$",
            feedback:
              "Zera com o lago cheio, mas com ele vazio vale 100, e não 1: o começo cresceria 100 vezes mais rápido.",
          },
          {
            text: t`$1-\frac{P}{K}$`,
            correct: true,
            feedback: "Vazio: 1. Cheio: 0. É a fração livre que você calculou.",
          },
          {
            text: t`$1-\frac{K}{P}$`,
            feedback: "Zera em $P=K$, mas com poucos peixes fica muito negativo. Teste $P=10$.",
          },
        ],
        explain: t`O fator é a fração livre: $1-\frac{P}{K}$.`,
        board: t`Freio: $1-\frac{P}{K}$ (fração livre)`,
      },
      {
        id: "logistica",
        title: "A equação logística",
        kind: "equation",
        prompt: "Junte as duas ideias: o crescimento $rP$ e o freio. Escreva a nova equação.",
        type: "ODE_1ST",
        unknown: "P",
        probes: POPULATIONS,
        expected: "r * P * (1 - P / K)",
        values: { r: 0.5, K: 100 },
        start: t`\frac{dP}{dt}=`,
        mistakes: [
          {
            expression: "r * P",
            feedback: "Este ainda é o modelo sem limite. Onde entra o freio?",
          },
          {
            expression: "r * (1 - P / K)",
            feedback: "Falta a população: sem peixes ($P=0$) o lago não pode ganhar peixes.",
          },
          {
            expression: "r * P - (1 - P / K)",
            feedback: "O freio **multiplica** o crescimento; não se subtrai uma fração de peixes.",
          },
        ],
        hints: [
          "O freio diz que parte do crescimento sobra. Para tirar uma parte de algo, multiplicamos.",
        ],
        explain:
          "Você construiu a **equação logística**. Pierre Verhulst a propôs em 1838, com o mesmo tipo de raciocínio.",
        board: t`$\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)$`,
      },
      {
        id: "ritmo-50",
        title: "Ritmo com 50 mil",
        kind: "number",
        prompt: "Use a sua equação: qual é o ritmo quando há 50 mil peixes?",
        answer: 12.5,
        tolerance: 0.01,
        unit: "mil peixes por ano",
        mistakes: [
          { value: 25, feedback: "25 é o crescimento sem freio. Que fração do lago está livre?" },
        ],
        hints: [t`Substitua $r=0{,}5$, $K=100$ e $P=50$.`],
        explain: t`$0{,}5\cdot 50\cdot\left(1-\frac{50}{100}\right)=12{,}5$. Guarde esse número: ele volta na próxima aula.`,
      },
      {
        id: "com-suas-palavras",
        title: "Explicar a equação",
        kind: "open",
        prompt: "Explique para um colega que faltou o que cada parte da equação faz.",
        placeholder: "A parte rP representa… Já (1 − P/K) serve para…",
        explain:
          "$rP$: quanto mais peixes, mais nascimentos. $1-P/K$: quanto mais cheio o lago, menor a parte desse crescimento que se realiza.",
      },
    ],
    synthesis: t`**Equação logística:** $\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)$. Aqui, $r$ é a taxa de crescimento com o ambiente vazio, e $K$, a **capacidade de suporte**. Para $P$ pequeno, o fator é quase 1 e o modelo se comporta como o exponencial.`,
    teacher: {
      goal: "Construir a equação logística como correção do modelo exponencial, e não recebê-la pronta.",
      minutes: 50,
      questions: [
        "Que outros fatores também valeriam 1 no vazio e 0 no cheio? O que mudaria?",
        "O que a equação diz se alguém soltar 120 mil peixes de uma vez?",
      ],
      watch: "Fator K − P: peça sempre o teste nos extremos, lago vazio e lago cheio.",
    },
  },
  {
    number: 3,
    title: "Ler o futuro sem resolver",
    problem:
      "A cooperativa tem pressa e não quer esperar a solução. O que já dá para afirmar sobre o lago só **olhando** para a equação?",
    steps: [
      {
        id: "equilibrios",
        title: "Equilíbrios",
        kind: "choice",
        prompt: t`Em quais quantidades a população **não muda**, ou seja, $\frac{dP}{dt}=0$?`,
        options: [
          { text: "Só em $P=100$", feedback: "Esse é um deles. E um lago sem nenhum peixe?" },
          { text: "Só em $P=0$", feedback: "Esse é um deles. E com o lago cheio?" },
          {
            text: "Em $P=0$ e em $P=100$",
            correct: true,
            feedback: "Um produto é zero quando algum fator é zero.",
          },
          {
            text: "Em $P=50$",
            feedback: "Em 50 o ritmo é 12,5, como você calculou. Está longe de parar.",
          },
        ],
        hints: [t`$rP\left(1-\frac{P}{K}\right)=0$: quando um produto é zero?`],
        explain:
          "Esses valores são os **equilíbrios**: se a população começa exatamente neles, fica neles.",
        board: "Equilíbrios: $P=0$ e $P=K$",
      },
      {
        id: "acima",
        title: "Começar acima de K",
        kind: "choice",
        prompt: "E se a cooperativa soltar 120 mil peixes de uma vez?",
        options: [
          {
            text: "A população continua crescendo.",
            feedback: t`Calcule o sinal do fator: $1-\frac{120}{100}$.`,
          },
          {
            text: "A população cai em direção a 100 mil.",
            correct: true,
            feedback: "O fator fica negativo, e o ritmo também.",
          },
          {
            text: "A população cai até zerar.",
            feedback: "Ela cai, mas o que acontece com o ritmo ao chegar a 100 mil?",
          },
        ],
        explain: t`Com $P>K$, $\frac{dP}{dt}<0$: a população diminui, cada vez mais devagar, rumo a $K$.`,
      },
      {
        id: "estabilidade",
        title: "Estabilidade",
        kind: "choice",
        prompt:
          "Um lago está em um equilíbrio e uma perturbação muda um pouco a quantidade de peixes. Para onde ela vai?",
        options: [
          {
            text: "Volta para o equilíbrio em que estava, seja 0 ou 100.",
            feedback: "Solte poucos peixes em um lago vazio: eles somem ou se multiplicam?",
          },
          {
            text: "Volta para 100, mas se afasta de 0.",
            correct: true,
            feedback: "Por isso $K$ é estável e 0 é instável.",
          },
          {
            text: "Afasta-se dos dois.",
            feedback: "Perto de 100: acima ela cai, abaixo ela sobe. Isso é se afastar?",
          },
        ],
        explain:
          "Entre 0 e $K$ a população sobe; acima de $K$, desce. As setas apontam **para** $K$ e **para longe** de 0.",
        board: "$P=0$ instável, $P=K$ estável",
      },
      {
        id: "mais-rapido",
        title: "Crescimento mais rápido",
        kind: "number",
        prompt:
          "Com quantos peixes o lago cresce **mais rápido**? Teste alguns valores na equação antes de responder.",
        answer: 50,
        tolerance: 0.5,
        unit: "mil peixes",
        mistakes: [
          { value: 100, feedback: "Com 100 o lago está cheio: qual é o ritmo?" },
          { value: 12.5, feedback: "12,5 é o ritmo máximo. Com quantos peixes ele acontece?" },
        ],
        hints: [
          "Calcule o ritmo para 25, 50 e 75.",
          t`$rP\left(1-\frac{P}{K}\right)$ é uma parábola em $P$, com raízes 0 e 100. Onde fica o vértice?`,
        ],
        explain: t`O vértice da parábola fica no meio das raízes: $P=\frac{K}{2}=50$, com ritmo $\frac{rK}{4}=12{,}5$ mil peixes por ano.`,
        board: t`Ritmo máximo em $P=\frac{K}{2}$: $\frac{rK}{4}$`,
      },
      {
        id: "comparar",
        title: "Previsão e modelo",
        kind: "compare",
        source: { lesson: 1, step: "previsao" },
        prompt:
          "Aqui está a sua previsão da primeira aula ao lado do que a equação logística diz. O que você acertou? O que mudaria, e por quê?",
        explain:
          "Nas duas pontas a curva é quase plana, e no meio é íngreme: começo com poucos peixes, meio com ritmo máximo, fim com o lago cheio.",
      },
    ],
    synthesis: t`Sem resolver a equação, a **análise qualitativa** mostrou os equilíbrios (0, instável, e $K$, estável) e o **ponto de inflexão** em $P=K/2$, onde o crescimento passa de acelerado a desacelerado.`,
    teacher: {
      goal: "Interpretar o sinal e o máximo de dP/dt antes de qualquer técnica de solução.",
      minutes: 50,
      questions: [
        "No Estúdio, projete a Linha de Fase: o que as setas contam?",
        "Por que quem pesca se interessa pelo ponto K/2?",
      ],
      watch:
        "Alunos que leem o gráfico de dP/dt por P como se fosse P por t. Pergunte o que há em cada eixo.",
    },
  },
  {
    number: 4,
    title: "Da equação à curva em S",
    problem:
      "Agora a cooperativa quer datas: **em que momento** o lago chega a 50 mil peixes? Para isso precisamos de $P(t)$. Você vai conduzir a solução, uma decisão por vez.",
    steps: [
      {
        id: "separar",
        title: "Separar variáveis",
        kind: "choice",
        prompt: t`Partindo de $\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)$, qual é um bom primeiro passo?`,
        options: [
          {
            text: "Integrar os dois lados em $t$ direto.",
            feedback:
              "O lado direito depende de $P(t)$, que ainda não conhecemos. Não dá para integrar em $t$.",
          },
          {
            text: "Deixar tudo o que tem $P$ de um lado e tudo o que tem $t$ do outro.",
            correct: true,
            feedback: "Isso se chama separar variáveis.",
          },
          {
            text: "Substituir $P$ por 10.",
            feedback: "$P=10$ só vale no instante inicial.",
          },
        ],
        explain: t`Ficamos com $\int\frac{dP}{P\left(1-\frac{P}{K}\right)}=\int r\,dt$, para $P\neq 0$ e $P\neq K$. Esses dois casos são os equilíbrios.`,
        board: t`$\int\frac{dP}{P(1-P/K)}=\int r\,dt$`,
      },
      {
        id: "fracoes",
        title: "Frações parciais",
        kind: "number",
        prompt: t`A fração da esquerda se quebra em duas mais simples: $\frac{1}{P\left(1-\frac{P}{K}\right)}=\frac{1}{P}+\frac{B}{K-P}$. Quanto vale $B$?`,
        answer: 1,
        tolerance: 0.001,
        unit: "",
        mistakes: [
          {
            value: -1,
            feedback: t`Confira o sinal com $K=100$ e $P=50$: o lado esquerdo vale $\frac{1}{25}$.`,
          },
        ],
        hints: [
          t`Multiplique em cima e embaixo por $K$: $\frac{K}{P(K-P)}$.`,
          "Some as duas frações da direita e compare os numeradores.",
        ],
        explain: t`$\frac{1}{P}+\frac{1}{K-P}=\frac{(K-P)+P}{P(K-P)}=\frac{K}{P(K-P)}$, que é a fração original.`,
      },
      {
        id: "integrar",
        title: "Sinal da integral",
        kind: "choice",
        prompt: t`Quanto vale $\int\frac{1}{K-P}\,dP$?`,
        options: [
          {
            text: t`$\ln|K-P|+C$`,
            feedback: "Derive para conferir: pela regra da cadeia aparece um sinal.",
          },
          {
            text: t`$-\ln|K-P|+C$`,
            correct: true,
            feedback: "O sinal vem da regra da cadeia, pois a derivada de $K-P$ é $-1$.",
          },
          {
            text: t`$\frac{1}{(K-P)^2}+C$`,
            feedback: "Isso é a derivada de $1/(K-P)$, não a integral.",
          },
        ],
        hints: ["Derive cada opção e veja qual devolve $1/(K-P)$."],
        explain: t`Juntando tudo: $\ln|P|-\ln|K-P|=rt+C$, isto é, $\ln\left|\frac{K-P}{P}\right|=-rt-C$.`,
        board: t`$\ln\left|\frac{K-P}{P}\right|=-rt-C$`,
      },
      {
        id: "constante",
        title: "Condição inicial",
        kind: "number",
        prompt: t`Aplicando a exponencial, $\frac{K-P}{P}=Ae^{-rt}$. Em $t=0$ havia 10 mil peixes. Quanto vale $A$?`,
        answer: 9,
        tolerance: 0.001,
        unit: "",
        mistakes: [
          { value: 10, feedback: "10 é $P$. Substitua em $(K-P)/P$." },
          { value: 90, feedback: "90 é $K-P$. Falta dividir por $P$." },
        ],
        hints: ["Em $t=0$, $e^{-rt}=1$."],
        explain: t`$A=\frac{100-10}{10}=9$. A condição inicial escolhe **uma** curva entre infinitas.`,
      },
      {
        id: "solucao",
        title: "A solução P(t)",
        kind: "equation",
        prompt: t`Isole $P$ em $\frac{K-P}{P}=9e^{-rt}$ e escreva $P(t)$.`,
        type: "EXPLICIT_FN",
        unknown: "P",
        probes: [0, 1, 5, 10, 12],
        expected: "K / (1 + 9 * exp(-r * t))",
        values: { r: 0.5, K: 100 },
        start: "P(t)=",
        mistakes: [
          {
            expression: "K / (9 * exp(-r * t))",
            feedback: t`Quase: $\frac{K-P}{P}=\frac{K}{P}-1$. O 1 precisa passar para o outro lado.`,
          },
          {
            expression: "K / (1 + 9 * exp(r * t))",
            feedback: "Com esse sinal a população tenderia a zero. Confira o expoente.",
          },
        ],
        hints: [
          t`Escreva $\frac{K-P}{P}$ como $\frac{K}{P}-1$.`,
          t`Você chega a $\frac{K}{P}=1+9e^{-rt}$.`,
        ],
        explain: t`Em geral, $P(t)=\frac{K}{1+Ae^{-rt}}$, com $A=\frac{K-P_0}{P_0}$. Confira: $P(0)=\frac{100}{10}=10$.`,
        board: t`$P(t)=\frac{K}{1+9e^{-rt}}$`,
      },
      {
        id: "quando",
        title: "Quando chega a 50 mil",
        kind: "number",
        prompt:
          "Responda à cooperativa: em quantos anos o lago chega a 50 mil peixes? Use duas casas decimais.",
        answer: Math.log(9) / 0.5,
        tolerance: 0.02,
        unit: "anos",
        mistakes: [{ value: Math.log(9), feedback: t`Você achou $\ln 9$. Falta usar $r=0{,}5$.` }],
        hints: [t`$50=\frac{100}{1+9e^{-0{,}5t}}$ exige $9e^{-0{,}5t}=1$.`],
        explain: t`$t=\frac{\ln 9}{0{,}5}\approx 4{,}39$ anos. É também o instante do crescimento mais rápido.`,
      },
    ],
    synthesis: t`Pela **separação de variáveis**, a solução com $P(0)=P_0>0$ é $P(t)=\frac{K}{1+\frac{K-P_0}{P_0}e^{-rt}}$. Quando $t\to\infty$, $e^{-rt}\to 0$ e $P\to K$, como a análise qualitativa já dizia.`,
    teacher: {
      goal: "Conduzir a solução analítica com o aluno decidindo cada passo.",
      minutes: 100,
      questions: [
        "Onde usamos que P não é 0 nem K? O que acontece nesses casos?",
        "Como conferir a solução sem refazer a conta?",
      ],
      watch: "Sinal em ∫1/(K−P)dP e o 1 perdido ao isolar P. Peça a verificação em t = 0.",
    },
  },
  {
    number: 5,
    title: "O modelo funciona de verdade?",
    problem:
      "Um modelo só merece confiança depois de enfrentar dados. Em 1913, T. Carlson mediu, hora a hora, a quantidade de **levedura** em uma cultura. Será que ela segue a mesma equação dos peixes?",
    steps: [
      {
        id: "olhar-dados",
        title: "Estimar K pelos dados",
        kind: "number",
        prompt:
          "As últimas medidas foram 640,8; 651,1; 655,9; 659,6 e 661,8. Estime a capacidade $K$ dessa cultura.",
        answer: 667,
        tolerance: 14,
        unit: "unidades de biomassa",
        mistakes: [{ value: 640.8, feedback: "Depois de 640,8 a levedura ainda cresceu." }],
        hints: ["Os aumentos estão diminuindo: 10,3; 4,8; 3,7; 2,2. Onde isso vai parar?"],
        explain:
          "A sequência se estabiliza um pouco acima de 662. Algo entre 660 e 675 é uma boa estimativa.",
      },
      {
        id: "ajustar",
        title: "Ajustar r e K",
        kind: "experiment",
        experiment: "fit",
        prompt:
          "Mova $r$ e $K$ até a curva passar pelos pontos. O erro típico (a raiz da média dos quadrados) resume a distância entre a curva e as medidas.",
        goal: "Deixe o erro típico abaixo de 12.",
        hints: [
          "Acerte primeiro o $K$, olhando o final da curva.",
          "Se a curva sobe depois dos pontos, o $r$ está pequeno.",
        ],
        explain: t`O melhor ajuste fica perto de $r=0{,}54$ por hora e $K=665$. Dois números resumem 19 medidas.`,
        board: t`Levedura: $r\approx 0{,}54$, $K\approx 665$`,
      },
      {
        id: "inflexao-dados",
        title: "Inflexão nos dados",
        kind: "choice",
        prompt:
          "Segundo o modelo, o crescimento mais rápido ocorre perto de $K/2\\approx 332$. Os dados concordam?",
        options: [
          {
            text: "Sim: os maiores aumentos por hora acontecem entre 257 e 441.",
            correct: true,
            feedback: "De 257,3 a 350,7 e de 350,7 a 441,0: aumentos de 93,4 e 90,3.",
          },
          {
            text: "Não: o maior aumento é no começo.",
            feedback: "No começo a levedura aumentou 8,7 em uma hora. Compare com o meio.",
          },
          {
            text: "Não dá para saber pelos dados.",
            feedback: "Subtraia medidas seguidas: isso aproxima o ritmo.",
          },
        ],
        explain:
          "Uma previsão que não usamos no ajuste também se confirmou. Isso aumenta a confiança no modelo.",
      },
      {
        id: "limites",
        title: "Limites do modelo",
        kind: "open",
        prompt:
          "O ajuste foi muito bom. Mesmo assim, em que situações você **não** confiaria no modelo logístico? Pense nos peixes, em pessoas ou em celulares vendidos.",
        placeholder: "Eu não confiaria quando…",
        explain:
          "O modelo supõe $r$ e $K$ constantes e nada mais agindo. Estações do ano, doenças, pesca e tecnologia mudam essas condições.",
      },
    ],
    synthesis:
      "**Validar** um modelo é confrontá-lo com dados que ele não conhecia e deixar claras as suas hipóteses. Um bom ajuste não prova que o modelo é verdadeiro, mostra que ele é útil naquelas condições.",
    teacher: {
      goal: "Confrontar o modelo com dados reais e discutir hipóteses e limites.",
      minutes: 50,
      questions: [
        "Dois alunos acharam r e K diferentes com erros parecidos. Quem está certo?",
        "Que dados da nossa cidade poderíamos testar?",
      ],
      watch: "A ideia de que ajuste bom prova o modelo. Diferencie descrever de explicar.",
    },
  },
  {
    number: 6,
    title: "Quanto se pode pescar?",
    problem:
      "Com o lago cheio, a cooperativa quer vender peixes e pergunta: **quantos mil peixes por ano** podemos retirar sem acabar com o lago? É para decisões assim que o modelo serve.",
    steps: [
      {
        id: "novo-termo",
        title: "Incluir a pesca",
        kind: "equation",
        prompt:
          "A pesca retira $h$ mil peixes por ano, todo ano. Altere a equação logística para incluir isso.",
        type: "ODE_1ST",
        unknown: "P",
        probes: POPULATIONS,
        expected: "r * P * (1 - P / K) - h",
        values: { r: 0.5, K: 100, h: 8 },
        start: t`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
        mistakes: [
          {
            expression: "r * P * (1 - P / K) + h",
            feedback: "Com esse sinal a cooperativa estaria **soltando** peixes.",
          },
          {
            expression: "r * P * (1 - P / K) - h * P",
            feedback:
              "Assim a retirada dependeria da quantidade de peixes. A cota combinada é fixa.",
          },
          {
            expression: "r * P * (1 - P / K)",
            feedback: "Falta a pesca. Ela aumenta ou reduz o ritmo?",
          },
        ],
        explain:
          "O ritmo total é o que nasce menos o que se retira. Modelos crescem assim, termo a termo.",
        board: t`$\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)-h$`,
      },
      {
        id: "cota-maxima",
        title: "Achar a cota limite",
        kind: "experiment",
        experiment: "harvest",
        prompt:
          "O lago começa cheio, com 100 mil peixes. Aumente a cota e veja o que acontece ao longo de 100 anos.",
        goal: "Encontre a maior cota com que o lago ainda se mantém e confirme.",
        hints: [
          "Passe do ponto de propósito: o que muda no gráfico?",
          "Lembre o maior ritmo de crescimento que o lago consegue ter.",
        ],
        explain: t`Acima de $h=\frac{rK}{4}=12{,}5$ retira-se mais do que o lago consegue repor no seu melhor momento, e ele colapsa.`,
        board: t`Cota limite: $h_c=\frac{rK}{4}=12{,}5$`,
      },
      {
        id: "novo-equilibrio",
        title: "Equilíbrio com pesca",
        kind: "number",
        prompt: t`Com cota de 8 mil por ano, os equilíbrios resolvem $0{,}5P\left(1-\frac{P}{100}\right)=8$. Qual é o maior deles?`,
        answer: 80,
        tolerance: 0.5,
        unit: "mil peixes",
        mistakes: [{ value: 20, feedback: "20 também é equilíbrio, mas a pergunta é pelo maior." }],
        hints: [t`Multiplique por 200: $P^2-100P+1600=0$.`],
        explain:
          "As raízes são 20 e 80. A partir do lago cheio, a população desce e se acomoda em 80, que é estável.",
      },
      {
        id: "ponto-sem-volta",
        title: "O limiar de 20 mil",
        kind: "choice",
        prompt:
          "Ainda com cota de 8 mil, uma seca reduz o lago a 15 mil peixes, e a pesca continua. O que acontece?",
        options: [
          {
            text: "O lago se recupera e volta a 80 mil.",
            feedback: t`Calcule o ritmo em 15: $0{,}5\cdot 15\cdot 0{,}85-8$.`,
          },
          {
            text: "O lago se esgota.",
            correct: true,
            feedback: "Em 15 o ritmo é cerca de −1,6: nasce menos do que se pesca.",
          },
          { text: "Fica em 15 mil.", feedback: "Só ficaria se o ritmo ali fosse zero." },
        ],
        explain:
          "20 é um equilíbrio **instável**, um ponto sem volta. Abaixo dele, a mesma cota que era segura esgota o lago.",
      },
      {
        id: "recomendar",
        title: "Recomendação",
        kind: "open",
        prompt:
          "Que cota você recomendaria à cooperativa? Justifique com o modelo e com o que ele **não** considera.",
        placeholder: "Recomendo uma cota de… porque…",
        explain:
          "12,5 é o limite teórico, sem folga: qualquer imprevisto derruba o lago. Recomendações reais ficam abaixo e acompanham a população ano a ano.",
      },
    ],
    synthesis: t`Com retirada constante, os equilíbrios resolvem $rP\left(1-\frac{P}{K}\right)=h$. Para $h<\frac{rK}{4}$ há dois; em $h=\frac{rK}{4}$ eles se juntam; acima, não há nenhum. Essa mudança brusca é uma **bifurcação**.`,
    teacher: {
      goal: "Usar o modelo para decidir, e perceber que limite matemático não é recomendação.",
      minutes: 50,
      questions: [
        "Compare as recomendações da turma: quem deixou margem, e quanto?",
        "O que muda se a cota for uma porcentagem dos peixes, e não um número fixo?",
      ],
      watch: "Tratar 12,5 como a melhor cota. Volte ao caso da seca.",
    },
  },
  {
    number: 7,
    title: "Quando a fórmula não vem",
    problem:
      "Nem toda equação diferencial tem solução em fórmula. O computador resolve assim: parte do presente e avança em **pequenos passos**. Você vai fazer isso à mão uma vez e depois ver quando dá errado.",
    steps: [
      {
        id: "um-passo",
        title: "Um passo de Euler",
        kind: "number",
        prompt: t`Com 10 mil peixes, o ritmo é $0{,}5\cdot 10\cdot 0{,}9=4{,}5$. Supondo esse ritmo constante por **1 ano**, quantos peixes haverá?`,
        answer: 14.5,
        tolerance: 0.01,
        unit: "mil peixes",
        mistakes: [{ value: 4.5, feedback: "4,5 é o aumento. Some ao que já havia." }],
        explain: t`$P_1=P_0+\Delta t\cdot\frac{dP}{dt}=10+1\cdot 4{,}5=14{,}5$. Este é o **método de Euler**.`,
        board: t`Euler: $P_{n+1}=P_n+\Delta t\,f(P_n)$`,
      },
      {
        id: "erro",
        title: "Por que Euler erra",
        kind: "choice",
        prompt: "O valor exato depois de 1 ano é 15,48 mil. Por que Euler ficou abaixo?",
        options: [
          {
            text: "Porque durante o ano o ritmo aumentou, e usamos só o do início.",
            correct: true,
            feedback: "Com mais peixes, o ritmo já é maior antes de o ano terminar.",
          },
          {
            text: "Por erro de arredondamento.",
            feedback: "As contas foram exatas. O que supusemos constante?",
          },
          {
            text: "Porque a equação está errada.",
            feedback: "A equação é a mesma nos dois casos.",
          },
        ],
        hints: ["Qual é o ritmo com 14,5 mil peixes?"],
        explain:
          "Passos menores atualizam o ritmo mais vezes e erram menos: em Euler, metade do passo dá cerca de metade do erro.",
      },
      {
        id: "passo",
        title: "Passo grande demais",
        kind: "experiment",
        experiment: "euler",
        prompt: t`Compare Euler com a solução exata e mude o tamanho do passo $\Delta t$.`,
        goal: "Aumente o passo até Euler passar a oscilar em torno de 100 mil sem se acomodar.",
        hints: ["Procure acima de 4 anos."],
        explain: t`Com $r\,\Delta t>2$, isto é, $\Delta t>4$, Euler ultrapassa $K$ e volta sem parar. A oscilação é do **método**, não dos peixes.`,
        board: t`Cuidado: $\Delta t>\frac{2}{r}$ oscila`,
      },
      {
        id: "desconfiar",
        title: "Confiar no computador?",
        kind: "open",
        prompt:
          "Um colega mostra um gráfico em que a população oscila e diz que descobriu um fenômeno. O que você perguntaria a ele?",
        placeholder: "Eu perguntaria…",
        explain:
          "Boas perguntas: qual foi o passo? O que acontece com metade dele? Há solução exata ou outro método, como o RK4, para comparar?",
      },
    ],
    synthesis: t`**Método de Euler:** $P_{n+1}=P_n+\Delta t\,f(P_n)$. O erro diminui com o passo. O **RK4** combina quatro ritmos por passo e erra muito menos. No Estúdio você compara os dois com a solução exata.`,
    teacher: {
      goal: "Entender o método numérico como repetição de uma ideia simples e desconfiar do gráfico pronto.",
      minutes: 50,
      questions: [
        "Compare no Estúdio Euler e RK4 com o mesmo passo. Quanto cai o erro?",
        "Como saber se um gráfico está certo quando não há fórmula?",
      ],
      watch: "Tomar a oscilação numérica por comportamento real.",
    },
  },
  {
    number: 8,
    title: "O seu problema",
    problem:
      "Você já construiu, resolveu, testou e usou um modelo logístico. Falta o passo mais importante: encontrar **o seu próprio problema**.",
    steps: [
      {
        id: "reconhecer",
        title: "Reconhecer situações",
        kind: "choice",
        prompt: "Em qual destas situações a equação logística é a melhor **primeira** hipótese?",
        options: [
          {
            text: "O dinheiro em uma aplicação com juros fixos.",
            feedback: "Cresce em proporção ao que há, mas o que o limitaria?",
          },
          {
            text: "O café quente esfriando na mesa.",
            feedback:
              "Há um limite, a temperatura da sala, mas o ritmo é máximo no início, e não no meio.",
          },
          {
            text: "Um boato se espalhando em uma escola de 800 alunos.",
            correct: true,
            feedback:
              "Quanto mais gente sabe, mais gente conta, até faltar quem não saiba. Aqui, $K=800$.",
          },
        ],
        explain:
          "Procure duas marcas: crescimento que se alimenta de si mesmo e um limite que freia aos poucos.",
      },
      {
        id: "formular",
        title: "Formular o problema",
        kind: "open",
        prompt:
          "Escolha uma situação sua e escreva o problema: o que é $P$, em que unidade, quem faz o papel de $K$ e o que você quer descobrir.",
        placeholder: "Situação: …\nP é… medido em…\nK é…\nQuero descobrir…",
        explain:
          "Um bom problema tem uma pergunta que o modelo pode responder e hipóteses que você consegue defender.",
      },
      {
        id: "planejar",
        title: "Hipóteses e valores",
        kind: "open",
        prompt:
          "Que valores você usaria para $r$, $K$ e $P_0$? De onde eles vêm, e o que você está ignorando?",
        placeholder: "K = … porque…\nr = … porque…\nEstou ignorando…",
        explain:
          "Agora leve o problema ao Estúdio: ajuste os parâmetros, escreva a resolução e publique no mural para a turma discutir.",
      },
    ],
    synthesis:
      "Modelar é um ciclo: situação, hipóteses, equação, solução, comparação com a realidade e de volta às hipóteses. A equação logística é uma parada desse caminho, não o fim.",
    teacher: {
      goal: "Fechar o ciclo com o aluno formulando e defendendo um problema próprio.",
      minutes: 100,
      questions: [
        "Troque os problemas entre os grupos: as hipóteses convencem quem não as escreveu?",
        "Que situação da turma a logística não descreve? O que faltaria?",
      ],
      watch: "Problemas sem limite claro ou sem unidade. Peça que digam o que K significa.",
    },
  },
];

export const LOGISTIC: LessonPath = {
  id: "logistica",
  name: "Equação logística",
  title: "Do problema à equação logística",
  invitation:
    "Um lago, 10 mil peixes e uma pergunta. A cada aula você prevê, testa e corrige as suas ideias.",
  overview:
    "Oito aulas em que a turma constrói a equação a partir de um problema. Você abre uma de cada vez e acompanha como cada um está pensando.",
  prediction: {
    tMax: 20,
    yMin: 0,
    yMax: 150,
    xLabel: "anos",
    yLabel: "mil peixes",
    shapes: [
      { id: "reta", label: "Cresce sempre no mesmo ritmo", f: (time) => 10 + 5 * time },
      {
        id: "acelera",
        label: "Cresce cada vez mais rápido",
        f: (time) => 10 * Math.exp(0.135 * time),
      },
      {
        id: "desacelera",
        label: "Cresce rápido e vai desacelerando",
        f: (time) => 100 - 90 * Math.exp(-time / 4),
      },
      { id: "s", label: "Começa devagar, acelera e depois para", f: lakeSolution },
      { id: "oscila", label: "Sobe e desce", f: (time) => 60 - 50 * Math.cos(time / 1.6) },
      {
        id: "cai",
        label: "Cresce e depois diminui",
        f: (time) => 10 + 90 * Math.exp(-((time - 9) ** 2) / 18),
      },
    ],
    model: { label: "Modelo logístico", f: lakeSolution },
  },
  lessons: LESSONS,
};
