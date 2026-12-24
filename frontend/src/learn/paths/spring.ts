import { type LinearMotion, solveLinear } from "../../engine/secondOrder";
import type { Lesson, LessonPath } from "../types";

const t = String.raw;

/**
 * O aparelho da Estação Espacial que mede a massa pelo vaivém de uma mola, com números de exemplo:
 * https://www.space.com/space-exploration/human-spaceflight/how-do-astronauts-weigh-themselves-in-space
 */
export const DEVICE = { k: 600, mass: 75, pull: 0.1 } as const;
/** Uma roda de carro, com a mola e a massa que ela sustenta. */
export const WHEEL = { k: 30_000, mass: 300 } as const;
/** Uma roda de caminhão. */
export const TRUCK = { k: 120_000, mass: 1200 } as const;

/** Vaivém de quem é solto do repouso, com a solução exata; a posição sai na unidade da partida. */
export function motionOf(
  { k, mass }: { k: number; mass: number },
  start: number,
  damping = 0,
): LinearMotion {
  const motion = solveLinear((_t, x, v = 0) => (-k * x - damping * v) / mass, start, 0);
  if (!motion) throw new RangeError("a mola precisa de rigidez e massa positivas");
  return motion;
}

export const periodOf = ({ k, mass }: { k: number; mass: number }) =>
  2 * Math.PI * Math.sqrt(mass / k);
export const massOf = (k: number, period: number) => k * (period / (2 * Math.PI)) ** 2;
export const criticalDamping = ({ k, mass }: { k: number; mass: number }) =>
  2 * Math.sqrt(k * mass);

/** O tempo que o cronômetro marca na segunda aula. */
export const PERIOD = 2.22;

const swing = motionOf(DEVICE, 10).solution;

