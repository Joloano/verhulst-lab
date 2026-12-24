import type { Lesson, LessonPath } from "../types";

const t = String.raw;

/**
 * Césio-137: 100 partes em 1987 e t em anos. A meia-vida, de cerca de 30 anos, dá k = 0,023.
 * Os rejeitos do acidente de Goiânia ficam em Abadia de Goiás: https://www.gov.br/cnen/pt-br/crcn-co
 */
export const CESIUM = { k: 0.023, N0: 100 } as const;
export const cesiumLeft = (years: number) => CESIUM.N0 * Math.exp(-CESIUM.k * years);

/** Carbono-14, com t em mil anos. */
export const CARBON = { halfLife: 5.73, k: Math.LN2 / 5.73 } as const;
/** Idade, em mil anos, do que ainda tem esta fração do carbono-14 de um ser vivo. */
export const carbonAge = (fraction: number) => -Math.log(fraction) / CARBON.k;

/**
 * Fração de carbono-14 no carvão da terceira aula. A idade que ela dá, de uns 4 mil anos, é a de
 * sambaquis datados em Santa Catarina: https://agencia.fapesp.br/29235
 */
export const CHARCOAL = 0.62;

const LESSONS: readonly Lesson[] = [
  {
    number: 1,
    title: "Quanto césio ainda resta?",
    problem: t`Em setembro de 1987, em Goiânia, uma cápsula com **césio-137** foi tirada de uma clínica abandonada e aberta. O que se recolheu do acidente está guardado em Abadia de Goiás. O césio se transforma sozinho em outro elemento: some, por ano, **2,3% do que resta**. Quando vai acabar?`,
    steps: [
      {
        id: "previsao",
        title: "Previsão inicial",
        kind: "sketch",
        comparedIn: 2,
        prompt:
          "Chame de 100 o césio que havia em 1987. Antes de qualquer conta: como você imagina o que resta ao longo de 150 anos? Desenhe. Não existe resposta errada aqui, e você vai voltar a este desenho.",
        explain:
          "O desenho guarda a sua primeira ideia sobre **como** o césio some. É ela que vamos testar.",
      },
      {
        id: "dados",
        title: "Cem dados",
        kind: "experiment",
        experiment: "dice",
        prompt:
          "Um átomo de césio não envelhece: a chance de ele se transformar no próximo ano é a mesma, tenha ele um dia ou cem anos. Com um dado é igual. Lance 100 dados: cada **6** é um átomo que se transformou, e esse dado sai do jogo.",
        goal: "Lance os que restam até haver menos de 20. Repare em quantos saem a cada vez.",
        explain: t`Ninguém sabe **qual** dado vai sair, mas sai sempre perto de $\frac{1}{6}$ dos que restam. Por isso saem muitos no começo e poucos no fim.`,
        board: "A cada vez, some uma **fração** do que resta",
      },
      {
        id: "ritmo-100",
        title: "Ritmo com 100 partes",
        kind: "number",
        prompt: "De volta ao césio: com 100 partes, em que ritmo ele some?",
        answer: 2.3,
        tolerance: 0.01,
        unit: "partes por ano",
        mistakes: [
          { value: 97.7, feedback: "97,7 é o que **resta** depois de um ano. E o que sumiu?" },
          { value: 0.023, feedback: "0,023 é a fração que some. E em 100 partes?" },
          { value: 23, feedback: "23 seriam 23%. São 2,3%." },
        ],
        explain: t`2,3% de 100: $0{,}023\cdot 100=2{,}3$ partes por ano.`,
      },
      {
        id: "ritmo-50",
        title: "Ritmo com 50 partes",
        kind: "number",
        prompt: "Décadas depois, restam 50 partes. Qual é o ritmo agora?",
        answer: 1.15,
        tolerance: 0.005,
        unit: "partes por ano",
        mistakes: [
          {
            value: 2.3,
            feedback: "Esse era o ritmo com 100 partes. Os 2,3% são do que **resta**.",
          },
          { value: 4.6, feedback: "Com menos césio, some mais ou menos por ano?" },
        ],
        explain: t`$0{,}023\cdot 50=1{,}15$. Com metade do césio, metade do ritmo.`,
      },
      {
        id: "equacao",
        title: "A equação do decaimento",
        kind: "equation",
        prompt: t`Escreva a regra para **qualquer** quantidade $N$. Use $k$ no lugar de 0,023.`,
        type: "ODE_1ST",
        unknown: "N",
        probes: [0, 10, 50, 100],
        expected: "-k * N",
        values: { k: CESIUM.k },
        start: t`\frac{dN}{dt}=`,
        mistakes: [
          { expression: "k * N", feedback: "Com esse sinal, haveria cada vez **mais** césio." },
          {
            expression: "-k",
            feedback: "Assim sumiria o mesmo tanto por ano com 100 partes ou com 1.",
          },
          {
            expression: "N - k * N",
            feedback: "$N-kN$ é o que **resta** depois de um ano. A pergunta é sobre o ritmo.",
          },
        ],
        hints: [
          "Que conta você fez com 0,023 e 100? E com 0,023 e 50?",
          t`Se $N$ aumentasse, $\frac{dN}{dt}$ seria positivo.`,
        ],
        explain: t`É uma **equação diferencial**: ela não diz quanto vale $N$, e sim como $N$ muda a partir do que $N$ é. O sinal de menos diz que $N$ diminui.`,
        board: t`$\frac{dN}{dt}=-kN$, com $k=0{,}023$`,
      },
      {
        id: "quando-acaba",
        title: "Quando acaba?",
        kind: "choice",
        prompt: "Segundo essa regra, quando o césio acaba?",
        options: [
          {
            text: t`Em uns 43 anos, pois $100\div 2{,}3\approx 43$.`,
            feedback: "Essa conta supõe que sumam 2,3 partes **todo** ano. E quando restarem 50?",
          },
          {
            text: "Nunca por completo: quanto menos resta, mais devagar some.",
            correct: true,
            feedback: "O ritmo só é zero com $N=0$, e a curva se aproxima disso sem chegar.",
          },
          {
            text: "Quando restar menos de 2,3 partes.",
            feedback: "Com 2 partes, somem 2,3% de 2. Fica alguma coisa?",
          },
        ],
        explain:
          "“Quando acaba?” não tem resposta. A pergunta que tem é: **quando restará pouco o bastante?** É a da próxima aula.",
        board: "$N$ se aproxima de 0 sem chegar",
      },
      {
        id: "explicar",
        title: "Explicar a um vizinho",
        kind: "open",
        prompt:
          "Quem mora perto do depósito pergunta: “Se some um pouco todo ano, por que demora tanto?” Responda com as suas palavras.",
        placeholder: "Some uma parte do que resta, então…",
        explain:
          "O ponto central: a cada ano some menos que no anterior, porque há menos para sumir.",
      },
    ],
    synthesis: t`Quando some, por unidade de tempo, uma fração fixa do que resta, temos $\frac{dN}{dt}=-kN$. A constante $k$ é a chance de um átomo se transformar por unidade de tempo: não depende de quantos há nem da idade deles. Com poucos átomos, como com poucos dados, o acaso aparece; com muitos, a regra é precisa.`,
    teacher: {
      goal: "Chegar à equação do decaimento a partir da ideia de chance constante, separando fração de quantidade.",
      minutes: 50,
      questions: [
        "Em Como a turma está pensando, veja os lançamentos de todos juntos: o que acontece com as diferenças entre os alunos na média?",
        "O que mudaria na equação se os dados tivessem dez faces?",
      ],
      watch: "A ideia de que some a mesma quantidade por ano. Volte às 50 partes.",
    },
  },
  {
    number: 2,
    title: "O que é meia-vida?",
    problem: t`Os técnicos não falam em $k$. Dizem que a **meia-vida** do césio-137 é de 30 anos. De onde sai esse número, e quanto césio ainda haverá 300 anos depois do acidente? Para responder, precisamos de $N(t)$.`,
    steps: [
      {
        id: "separar",
        title: "Separar variáveis",
        kind: "choice",
        prompt: t`Partindo de $\frac{dN}{dt}=-kN$, qual é um bom primeiro passo?`,
        options: [
          {
            text: "Integrar os dois lados em $t$ direto.",
            feedback: "O lado direito depende de $N(t)$, que ainda não conhecemos.",
          },
          {
            text: t`Escrever $\frac{dN}{N}=-k\,dt$.`,
            correct: true,
            feedback: "Tudo o que tem $N$ fica de um lado, e $t$, do outro.",
          },
          {
            text: "Trocar $N$ por 100.",
            feedback: "$N=100$ só vale em 1987.",
          },
        ],
        explain: t`Isso se chama **separar variáveis**. Integrando os dois lados, $\ln N=-kt+C$.`,
        board: t`$\ln N=-kt+C$`,
      },
      {
        id: "constante",
        title: "Condição inicial",
        kind: "number",
        prompt: t`Aplicando a exponencial, $N=Ae^{-kt}$. Em 1987, com $t=0$, havia 100 partes. Quanto vale $A$?`,
        answer: 100,
        tolerance: 0.001,
        unit: "",
        mistakes: [
          { value: Math.log(100), feedback: t`Esse é o $C$, que vale $\ln 100$. E $A=e^{C}$?` },
          { value: 1, feedback: t`1 é o valor de $e^{-kt}$ em $t=0$. E o de $N$?` },
        ],
        hints: [t`Em $t=0$, $e^{-kt}=1$.`],
        explain: t`Em $t=0$ sobra $N=A$: a constante é a quantidade do começo.`,
      },
      {
        id: "solucao",
        title: "A solução N(t)",
        kind: "equation",
        prompt: "Escreva $N(t)$ para o césio, usando $k$.",
        type: "EXPLICIT_FN",
        unknown: "N",
        probes: [0, 10, 30, 60, 120],
        expected: "100 * exp(-k * t)",
        values: { k: CESIUM.k, N_0: CESIUM.N0 },
        start: "N(t)=",
        mistakes: [
          { expression: "100 * exp(k * t)", feedback: "Com esse sinal, o césio aumentaria." },
          { expression: "exp(-k * t)", feedback: "Em $t=0$ isso dá 1, e começamos com 100." },
          {
            expression: "100 - k * t",
            feedback: "Essa função cai sempre no mesmo ritmo. É o que a equação diz?",
          },
          {
            expression: "100 * (1 - k)^t",
            feedback: "Quase: essa conta desconta uma vez por ano, e o césio some a cada instante.",
          },
        ],
        hints: ["Junte o $A$ que você achou com a exponencial da etapa anterior."],
        explain: t`Confira derivando: $\frac{dN}{dt}=-k\cdot 100e^{-kt}=-kN$. E $N(0)=100$.`,
        board: t`$N(t)=100e^{-kt}$`,
      },
      {
        id: "meia-vida",
        title: "Tempo até a metade",
        kind: "number",
        prompt: t`Em quantos anos resta a metade? Use $k=0{,}023$.`,
        answer: Math.LN2 / CESIUM.k,
        tolerance: 0.3,
        unit: "anos",
        mistakes: [
          {
            value: 50 / 2.3,
            feedback: "Essa conta mantém o ritmo do primeiro ano, de 2,3 partes, o tempo todo.",
          },
          { value: Math.LN2, feedback: t`Esse é $\ln 2$. Falta usar o $k$.` },
        ],
        hints: [
          t`$50=100e^{-kt}$. O que tira o $t$ do expoente?`,
          t`$\ln\frac{1}{2}=-kt$, e $\ln\frac{1}{2}=-\ln 2$.`,
        ],
        explain: t`$T=\frac{\ln 2}{k}\approx 30$ anos. O 100 sumiu da conta: a meia-vida é a mesma para qualquer quantidade.`,
        board: t`Meia-vida: $T=\frac{\ln 2}{k}\approx 30$ anos`,
      },
      {
        id: "duas-meias-vidas",
        title: "Depois de duas meias-vidas",
        kind: "choice",
        prompt: "Passadas **duas** meias-vidas, 60 anos, quanto resta?",
        options: [
          {
            text: "Nada: metade sumiu em cada uma.",
            feedback: "Na segunda, some metade **de quê**?",
          },
          { text: "Um quarto.", correct: true, feedback: "Metade da metade." },
          {
            text: "Metade: a meia-vida já passou.",
            feedback: "Depois de 30 anos resta metade. E nos 30 seguintes, não some nada?",
          },
        ],
        explain: t`A cada $T$ anos, o que resta cai à metade. Depois de $n$ meias-vidas, sobra $\left(\frac{1}{2}\right)^n$ do começo.`,
      },
      {
        id: "comparar",
        title: "Previsão e modelo",
        kind: "compare",
        source: { lesson: 1, step: "previsao" },
        prompt:
          "Aqui está a sua previsão da primeira aula ao lado do modelo. Em que elas diferem? Que ideia sobre o césio estava por trás do seu desenho?",
        explain:
          "O modelo cai mais depressa no começo, quando há mais césio, e se achata sem tocar o zero. De 30 em 30 anos, cai à metade.",
      },
      {
        id: "trezentos-anos",
        title: "Depois de 300 anos",
        kind: "number",
        prompt: "Que **porcentagem** do césio de 1987 ainda haverá 300 anos depois?",
        answer: 0.1,
        tolerance: 0.011,
        unit: "%",
        mistakes: [
          { value: 0.001, feedback: "Essa é a fração. A pergunta é pela porcentagem." },
          { value: 1 / 1024, feedback: "Essa é a fração. A pergunta é pela porcentagem." },
          { value: 0, feedback: "Quase zero, mas quanto? Use as meias-vidas." },
          { value: 10, feedback: "10 é o número de meias-vidas. Quanto resta depois delas?" },
        ],
        hints: [
          "Quantas meias-vidas de 30 anos cabem em 300 anos?",
          t`$\left(\frac{1}{2}\right)^{10}=\frac{1}{1024}$`,
        ],
        explain: t`São 10 meias-vidas, e resta $\frac{1}{1024}$: cerca de 0,1%. Não acabou, mas é mil vezes menos.`,
      },
    ],
    synthesis: t`A solução de $\frac{dN}{dt}=-kN$ com $N(0)=N_0$ é $N(t)=N_0e^{-kt}$. A **meia-vida**, $T=\frac{\ln 2}{k}$, é uma marca do elemento e não depende de quanto há. Com ela, a mesma função se escreve $N(t)=N_0\left(\frac{1}{2}\right)^{t/T}$.`,
    teacher: {
      goal: "Resolver por separação de variáveis e dar sentido à meia-vida, uma marca do elemento.",
      minutes: 100,
      questions: [
        "Em que ponto da conta o 100 desapareceu? O que isso diz sobre a meia-vida?",
        "Um elemento com o dobro do k tem meia-vida maior ou menor?",
      ],
      watch: "Meia-vida entendida como metade do tempo até acabar. Peça o que resta em 60 anos.",
    },
  },
  {
    number: 3,
    title: "Que idade tem este carvão?",
    problem: t`No litoral do Brasil há **sambaquis**, montes de conchas erguidos há milhares de anos. Suponha que, em um deles, o carvão de uma fogueira tenha **62%** do carbono-14 de uma árvore viva. A árvore repunha o carbono-14 enquanto vivia. Cortada, ele só diminui, com meia-vida de **5.730 anos**. Quando a fogueira foi acesa?`,
    steps: [
      {
        id: "estimar",
        title: "Estimar antes da conta",
        kind: "choice",
        prompt: "Sem fazer conta: em que faixa está a idade do carvão?",
        options: [
          {
            text: "Menos de 5.730 anos.",
            correct: true,
            feedback: "Resta mais da metade: a primeira meia-vida ainda não passou.",
          },
          {
            text: "Entre 5.730 e 11.460 anos.",
            feedback: "Depois de uma meia-vida, resta metade ou menos. E aqui?",
          },
          {
            text: "Mais de 11.460 anos.",
            feedback: "São mais de duas meias-vidas. Quanto restaria?",
          },
        ],
        explain:
          "Estimar antes protege de um erro de conta: a resposta precisa ficar abaixo de 5,73 mil anos.",
        board: "Estimativa: menos de 5.730 anos",
      },
      {
        id: "k-carbono",
        title: "O k do carbono-14",
        kind: "number",
        prompt: t`Quanto vale $k$ para o carbono-14, com o tempo em **mil anos**? Use três casas decimais.`,
        answer: CARBON.k,
        tolerance: 0.001,
        unit: "por mil anos",
        mistakes: [
          {
            value: 1 / CARBON.halfLife,
            feedback: "Esse é o inverso da meia-vida. Onde entra a **metade**?",
          },
          {
            value: CARBON.halfLife * Math.LN2,
            feedback: "Uma meia-vida longa pede um $k$ pequeno. Quem divide quem?",
          },
          {
            value: CARBON.k / 1000,
            feedback: "Esse é o valor por **ano**. A pergunta é por mil anos.",
          },
        ],
        hints: [t`Na aula anterior, $T=\frac{\ln 2}{k}$.`],
        explain: t`$k=\frac{\ln 2}{5{,}73}\approx 0{,}121$ por mil anos.`,
        board: t`$k=\frac{\ln 2}{5{,}73}\approx 0{,}121$`,
      },
      {
        id: "idade",
        title: "A idade",
        kind: "number",
        prompt: "Quantos **mil anos** tem a fogueira?",
        answer: carbonAge(CHARCOAL),
        tolerance: 0.06,
        unit: "mil anos",
        mistakes: [
          {
            value: (CARBON.halfLife * (1 - CHARCOAL)) / 0.5,
            feedback:
              "Uma regra de três supõe que some sempre a mesma quantidade por ano. É assim que o carbono-14 some?",
          },
          {
            value: CARBON.halfLife * CHARCOAL,
            feedback: "62% é a fração do carbono que resta, e não a fração de uma meia-vida.",
          },
          {
            value: (1 - CHARCOAL) / CARBON.k,
            feedback: "Essa conta mantém o ritmo do começo o tempo todo.",
          },
        ],
        hints: [t`$0{,}62=e^{-kt}$.`, "O logaritmo tira o $t$ do expoente."],
        explain: t`$t=-\frac{\ln 0{,}62}{k}\approx 3{,}95$ mil anos: menos de uma meia-vida, como você estimou.`,
        board: t`$t=-\frac{\ln 0{,}62}{k}\approx 3{,}95$ mil anos`,
      },
      {
        id: "margem",
        title: "A margem de erro",
        kind: "number",
        prompt:
          "Nenhuma medida é exata. Se o carvão tivesse 61%, e não 62%, a idade aumentaria em quantos **anos**?",
        answer: (carbonAge(CHARCOAL - 0.01) - carbonAge(CHARCOAL)) * 1000,
        tolerance: 12,
        unit: "anos",
        mistakes: [
          {
            value: carbonAge(CHARCOAL - 0.01),
            feedback: "Essa é a idade com 61%, em mil anos. E a **diferença**?",
          },
          {
            value: carbonAge(CHARCOAL - 0.01) - carbonAge(CHARCOAL),
            feedback: "A diferença está em mil anos. A pergunta é em anos.",
          },
        ],
        hints: ["Refaça a conta da idade com 0,61."],
        explain:
          "Um ponto no laboratório vale mais de 130 anos na data. Por isso, uma datação séria vem com margem: cerca de 3.950 anos, 130 para mais ou para menos.",
      },
      {
        id: "dinossauro",
        title: "Datar um dinossauro",
        kind: "choice",
        prompt: "Dá para datar assim um dinossauro, de 66 milhões de anos?",
        options: [
          {
            text: "Sim, só muda o tempo na conta.",
            feedback: "São mais de 11 mil meias-vidas. O que restaria para medir?",
          },
          {
            text: "Não: não resta carbono-14 para medir.",
            correct: true,
            feedback: "Bem antes disso, o que resta já se confunde com a contaminação.",
          },
          {
            text: "Não: depois de um tempo, o carbono-14 para de se transformar.",
            feedback: "A chance de cada átomo não muda com o tempo. O que muda é quantos restam.",
          },
        ],
        explain: t`Em 50 mil anos já resta só 0,24% do carbono-14. Rochas antigas são datadas com urânio, cuja meia-vida é de bilhões de anos.`,
        board: "Bom relógio: meia-vida parecida com a idade",
      },
      {
        id: "seu-problema",
        title: "O seu problema",
        kind: "open",
        prompt:
          "O que mais some em proporção ao que resta? Pense em um remédio no sangue, na espuma de uma bebida ou na diferença de temperatura entre o café e a sala. Escreva o problema: o que é $N$, em que unidade, como você mediria o $k$ e o que quer descobrir.",
        placeholder: "Situação: …\nN é… medido em…\nPara achar k, eu mediria…\nQuero descobrir…",
        explain:
          "Leve o problema ao Estúdio: escolha o modelo Decaimento radioativo, ponha os seus valores e publique no mural.",
      },
    ],
    synthesis: t`**Datar** é usar a equação ao contrário: conhecidos $k$ e a fração que resta, a incógnita é o tempo, $t=\frac{1}{k}\ln\frac{N_0}{N}$. A resposta vale tanto quanto a medida e a hipótese de que nada entrou na amostra nem saiu dela.`,
    teacher: {
      goal: "Usar o modelo no sentido inverso, com uma estimativa antes da conta e uma margem depois.",
      minutes: 50,
      questions: [
        "Raízes novas contaminaram o carvão. A idade calculada fica maior ou menor que a verdadeira?",
        "Por que duas amostras da mesma fogueira podem dar idades diferentes?",
      ],
      watch: "Regra de três com a meia-vida. Compare com a estimativa do começo da aula.",
    },
  },
];

