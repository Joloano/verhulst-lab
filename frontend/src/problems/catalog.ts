import { type FieldSnapshot, HEAT, WAVE } from "../field/snapshot";
import { PRESETS } from "../lab/presets";
import { DEFAULT_SNAPSHOT, type LabParams, paramsOf } from "../lab/snapshot";

/** Ordem natural da teoria; cada rodada pode avançar uma etapa. */
export const STAGES = [
  { id: "separable", title: "1. Modelar e separar variáveis" },
  { id: "linear", title: "2. Equações lineares de primeira ordem" },
  { id: "qualitative", title: "3. Equilíbrio, estabilidade e parâmetros" },
  { id: "second", title: "4. Segunda ordem e vibrações" },
  { id: "partial", title: "5. Equações parciais: calor e ondas" },
] as const;
export type StageId = (typeof STAGES)[number]["id"];

export interface Problem {
  id: string;
  stage: StageId;
  title: string;
  area: "Física" | "Química" | "Biologia" | "Engenharia";
  /** Teoria que o problema pede. */
  theory: string;
  statement: string;
  /** Modelo do Estúdio. Chegar a ele faz parte do problema: a turma só o recebe se o professor quiser. */
  presetId?: string;
  /** No lugar do modelo, nos problemas de calor e de corda. */
  field?: FieldSnapshot;
  params?: Partial<LabParams>;
  /** Só para o professor. */
  answer: string;
  /** Valores do gabarito, conferidos por teste: a solução no instante `t` vale `y`. */
  checks: readonly { t: number; y: number; x?: number }[];
  /** Onde estudar, na bibliografia do projeto. */
  reading: string;
}

const BOTH = "Zill (2016); Boyce e DiPrima (2009)";