const LESSONS: readonly Lesson[] = [
  {
    number: 1,
    title: "Como pesar quem flutua?",
    problem: t`Na Estação Espacial, uma balança comum marca zero: ela flutua junto com quem sobe nela. Mesmo assim, a tripulação controla a própria massa. A pessoa se prende a um aparelho com uma **mola**, que é puxado e solto, e um relógio mede o vaivém. Como um **tempo** pode revelar uma **massa**?`,
    steps: [
      {
        id: "previsao",
        title: "Previsão inicial",
        kind: "sketch",
        comparedIn: 2,
        prompt:
          "O aparelho é puxado 10 cm e solto. Zero é a posição de descanso da mola. Como você imagina a posição nos 6 segundos seguintes? Desenhe. Não existe resposta errada aqui, e você vai voltar a este desenho.",
        explain:
          "Repare se o seu desenho passa do zero, e com que velocidade. É o que vamos discutir.",
      },
      {
        id: "forca",
        title: "Força da mola",
        kind: "number",
        prompt:
          "A mola faz 600 newtons de força para cada **metro** de distância do descanso. A 10 cm, com que força ela puxa?",
        answer: 60,
        tolerance: 0.01,
        unit: "N",
        mistakes: [
          {
            value: 6000,
            feedback: "São 600 N por **metro**, e a distância está em centímetros.",
          },
          { value: 600, feedback: "Essa é a força a 1 metro." },
        ],
        explain: t`10 cm são 0,1 m: $600\cdot 0{,}1=60$ N, mais ou menos o que se faz para segurar 6 kg na Terra.`,
      },
      {
        id: "sentido",
        title: "Sentido da força",
        kind: "choice",
        prompt: t`Chame de $x$ a posição: zero no descanso, positiva de um lado e negativa do outro. Com $k=600$, como escrever a força da mola?`,
        options: [
          {
            text: "$F=kx$",
            feedback:
              "Com $x$ positivo, essa força também seria: ela levaria o aparelho para ainda mais longe.",
          },
          {
            text: "$F=-kx$",
            correct: true,
            feedback: "O sinal faz a força apontar para o descanso, dos dois lados.",
          },
          {
            text: "$F=-k$",
            feedback: "Assim a mola puxaria igual a 1 cm e a 10 cm do descanso.",
          },
        ],
        explain:
          "Do outro lado, $x$ é negativo e $-kx$ é positivo: a mola também traz de volta. Essa é a **lei de Hooke**.",
        board: "Mola: $F=-kx$",
      },
      {
        id: "equacao",
        title: "A equação do movimento",
        kind: "equation",
        prompt: t`Pela segunda lei de Newton, a força é a massa vezes a **aceleração**, e a aceleração é a segunda derivada da posição, $x''$. Escreva a equação do movimento, com $m$ e $k$.`,
        type: "ODE_2ND",
        unknown: "x",
        probes: [0.1, 0, -0.1, 0.05],
        expected: "-k * x / m",
        values: { m: DEVICE.mass, k: DEVICE.k },
        start: t`mx''=`,
        mistakes: [
          {
            expression: "k * x / m",
            feedback: "Com esse sinal, a mola afastaria o aparelho cada vez mais.",
          },
          {
            expression: "-k * x",
            feedback: "A mesma mola acelera igual uma pessoa de 50 kg e uma de 100?",
          },
          {
            expression: "-k / m",
            feedback: "Assim a aceleração seria a mesma em qualquer posição.",
          },
          {
            expression: "-k * x_dot / m",
            feedback: "A força da mola depende de **onde** o aparelho está, e não da velocidade.",
          },
        ],
        hints: ["De um lado, massa vezes aceleração. Do outro, a força que você escolheu."],
        explain:
          "É uma equação de **segunda ordem**: fala da aceleração, a derivada da velocidade, que já é a derivada da posição.",
        board: t`$mx''=-kx$`,
      },
      {
        id: "aceleracao",
        title: "Aceleração na partida",
        kind: "number",
        prompt:
          "Com uma pessoa de 75 kg, qual é a aceleração no instante em que o aparelho é solto, a 10 cm?",
        answer: -0.8,
        tolerance: 0.004,
        unit: "m/s²",
        mistakes: [
          { value: -60, feedback: "−60 N é a **força**. Falta usar a massa." },
          { value: -80, feedback: "Confira a unidade: 10 cm são 0,1 m." },
        ],
        hints: [t`$75\,x''=-600\cdot 0{,}1$.`],
        explain: t`$x''=\frac{-60}{75}=-0{,}8$ m/s². O sinal diz que ela acelera **de volta** ao descanso.`,
      },
      {
        id: "passa-direto",
        title: "Passar pelo descanso",
        kind: "choice",
        prompt:
          "Quando o aparelho chega ao descanso, $x=0$ e a mola não faz força. O que acontece ali?",
        options: [
          {
            text: "Ele para, porque não há força.",
            feedback: "Sem força não há **aceleração**. E a velocidade que ele já ganhou?",
          },
          {
            text: "Ele passa direto, e ali é mais rápido.",
            correct: true,
            feedback: "Até ali a mola só o acelerou. Dali em diante, ela freia.",
          },
          {
            text: "Ele passa, mas já vinha perdendo velocidade.",
            feedback:
              "No caminho até o descanso, a mola puxa para lá. Isso acelera ou freia quem vai para lá?",
          },
        ],
        explain:
          "Ele segue até a mola do outro lado o parar, e tudo recomeça. O vaivém vem daí: **força zero não é velocidade zero**.",
      },
      {
        id: "condicoes",
        title: "O que é preciso saber",
        kind: "choice",
        prompt:
          "Conhecida a equação, basta saber de onde o aparelho parte para prever o movimento?",
        options: [
          {
            text: "Sim, a equação faz o resto.",
            feedback:
              "Dois aparelhos partem do mesmo ponto: um é solto, e o outro, empurrado. Fazem o mesmo movimento?",
          },
          {
            text: "Não: também é preciso saber com que velocidade parte.",
            correct: true,
            feedback: "Uma equação de segunda ordem pede **duas** condições iniciais.",
          },
          {
            text: "Não: também é preciso saber a força na partida.",
            feedback: "A força já sai da equação, que só depende da posição.",
          },
        ],
        explain: t`Aqui, $x(0)=10$ cm e $x'(0)=0$, porque o aparelho é solto, e não empurrado.`,
        board: t`$x(0)=10$ cm e $x'(0)=0$`,
      },
    ],
    synthesis: t`A lei de Hooke, $F=-kx$, e a segunda lei de Newton dão $mx''=-kx$, uma equação diferencial de **segunda ordem**. Para uma solução só, são precisas duas condições: de onde parte e com que velocidade.`,
    teacher: {
      goal: "Montar a equação de segunda ordem com a lei de Hooke e a de Newton, e entender por que o movimento passa do descanso.",
      minutes: 50,
      questions: [
        "Em que ponto a velocidade é máxima? E a aceleração?",
        "Por que uma balança comum marca zero na Estação, se a massa é a mesma?",
      ],
      watch:
        "Força zero tomada por velocidade zero. Volte às previsões no instante em que cruzam o zero.",
    },
  },
  {
    number: 2,
    title: "Do vaivém à massa",
    problem: t`O relógio marcou **2,22 segundos** para um vaivém completo. Falta a conta que transforma esse tempo em massa. Para isso, precisamos de uma função $x(t)$ que satisfaça $mx''=-kx$.`,
    steps: [
      {
        id: "candidata",
        title: "Uma função candidata",
        kind: "choice",
        prompt:
          "Procuramos uma função que, derivada **duas** vezes, volte a ser ela mesma com o sinal trocado. Qual serve?",
        options: [
          {
            text: "$t^2$",
            feedback: "A segunda derivada é 2, um número. Ela não volta a ser $t^2$.",
          },
          { text: "$e^t$", feedback: "Ela volta a ser a mesma, e o sinal?" },
          {
            text: t`$\cos t$`,
            correct: true,
            feedback: t`A primeira derivada é $-\operatorname{sen}t$, e a segunda, $-\cos t$.`,
          },
          {
            text: "$e^{-t}$",
            feedback: "O sinal troca na primeira derivada. E na segunda?",
          },
        ],
        explain:
          "Seno e cosseno são as funções do vaivém: a equação pede exatamente o que elas fazem ao ser derivadas.",
      },
      {
        id: "omega",
        title: "A frequência",
        kind: "choice",
        prompt: t`Com $x=\cos(\omega t)$, a segunda derivada é $-\omega^2\cos(\omega t)$. Para valer $x''=-\frac{k}{m}x$, quanto precisa ser $\omega^2$?`,
        options: [
          {
            text: t`$\frac{k}{m}$`,
            correct: true,
            feedback: "É o que multiplica $-x$ dos dois lados.",
          },
          {
            text: t`$\frac{m}{k}$`,
            feedback: "Compare: o que multiplica $-x$ de cada lado?",
          },
          {
            text: t`$\sqrt{\frac{k}{m}}$`,
            feedback: t`Esse é o $\omega$. A pergunta é pelo quadrado dele.`,
          },
        ],
        explain: t`$\omega=\sqrt{\frac{k}{m}}$: uma mola mais dura apressa o vaivém, e mais massa o atrasa.`,
        board: t`$\omega=\sqrt{\frac{k}{m}}$`,
      },
      {
        id: "solucao",
        title: "A solução x(t)",
        kind: "equation",
        prompt: t`O aparelho parte de 10 cm, solto. Escreva $x(t)$, em centímetros, com $w$ no lugar de $\omega$.`,
        type: "EXPLICIT_FN",
        unknown: "x",
        probes: [0, 0.5, 1, 1.5, 2],
        expected: "10 * cos(w * t)",
        values: { w: Math.sqrt(DEVICE.k / DEVICE.mass) },
        start: "x(t)=",
        mistakes: [
          { expression: "cos(w * t)", feedback: "Em $t=0$ isso dá 1 cm. De onde ele parte?" },
          {
            expression: "10 * sin(w * t)",
            feedback: "O seno começa em zero: o aparelho partiria do descanso.",
          },
          {
            expression: "10 * cos(t)",
            feedback: "Sem o $w$, o vaivém seria o mesmo para qualquer pessoa.",
          },
        ],
        hints: [t`$\cos 0=1$. O que falta para começar em 10?`],
        explain: t`As duas condições valem: $x(0)=10$, e $x'(0)=-10\omega\operatorname{sen}0=0$.`,
        board: t`$x(t)=10\cos(\omega t)$`,
      },
      {
        id: "periodo",
        title: "O período",
        kind: "choice",
        prompt: t`O cosseno se repete quando $\omega t$ aumenta $2\pi$. Quanto dura um vaivém completo, o **período** $T$?`,
        options: [
          {
            text: t`$T=2\pi\omega$`,
            feedback: t`Assim, com $\omega$ maior, que é um vaivém mais rápido, ele duraria mais.`,
          },
          {
            text: t`$T=\frac{2\pi}{\omega}$`,
            correct: true,
            feedback: t`Vem de $\omega T=2\pi$.`,
          },
          {
            text: t`$T=\frac{\pi}{\omega}$`,
            feedback: t`Com $\omega t=\pi$, o cosseno vale $-1$: o aparelho está do outro lado.`,
          },
        ],
        explain: t`Trocando $\omega$, $T=2\pi\sqrt{\frac{m}{k}}$. A massa está dentro do tempo, e é por aí que ela se revela.`,
        board: t`$T=2\pi\sqrt{\frac{m}{k}}$`,
      },
      {
        id: "massa",
        title: "A massa",
        kind: "number",
        prompt: t`Com $k=600$ N/m e $T=2{,}22$ s, qual é a massa da pessoa? Despreze a do aparelho.`,
        answer: massOf(DEVICE.k, PERIOD),
        tolerance: 0.6,
        unit: "kg",
        mistakes: [
          {
            value: (DEVICE.k * PERIOD) / (2 * Math.PI),
            feedback: "A massa está dentro de uma raiz. Como se tira a raiz?",
          },
          {
            value: massOf(1, PERIOD),
            feedback: t`Esse é $\frac{m}{k}$. Falta usar o $k$.`,
          },
          {
            value: DEVICE.k * PERIOD ** 2,
            feedback: t`Falta o $2\pi$, que também é elevado ao quadrado.`,
          },
        ],
        hints: [
          t`Divida $T=2\pi\sqrt{\frac{m}{k}}$ por $2\pi$ e eleve os dois lados ao quadrado.`,
          t`Você chega a $\left(\frac{T}{2\pi}\right)^2=\frac{m}{k}$.`,
        ],
        explain: t`$m=600\left(\frac{2{,}22}{2\pi}\right)^2\approx 75$ kg. Um relógio e uma mola mediram a massa de quem flutua.`,
      },
      {
        id: "puxar-mais",
        title: "Puxar mais longe",
        kind: "choice",
        prompt: "E se o aparelho for puxado 20 cm, em vez de 10?",
        options: [
          {
            text: "O vaivém demora o dobro.",
            feedback: "O caminho dobra. E a força que acelera?",
          },
          {
            text: "O vaivém demora o mesmo.",
            correct: true,
            feedback: "A distância não aparece em $T$: caminho e velocidade dobram juntos.",
          },
          {
            text: "O vaivém fica mais curto.",
            feedback: "Ele anda mais depressa, mas o caminho também aumentou.",
          },
        ],
        explain:
          "Por isso não importa quanto se puxa: a massa medida sai a mesma. É também o que faz de uma mola um bom relógio.",
      },
      {
        id: "comparar",
        title: "Previsão e modelo",
        kind: "compare",
        source: { lesson: 1, step: "previsao" },
        prompt:
          "Aqui está a sua previsão ao lado do modelo. O que você acertou? O que o modelo diz e você **não** acredita que aconteça de verdade?",
        explain:
          "No modelo, o vaivém nunca diminui. Na vida real, ele acaba. Falta à equação uma força, a da próxima aula.",
      },
    ],
    synthesis: t`A solução de $mx''=-kx$ com $x(0)=A$ e $x'(0)=0$ é $x(t)=A\cos(\omega t)$, com $\omega=\sqrt{\frac{k}{m}}$. O período, $T=2\pi\sqrt{\frac{m}{k}}$, depende da massa e da mola, mas não de quanto se puxa.`,
    teacher: {
      goal: "Achar a solução por tentativa e verificação, e usar o período para medir uma massa.",
      minutes: 100,
      questions: [
        "O seno também satisfaz a equação. Que partida ele descreve?",
        "Para errar menos, é melhor cronometrar um vaivém ou dez?",
      ],
      watch: "Derivar o cosseno de ωt sem a regra da cadeia. Peça a derivada com ω = 2.",
    },
  },
  {
    number: 3,
    title: "Por que o carro não pode balançar?",
    problem: t`Um carro passa por um buraco, e a mola de uma roda é comprimida 10 cm. Se ela balançasse como o aparelho da Estação, o pneu perderia o contato com o chão a cada vaivém. Por isso existe o **amortecedor**, que segura o movimento com uma força proporcional à **velocidade**. Quanto amortecimento é o ideal?`,
    steps: [
      {
        id: "novo-termo",
        title: "Incluir o amortecedor",
        kind: "equation",
        prompt: t`A força do amortecedor vale $b$ vezes a velocidade, $x'$, e se opõe ao movimento. Complete a equação.`,
        type: "ODE_2ND",
        unknown: "x",
        probes: [0.1, 0, -0.1],
        expected: "(-k * x - b * x_dot) / m",
        values: { m: WHEEL.mass, k: WHEEL.k, b: 1500 },
        start: t`mx''=-kx`,
        mistakes: [
          {
            expression: "(-k * x + b * x_dot) / m",
            feedback: "Com esse sinal, ele empurraria a favor do movimento, e o balanço cresceria.",
          },
          {
            expression: "(-k * x - b * x) / m",
            feedback:
              "Assim ele seria mais uma mola. A força dele depende da velocidade, e não da posição.",
          },
          {
            expression: "(-k * x - b) / m",
            feedback: "Assim ele faria a mesma força até com a roda parada.",
          },
          { expression: "-k * x / m", feedback: "Falta o amortecedor." },
        ],
        explain: t`Passando tudo para um lado, $mx''+bx'+kx=0$. É assim que os livros costumam escrever.`,
        board: t`$mx''+bx'+kx=0$`,
      },
      {
        id: "ajustar",
        title: "Ajustar o amortecedor",
        kind: "experiment",
        experiment: "damper",
        prompt:
          "Esta roda sustenta 300 kg, com uma mola de 30.000 N/m. Mova $b$ e veja o que acontece depois do buraco.",
        goal: "Encontre o menor b com que a roda volta ao lugar sem passar do ponto.",
        hints: [
          "Comece com pouco e aumente: o que muda no vaivém?",
          "Leia o texto abaixo do gráfico: passar pouco ainda é passar.",
        ],
        explain:
          "Com menos, ela balança. Com mais, não balança, mas volta devagar. O ponto exato entre os dois é o **amortecimento crítico**.",
        board: "Nesta roda, o ideal é $b=6000$",
      },
      {
        id: "caracteristica",
        title: "A equação característica",
        kind: "choice",
        prompt: t`De onde sai o 6000? Tente $x=e^{rt}$: a primeira derivada traz um $r$, e a segunda, $r^2$. Que equação $r$ precisa satisfazer?`,
        options: [
          {
            text: "$mr^2+br+k=0$",
            correct: true,
            feedback: t`$e^{rt}$ aparece em todas as parcelas e nunca é zero: dá para cancelar.`,
          },
          { text: "$mr^2+b+k=0$", feedback: "A primeira derivada também traz alguma coisa." },
          { text: "$mr+br+k=0$", feedback: "Derivando duas vezes, o $r$ desce duas vezes." },
        ],
        explain:
          "Uma equação diferencial virou uma do **segundo grau**: a **equação característica**. O tipo das raízes decide o tipo do movimento.",
        board: "$mr^2+br+k=0$",
      },
      {
        id: "caminhao",
        title: "O amortecedor do caminhão",
        kind: "number",
        prompt: t`O amortecimento é crítico quando essa equação tem raiz **dupla**. Qual é o $b$ crítico de uma roda de caminhão, com $m=1200$ kg e $k=120\,000$ N/m?`,
        answer: criticalDamping(TRUCK),
        tolerance: 1,
        unit: "kg/s",
        mistakes: [
          {
            value: Math.sqrt(TRUCK.k * TRUCK.mass),
            feedback: t`Esse é $\sqrt{mk}$. No discriminante há também um 4.`,
          },
          { value: criticalDamping(TRUCK) ** 2, feedback: "Esse é o $b^2$." },
          { value: 6000, feedback: "Esse é o do carro. Com o caminhão, mudam $m$ e $k$." },
        ],
        hints: [
          "Uma equação do segundo grau tem raiz dupla quando o discriminante é zero.",
          t`$b^2-4mk=0$.`,
        ],
        explain: t`$b=2\sqrt{mk}=2\cdot 12\,000=24\,000$ kg/s. No carro, $2\sqrt{300\cdot 30\,000}=6000$, como você achou no experimento.`,
        board: t`Crítico: $b=2\sqrt{mk}$`,
      },
      {
        id: "dobro",
        title: "Amortecimento demais",
        kind: "choice",
        prompt:
          "Um mecânico põe no carro um amortecedor com o **dobro** do crítico. O que o motorista percebe?",
        options: [
          {
            text: "O carro balança mais vezes.",
            feedback:
              "Acima do crítico, as raízes são reais: não aparece seno nem cosseno. O que balançaria?",
          },
          {
            text: "A roda volta devagar e pode encontrar o próximo buraco ainda fora do lugar.",
            correct: true,
            feedback: "Das duas raízes, a mais perto de zero dita a demora.",
          },
          {
            text: "Nada: se já não balançava, tanto faz.",
            feedback:
              "Não balança nos dois casos. E o tempo de volta? Abra de novo o experimento e compare.",
          },
        ],
        explain: t`Com $b=12\,000$, as raízes são $-2{,}7$ e $-37{,}3$. A roda leva 1,15 s para ficar a meio centímetro do lugar; com o amortecimento crítico, 0,47 s.`,
      },
      {
        id: "seu-problema",
        title: "O seu problema",
        kind: "open",
        prompt:
          "Onde mais algo é puxado de volta e perde energia aos poucos? Pense em um prédio ao vento, na corda de um violão ou em uma porta com mola. Escreva o problema: o que é $x$, quem faz o papel de $m$, $b$ e $k$, e se o melhor ali é balançar ou parar logo.",
        placeholder: "Situação: …\nx é… medido em…\nQuem puxa de volta é…\nO melhor é…, porque…",
        explain:
          "Leve o problema ao Estúdio: escolha o modelo Massa e mola, com atrito, ponha os seus valores e publique no mural.",
      },
    ],
    synthesis: t`Com atrito, $mx''+bx'+kx=0$. Tentar $x=e^{rt}$ leva à **equação característica** $mr^2+br+k=0$, e o discriminante $b^2-4mk$ decide: negativo, o movimento é **subamortecido** e balança; zero, é **crítico**; positivo, é **superamortecido** e volta devagar.`,
    teacher: {
      goal: "Ligar as raízes da equação característica ao que se vê no movimento, e decidir quanto amortecer.",
      minutes: 100,
      questions: [
        "O teste caseiro do amortecedor é empurrar o carro para baixo e soltar. O que se espera ver em um bom?",
        "Em que situações se quer o contrário, um vaivém que dure?",
      ],
      watch:
        "A ideia de que mais amortecimento é sempre melhor. Volte ao experimento e compare o tempo de volta.",
    },
  },
];