export const DECAY: LessonPath = {
  id: "decaimento",
  name: "Decaimento",
  title: "Do que resta à idade das coisas",
  invitation:
    "O césio guardado em Goiás e o carvão de uma fogueira antiga. Em três aulas, você descobre quanto resta de algo que some sozinho e usa isso como relógio.",
  overview:
    "Três aulas sobre decaimento radioativo. A turma chega à equação com um jogo de dados, resolve por separação de variáveis e data um achado arqueológico. Não depende das aulas da equação logística.",
  prediction: {
    tMax: 150,
    yMin: 0,
    yMax: 120,
    xLabel: "anos depois de 1987",
    yLabel: "césio (100 em 1987)",
    shapes: [
      {
        id: "reta",
        label: "Cai no mesmo ritmo até acabar",
        f: (years) => Math.max(0, 100 - years),
      },
      { id: "desacelera", label: "Cai rápido e vai desacelerando", f: cesiumLeft },
      {
        id: "despenca",
        label: "Quase não muda e depois despenca",
        f: (years) => 100 / (1 + Math.exp((years - 100) / 7)),
      },
      {
        id: "acelera",
        label: "Cai cada vez mais rápido",
        f: (years) => Math.max(0, 100 * (1 - (years / 130) ** 2)),
      },
      {
        id: "para",
        label: "Cai até certo ponto e para",
        f: (years) => 40 + 60 * Math.exp(-years / 15),
      },
    ],
    model: { label: "Modelo do decaimento", f: cesiumLeft },
  },
  lessons: LESSONS,
};