export const PROBLEMS: readonly Problem[] = [
  {
    id: "fossil",
    stage: "separable",
    title: "Quando este animal morreu?",
    area: "Química",
    theory: "Equação separável; problema de valor inicial; meia-vida",
    statement: String.raw`Um osso encontrado em uma escavação tem $30\%$ do carbono-14 de um osso de animal vivo. A meia-vida do carbono-14 é de cerca de $5{,}73$ mil anos, e a quantidade diminui a uma taxa proporcional ao que ainda resta.

1. Antes de calcular, estime: o animal morreu há mais ou menos de duas meias-vidas?
2. Escreva uma equação diferencial para a quantidade $N(t)$, com $t$ em milhares de anos.
3. Resolva-a e use a meia-vida para encontrar a constante.
4. Há quanto tempo o animal morreu?
5. Se a medida pode errar em $1$ ponto percentual, quanto muda a sua resposta?`,
    presetId: "decay",
    params: { values: { k: 0.12097 } },
    answer: String.raw`$N(t)=100e^{-kt}$, com $k=\frac{\ln 2}{5{,}73}\approx 0{,}121$. De $N=30$ vem $t=\frac{\ln(100/30)}{k}\approx 9{,}95$ mil anos. Entre $29\%$ e $31\%$, a idade vai de cerca de $10{,}2$ a $9{,}7$ mil anos.`,
    checks: [{ t: 9.95, y: 30 }, { t: 5.73, y: 50 }],
    reading: BOTH,
  },
  {
    id: "coffee",
    stage: "separable",
    title: "O café já dá para beber?",
    area: "Física",
    theory: "Lei do resfriamento de Newton; equação separável; solução de equilíbrio",
    statement: String.raw`Um café servido a $90\,°C$ fica em uma sala a $20\,°C$. Depois de $5$ minutos, está a $70\,°C$. A taxa de resfriamento é proporcional à diferença entre a temperatura do café e a da sala.

1. Desenhe como você imagina a temperatura ao longo de uma hora.
2. Escreva a equação diferencial para $T(t)$ e diga o que acontece quando $T=20$.
3. Encontre $T(t)$.
4. Quando o café chega a $50\,°C$?
5. Você tem pressa: é melhor pôr o leite frio logo ou só na hora de beber? Justifique pelo modelo.`,
    presetId: "cooling",
    params: { values: { k: 0.067294, A: 20 } },
    answer: String.raw`$T(t)=20+70e^{-kt}$, com $k=\frac{1}{5}\ln\frac{70}{50}\approx 0{,}0673$. Chega a $50\,°C$ em $t=\frac{\ln(7/3)}{k}\approx 12{,}6$ min. Quem tem pressa põe o leite no fim: o café mais quente perde calor mais depressa.`,
    checks: [{ t: 5, y: 70 }, { t: 12.6, y: 50 }],
    reading: BOTH,
  },
  {
    id: "reaction",
    stage: "separable",
    title: "Qual reagente acaba primeiro?",
    area: "Química",
    theory: "Equação separável; frações parciais; comportamento em longo prazo",
    statement: String.raw`Duas substâncias, com $100$ e $60$ mols, reagem uma a uma e formam um produto. A velocidade da reação é proporcional ao produto das quantidades que ainda restam, com constante $k=0{,}02$ por mol e por hora. No início não há produto.

1. Sem resolver, diga quanto produto haverá depois de muito tempo.
2. Escreva a equação diferencial para a quantidade de produto $X(t)$.
3. Quais são as soluções constantes? Todas fazem sentido químico?
4. Resolva a equação com frações parciais.
5. Em quanto tempo se forma metade do produto final?`,
    presetId: "reaction",
    answer: String.raw`$X'=k(100-X)(60-X)$ e $X(t)=\frac{6000\left(1-e^{-0{,}8t}\right)}{100-60e^{-0{,}8t}}$. Tende a $60$ mols; o equilíbrio $X=100$ não tem sentido químico. Chega a $30$ mols em $t=\frac{\ln 1{,}4}{0{,}8}\approx 0{,}42$ h.`,
    checks: [{ t: 0.4206, y: 30 }, { t: 4, y: 59 }],
    reading: "Zill (2016)",
  },
  {
    id: "tank",
    stage: "linear",
    title: "O tanque que vai ficando salgado",
    area: "Engenharia",
    theory: "Equação linear de primeira ordem; fator integrante; balanço de massa",
    statement: String.raw`Um tanque tem $100$ litros de água pura. Entra salmoura com $2$ gramas de sal por litro, a $5$ litros por minuto, e a mistura, sempre bem agitada, sai na mesma vazão.

1. Quanto sal você espera encontrar depois de muito tempo?
2. Escreva a taxa de variação do sal $Q(t)$ como *o que entra* menos *o que sai*.
3. Resolva a equação com um fator integrante.
4. Quando o tanque terá metade do sal máximo?
5. O que muda na equação se a saída for de apenas $4$ litros por minuto?`,
    presetId: "mixing",
    answer: String.raw`$Q'=10-\frac{Q}{20}$ e $Q(t)=200\left(1-e^{-t/20}\right)$. Chega a $100$ g em $t=20\ln 2\approx 13{,}9$ min. Com saída de $4$ L/min, o volume é $100+t$ e a equação passa a ser $Q'=10-\frac{4Q}{100+t}$, ainda linear, mas com coeficiente variável.`,
    checks: [{ t: 13.863, y: 100 }],
    reading: BOTH,
  },
  {
    id: "parachute",
    stage: "linear",
    title: "Até que velocidade se cai?",
    area: "Física",
    theory: "Segunda lei de Newton; equação linear; velocidade terminal",
    statement: String.raw`Uma pessoa de $80$ kg salta de um avião. Antes de abrir o paraquedas, a resistência do ar é proporcional à velocidade, com $k=12$ kg/s. Use $g=9{,}8$ m/s².

1. Preveja: a velocidade cresce sem parar?
2. Com a segunda lei de Newton, escreva a equação para $v(t)$.
3. Encontre a velocidade terminal sem resolver a equação.
4. Resolva a equação, com $v(0)=0$.
5. Em quanto tempo se chega a $90\%$ da velocidade terminal?`,
    presetId: "fall",
    answer: String.raw`$v'=9{,}8-0{,}15v$ e $v(t)=\frac{196}{3}\left(1-e^{-0{,}15t}\right)$. A velocidade terminal é $\frac{mg}{k}\approx 65{,}3$ m/s, e chega-se a $90\%$ dela em $t=\frac{\ln 10}{0{,}15}\approx 15{,}4$ s.`,
    checks: [{ t: 15.351, y: 58.8 }],
    reading: BOTH,
  },
  {
    id: "circuit",
    stage: "linear",
    title: "A corrente não aparece na hora",
    area: "Engenharia",
    theory: "Lei de Kirchhoff; equação linear; constante de tempo",
    statement: String.raw`Uma fonte de $12$ V alimenta um resistor de $4\,\Omega$ e um indutor de $2$ H, em série. A chave é fechada em $t=0$. A tensão no resistor é $RI$ e, no indutor, $L\frac{dI}{dt}$.

1. Escreva a equação para a corrente $I(t)$.
2. Qual é a corrente depois de muito tempo? O que o indutor faz então?
3. Resolva a equação.
4. Em quanto tempo a corrente chega a $2$ A?
5. Dobrar a indutância muda a corrente final? E o tempo para chegar perto dela?`,
    presetId: "circuit",
    answer: String.raw`$2I'+4I=12$ e $I(t)=3\left(1-e^{-2t}\right)$. Tende a $3$ A e chega a $2$ A em $t=\frac{\ln 3}{2}\approx 0{,}55$ s. Dobrar $L$ não muda a corrente final, mas dobra a constante de tempo $L/R$.`,
    checks: [{ t: 0.5493, y: 2 }],
    reading: BOTH,
  },
  {
    id: "lake",
    stage: "qualitative",
    title: "Quantos peixes o lago comporta?",
    area: "Biologia",
    theory: "Equação logística; equilíbrio e estabilidade; ponto de inflexão",
    statement: String.raw`Um lago comporta $100$ mil peixes. Hoje há $10$ mil, e a taxa intrínseca de crescimento é $r=0{,}5$ ao ano.

1. Escreva um modelo em que o crescimento perde força à medida que o lago enche.
2. Encontre os equilíbrios e classifique-os sem resolver a equação.
3. Com que população o lago cresce mais depressa?
4. Resolva a equação e diga quando isso acontece.
5. O que o modelo prevê se forem soltos $150$ mil peixes?`,
    presetId: "logistic",
    answer: String.raw`$P=0$ é instável e $P=100$, estável. O crescimento é máximo em $P=50$, quando $t=\frac{\ln 9}{0{,}5}\approx 4{,}39$ anos. Acima de $100$ mil, a população diminui até o equilíbrio.`,
    checks: [{ t: 4.3944, y: 50 }],
    reading: BOTH,
  },
  {
    id: "fishing",
    stage: "qualitative",
    title: "Quanto se pode pescar?",
    area: "Biologia",
    theory: "Equilíbrios que dependem de um parâmetro; bifurcação; estabilidade",
    statement: String.raw`No lago de $100$ mil peixes, com $r=0{,}5$ ao ano, autoriza-se a pesca de $h$ mil peixes por ano.

1. Inclua a pesca no modelo logístico.
2. Encontre os equilíbrios em função de $h$.
3. Existe um limite para $h$? O que acontece acima dele?
4. Com $h=8$, qual é a menor população inicial que não leva ao colapso?
5. Você recomendaria pescar exatamente no limite? Escreva um parecer curto.`,
    presetId: "harvest",
    params: { values: { r: 0.5, K: 100, h: 8 }, y0: 30, tMax: 40 },
    answer: String.raw`$P=50\pm 50\sqrt{1-\frac{h}{12{,}5}}$. O limite é $h=\frac{rK}{4}=12{,}5$ mil por ano; acima dele não há equilíbrio e a população colapsa. Com $h=8$, o equilíbrio instável é $P=20$. No limite, qualquer queda leva ao colapso.`,
    checks: [],
    reading: BOTH,
  },
  {
    id: "suspension",
    stage: "second",
    title: "O amortecedor está gasto?",
    area: "Engenharia",
    theory: "Equação linear homogênea de segunda ordem; equação característica; amortecimento",
    statement: String.raw`Cada roda de um carro sustenta $300$ kg, com uma mola de $20\,000$ N/m e um amortecedor. Ao empurrar o carro $10$ cm para baixo e soltar, com o amortecedor gasto ($b=1200$ kg/s), ele balança.

1. Desenhe o movimento que você espera com o amortecedor gasto e com um novo.
2. Escreva a equação do deslocamento $x(t)$ a partir da segunda lei de Newton.
3. Encontre as raízes da equação característica. O que a parte real e a imaginária dizem sobre o movimento?
4. Resolva a equação, com $x(0)=10$ e $x'(0)=0$. Qual é a altura do primeiro retorno ao mesmo lado?
5. Que valor de $b$ faz o carro voltar ao lugar o mais rápido possível, sem balançar?`,
    presetId: "spring",
    params: { values: { m: 300, b: 1200, k: 20000 }, y0: 10, dt: 0.01, tMax: 3 },
    answer: String.raw`$300x''+1200x'+20\,000x=0$, com raízes $-2\pm 7{,}92i$ e $x(t)=10e^{-2t}\left(\cos 7{,}92t+0{,}253\sin 7{,}92t\right)$. O período é de $0{,}79$ s, e o primeiro retorno chega a cerca de $2$ cm. O valor crítico é $b=2\sqrt{mk}\approx 4\,900$ kg/s.`,
    checks: [{ t: 0.7937, y: 2.0445 }],
    reading: BOTH,
  },
  {
    id: "resonance",
    stage: "second",
    title: "Por que os soldados não marcham na ponte?",
    area: "Engenharia",
    theory: "Equação não homogênea; coeficientes a determinar; ressonância",
    statement: String.raw`Uma passarela se comporta como massa e mola, com $m=1$ e $k=4$, em unidades convenientes. Um grupo marcha sobre ela e aplica a força $\cos(wt)$.

1. Qual é a frequência com que a passarela oscila sozinha?
2. Resolva a equação sem atrito para $w=1$, com a passarela em repouso.
3. O que acontece com a sua tentativa de solução particular quando $w=2$? Como corrigi-la?
4. Compare no Estúdio as duas situações. Em qual delas a passarela corre perigo?
5. Inclua um atrito $b=0{,}2$. O perigo desaparece?`,
    presetId: "forced",
    answer: String.raw`A frequência natural é $\sqrt{k/m}=2$. Para $w=1$, $x(t)=\frac{1}{3}\left(\cos t-\cos 2t\right)$, limitada. Para $w=2$, a tentativa precisa do fator $t$: $x(t)=\frac{t}{4}\sin 2t$, que cresce sem limite. Com $b=0{,}2$, a amplitude para em $\frac{F}{bw}=2{,}5$, dez vezes o deslocamento que a mesma força causaria se fosse constante.`,
    checks: [{ t: 10.2102, y: 2.5525 }],
    reading: BOTH,
  },
  {
    id: "pendulum",
    stage: "second",
    title: "O pêndulo sempre marca o mesmo tempo?",
    area: "Física",
    theory: "Equação não linear; linearização; plano de fase",
    statement: String.raw`Um pêndulo de $1$ m oscila sem atrito. Nos relógios, costuma-se dizer que o período não depende da amplitude. O ângulo $u(t)$ obedece a $u''=-\frac{g}{L}\sin u$, com $g=9{,}8$ m/s².

1. Por que não dá para usar a equação característica aqui?
2. Troque $\sin u$ por $u$ e resolva. Qual é o período?
3. Meça no Estúdio o período para $u(0)=0{,}2$ e para $u(0)=1{,}57$, soltando do repouso.
4. A partir de que ângulo o erro da aproximação passa de $1\%$?
5. No plano de fase, o que muda quando o pêndulo é lançado com velocidade suficiente para dar a volta?`,
    presetId: "pendulum",
    params: { values: { g: 9.8, L: 1 }, y0: 1.5708, dt: 0.01, tMax: 10 },
    answer: String.raw`A aproximação dá $T=2\pi\sqrt{L/g}\approx 2{,}01$ s. Para $u(0)=1{,}57$, o período real é de cerca de $2{,}37$ s, $18\%$ maior. O erro passa de $1\%$ perto de $0{,}4$ rad, ou $23^\circ$. No plano de fase, as curvas fechadas dão lugar a curvas abertas quando a velocidade em $u=0$ passa de $2\sqrt{g/L}\approx 6{,}26$ rad/s.`,
    checks: [{ t: 2.369, y: 1.5708 }],
    reading: BOTH,
  },
  {
    id: "bar",
    stage: "partial",
    title: "Quanto tempo a barra leva para esfriar?",
    area: "Física",
    theory: "Equação do calor; separação de variáveis; séries de Fourier",
    statement: String.raw`Uma barra de cobre de $40$ cm, com a lateral isolada, está toda a $100\,°C$. Em $t=0$, as duas pontas encostam em blocos de gelo e ficam a $0\,°C$. A difusividade do cobre é $\alpha=1{,}14$ cm²/s.

1. Desenhe a temperatura ao longo da barra em três instantes, antes de calcular.
2. Procure soluções da forma $u(x,t)=X(x)T(t)$. Que equações $X$ e $T$ precisam satisfazer?
3. Use as pontas a zero para encontrar os valores possíveis da constante de separação.
4. Escreva a solução como série e calcule os coeficientes. Por que só os ímpares aparecem?
5. Com um único termo, estime quando o centro chega a $50\,°C$. Quantos termos valem a pena?
6. Leve o passo da malha acima de $1/2$ e explique o que acontece com as diferenças finitas.`,
    field: { ...HEAT, tMax: 400 },
    answer: String.raw`$u(x,t)=\sum_{n\ \text{ímpar}}\frac{400}{n\pi}\sin\frac{n\pi x}{40}\,e^{-\alpha(n\pi/40)^2t}$. Com um termo, $50=\frac{400}{\pi}e^{-0{,}00703t}$ dá $t\approx 133$ s; o termo $n=3$ já é desprezível nesse instante. Acima de $1/2$, o erro de cada passo é ampliado em vez de amortecido.`,
    checks: [{ t: 132.9, y: 50, x: 20 }],
    reading: `${BOTH}; para o método numérico, Šolín (2005)`,
  },
  {
    id: "string",
    stage: "partial",
    title: "Por que o violão soa diferente perto da ponte?",
    area: "Física",
    theory: "Equação da onda; modos normais; séries de Fourier; harmônicos",
    statement: String.raw`Uma corda de violão de $0{,}65$ m vibra com ondas a $286$ m/s. Ela é puxada $1$ cm no meio e solta. Use $t$ em milissegundos, com $c=0{,}286$ m/ms.

1. Em que instante a corda volta à forma inicial? Que nota ela emite, em hertz?
2. Separe as variáveis em $u(x,t)$ e encontre os modos normais.
3. Calcule os coeficientes da série para a corda puxada no meio. Quais harmônicos somem?
4. No Estúdio, mude a posição do bico para perto da ponta e compare os harmônicos.
5. Use a comparação para explicar a pergunta do título.`,
    field: WAVE,
    answer: String.raw`O período é $\frac{2L}{c}\approx 4{,}55$ ms, ou $220$ Hz, a nota lá. $u(x,t)=\sum b_n\sin\frac{n\pi x}{L}\cos\frac{n\pi ct}{L}$, com $b_n=\frac{8}{n^2\pi^2}\sin\frac{n\pi}{2}$: puxada no meio, a corda não tem harmônicos pares. Perto da ponta, os harmônicos altos pesam mais, e o som fica mais brilhante. Depois de meio período, a forma aparece invertida.`,
    checks: [{ t: 2.2727, y: -1, x: 0.325 }],
    reading: BOTH,
  },
];

export function problemLatex(problem: Problem): string {
  return PRESETS.find((preset) => preset.id === problem.presetId)?.latex ?? "";
}

/** O que o exercício guarda para abrir o Estúdio já montado. */
export function exerciseParams(problem: Problem): Record<string, unknown> {
  return problem.field ? { field: problem.field } : { ...problemParams(problem) };
}

export function problemParams(problem: Problem): LabParams {
  const preset = PRESETS.find((candidate) => candidate.id === problem.presetId);
  return paramsOf({ ...DEFAULT_SNAPSHOT, ...preset?.overrides, ...problem.params });
}