export const SPRING: LessonPath = {
  id: "massa-mola",
  name: "Massa e mola",
  title: "Do vaivém à segunda ordem",
  invitation:
    "Como saber a massa de quem flutua no espaço? Em três aulas, uma mola e um relógio respondem, e você descobre por que um carro não pode balançar como ela.",
  overview:
    "Três aulas sobre equações de segunda ordem. A turma monta a equação com a segunda lei de Newton, acha a solução por tentativa e verificação e estuda o amortecimento pela equação característica.",
  prediction: {
    tMax: 6,
    yMin: -15,
    yMax: 15,
    xLabel: "segundos",
    yLabel: "posição (cm)",
    shapes: [
      { id: "volta", label: "Volta ao descanso e para", f: (time) => 10 * Math.exp(-time / 0.8) },
      { id: "igual", label: "Vai e volta, sempre igual", f: swing },
      {
        id: "diminui",
        label: "Vai e volta, cada vez menos",
        f: (time) => swing(time) * Math.exp(-time / 2.5),
      },
      {
        id: "cresce",
        label: "Vai e volta, cada vez mais",
        f: (time) => swing(time) * (1 + time / 12),
      },
      { id: "afasta", label: "Vai para um lado e não volta", f: (time) => 10 + (5 * time) / 6 },
    ],
    model: { label: "Modelo da mola", f: swing },
  },
  lessons: LESSONS,
};
