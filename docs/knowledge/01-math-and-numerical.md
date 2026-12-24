# Knowledge 01 — Núcleo Matemático e Numérico

## 1. Modelos Suportados de Primeira Classe
1. **Logística clássica (Verhulst):**
   dP/dt = r * P * (1 - P / K)
   - Solução analítica fechada (quando P0 > 0, K > 0, r != 0):
     P(t) = K / (1 + ((K - P0) / P0) * exp(-r * t))
   - Equilíbrios: P* = 0 (instável se r > 0) e P* = K (estável se r > 0).
   - Ponto de inflexão: P = K / 2 (taxa máxima dP/dt = r * K / 4).
2. **Logística com colheita/tratamento constante:**
   dP/dt = r * P * (1 - P / K) - h
   - Limiar crítico de colapso: h_c = r * K / 4 (bifurcação sela-nó).
3. **Logística com taxa sazonal:**
   dP/dt = r * (1 + a * sin(w * t)) * P * (1 - P / K)
   - P* = K continua sendo equilíbrio: soluções com 0 < P0 < K se aproximam de K sem cruzá-lo (monótonas se |a| <= 1).
   - Solução exata: P(t) = K / (1 + ((K - P0) / P0) * exp(-R(t))), com R(t) = r * (t + a * (1 - cos(w * t)) / w).
4. **Logística com capacidade sazonal (0 <= a < 1):**
   dP/dt = r * P * (1 - P / (K * (1 + a * sin(w * t))))
   - Demonstra oscilações em torno de K (não presentes na clássica): existe um único regime periódico positivo, que atrai toda solução com P0 > 0.
   - Com u = 1/P, a EDO é linear: u' = -r * u + r / K(t). Logo, em regime, a média harmônica de P é exatamente K * sqrt(1 - a^2).
   - Para a pequeno: amplitude ~ a * K * r / sqrt(r^2 + w^2) e atraso de fase ~ arctan(w / r).
5. **Modelo de Gompertz (crescimento tumoral):**
   dP/dt = r * P * ln(K / P)
6. **EDO geral de 1ª ordem e função explícita:**
   - Forma EDO: y' = f(t, y) ou dP/dt = f(t, P). A derivada também pode vir misturada aos outros termos, como em L dI/dt + RI = E ou y' + 2y = x, desde que apareça só multiplicada
   - Forma explícita: y = g(t) ou P(t) = g(t)
7. **EDO geral de 2ª ordem:** y'' = f(t, y, y'), ou como em aula, m x'' + b x' + k x = F(t).
   - Com coeficientes constantes e sem força variável, tem solução exata, e o movimento é classificado: sem amortecimento, subamortecido, crítico, superamortecido ou instável (`solveLinear`, em `engine/secondOrder.ts`).
8. **Sistema de duas equações de primeira ordem:** x' = f(t, x, y) e y' = g(t, x, y), escrito como `\begin{cases}…\\…\end{cases}`, uma equação por linha. É uma fórmula só: mural, biblioteca, PDF e leitor de tela não precisam saber que são duas.
   - Predador e presa (Lotka–Volterra): x' = ax - bxy, y' = -cy + kxy. Ao longo da órbita, `a ln y - by + c ln x - kx` não muda, e o equilíbrio (c/k, a/b) é um centro. A constante é k, e não d, para `dxy` não ser confundido com um diferencial.
   - Epidemia (SIR): S' = -bSI, I' = bSI - cI. O pico de I ocorre em S = c/b, e `I + S - (c/b) ln S` não muda.
9. **Calor em uma barra e corda vibrante:** u_t = α u_xx e u_tt = c² u_xx, de 0 a L, com as pontas a zero ou, na barra, isoladas. Têm tela própria (`field/`): a pessoa escolhe a forma inicial ou escreve f(x), e a equação não é digitada.
10. **Função degrau:** `degrau(t - a)` vale 0 antes de a e 1 depois. Também se escreve `\mathcal{U}` ou `\operatorname{H}`. Serve para forças que ligam e desligam, o caso típico da transformada de Laplace.

## 2. Especificação dos Integradores (TypeScript puro em `frontend/src/engine/`)
Todos os integradores devem ser funções puras, determinísticas e com proteção contra explosão numérica (`|y| > 1e9` ou `NaN`/`Infinity` interrompe com status `DIVERGED` em vez de travar o gráfico).

- **Euler explícito:**
  y_{n+1} = y_n + dt * f(t_n, y_n)
- **Runge-Kutta 4ª ordem (RK4):**
  k1 = f(t_n, y_n)
  k2 = f(t_n + dt/2, y_n + (dt/2)*k1)
  k3 = f(t_n + dt/2, y_n + (dt/2)*k2)
  k4 = f(t_n + dt, y_n + dt*k3)
  y_{n+1} = y_n + (dt/6) * (k1 + 2*k2 + 2*k3 + k4)
- **Métrica de erro (quando solução analítica existir):**
  Calcular erro absoluto máximo `max |y_num(t_i) - y_exact(t_i)|` e RMSE para exibição didática com `tabular-nums`.
- **Retrato/Linha de fase (EDO autônoma f(y)):**
  Amostrar f(y) em [y_min, y_max], detectar trocas de sinal (bisseção em 20 iterações) para raízes/equilíbrios e classificar estabilidade pelo sinal de f(y - eps) e f(y + eps).
- **Sistema e plano de fase (`engine/system.ts`):**
  Euler e RK4 sobre o par. A segunda ordem usa o mesmo integrador, com `y' = v`.
  - Equilíbrios: método de Newton a partir de uma grade de 14 por 14 no plano visível. Fora dele nada é procurado, e o diagnóstico diz "no gráfico".
  - Tipo: traço T e determinante D da linearização. `D < 0`, sela; `T = 0`, centro; `T² < 4D`, foco; senão, nó. O sinal de T dá a estabilidade. Com D nulo, a linearização não decide, como na epidemia, em que todo ponto com I = 0 é equilíbrio.
  - Em um sistema linear, o plano é centrado na origem, os controles passam por zero e os autovalores aparecem.
- **População que acaba (`extinction`, em `lab/simulation.ts`):** se P ou N, as letras de população, parte de um valor positivo e fica negativa, a conta segue, mas o modelo não vale mais. O instante sai da solução exata ou de um RK4 em passos curtos, e não do `dt` da pessoa: com um passo grande, só o erro já deixaria P negativa. Dali em diante, a distância entre os métodos não é medida. Outras grandezas podem mesmo ser negativas.
- **Dependência do tempo (`lab/simulation.ts`):** linha de fase, setas, equilíbrios e solução exata só existem sem t. Um degrau conta sempre como dependência: ele pode ligar e desligar entre dois instantes de uma amostra.
- **Calor e corda (`engine/pde.ts`):** série de Fourier, com coeficientes pela regra de Simpson, e diferenças finitas explícitas. A razão da malha é αΔt/Δx² no calor, estável até 1/2, e cΔt/Δx na corda, estável até 1. Passar do limite é permitido: ver a conta explodir ensina por que ele existe.
- **Campo de direções:**
  Grade configurável (padrão 18x14) de segmentos unitários normalizados pela proporção dos eixos com inclinação m = f(t, y).

- **Conferência de uma solução escrita (`engine/verify.ts` e `lab/attempt.ts`):**
  Derivar a curva numericamente e comparar com `f(t, y)` em 200 pontos, com tolerância relativa de 1e-4. Se não bater, medir o **erro retroativo**: a menor mudança relativa nas constantes da equação (parâmetros e números escritos nela) que torna a curva uma solução exata, por mínimos quadrados. Até 1%, é arredondamento; acima disso, ou se nenhuma equação vizinha explica a curva, é erro.
  - O erro retroativo não depende do tamanho da curva: esquecer uma força pequena é erro, mesmo que mude a curva em menos de 1%.
  - Velocidade inicial: fórmula progressiva de segunda ordem, `(-3y(0) + 4y(h) - y(2h)) / 2h`, comparada na escala da maior velocidade do movimento.
  - O passo da derivada numérica não é fixo (`refine`): ele diminui até duas estimativas seguidas concordarem o máximo possível, e a diferença entre elas é o erro esperado. Um passo fixo aprovaria qualquer curva em um decaimento de bilhões de anos. Um ponto só conta se a derivada ali é nítida o bastante para mostrar um erro.

- **Conferência dos passos (`engine/relation.ts` e `lab/relation.ts`):**
  Um passo é uma igualdade entre dois lados, e cada lado, uma soma de valores, integrais e diferenciais (`backend/app/services/step_parser.py`). Se ela vale para uma solução, os dois lados variam juntos com t. Derivar elimina a integral e a constante, então nada precisa ser resolvido:
  - a variação de um valor `E(t, y)` é `E_t + E_y y'`; a de `∫ E dt` é `E`; a de `∫ E dy` é `E y'`;
  - em cada ponto do gráfico, a igualdade das variações determina y', que é comparada com a do modelo com o mesmo erro retroativo da solução final;
  - uma constante que soma desaparece. A que multiplica, como em `P/(K-P) = Ae^{rt}`, é a que iguala os dois lados naquele ponto (`solveConstant`);
  - sem letra livre, a igualdade é sobre a solução que parte do valor inicial, e os lados são comparados ao longo dela;
  - se nada além de u varia, como em `∫ g(u) du = G(u) + C`, basta derivar em u. É assim que uma primitiva é conferida;
  - com uma variável só e sem integral, ou a igualdade vale sempre, ou é uma equação, como a dos equilíbrios;
  - uma cadeia `a = b = c` são duas igualdades. A resposta é a da primeira com problema.
  - em um sistema, a variação é `E_t + E_x x' + E_y y'`. No lugar de x' e y' entra o que o modelo dá, e dy/dx é a razão entre os dois. Conferem a separação das variáveis, a relação que não muda na órbita e os equilíbrios;
  - se d é uma constante do modelo, `dx` pode ser um diferencial ou d vezes x. Vale a leitura em que toda parcela tem um diferencial, ou nenhuma tem.
  Cada passo é conferido contra o modelo, e não contra o anterior: o primeiro reprovado é onde a resolução deixa de valer. A tabela `lab/steps.fixture.json` tem passos certos e errados e é lida pelos testes dos dois lados.
- **Coeficientes de Fourier (`lab/fourier.ts`):** a fórmula `b_n = …` é comparada com a integral numérica de f(x) nos doze primeiros harmônicos. A série `u(x, t)` e a integral que define o coeficiente não são conferidas.

- **Validade da solução exata (`validUntil`, em `engine/verify.ts`):**
  A curva exata só aparece enquanto satisfaz a equação, conferida pela derivada em 400 pontos (tolerância relativa de 1e-3), e enquanto não salta contra o sentido em que vinha.
  - A fórmula é encontrada para `y > 0`. Se a equação tem |y|, ela deixa de valer quando a curva muda de sinal.
  - A fórmula de uma curva que explode continua, depois da assíntota, por outro ramo. Ele satisfaz a equação, mas não é a solução.

## 3. Leitor de Fórmulas (`backend/app/services/math_parser.py`)
O texto da pessoa nunca chega a `sympify`, a `parse_expr` nem a `sympy.parsing`: todos usam `eval`. O leitor é próprio, e o gate reprova qualquer um deles no código da aplicação.

Da entrada, em LaTeX, à resposta:
1. **Normalização** (`normalize`): deixa em uma forma só o que muda apenas na aparência, como `\dfrac`, `\left(`, `\mathrm{d}`, a vírgula decimal e `P0`, que é `P_0`.
2. **Derivadas** (`mark_derivatives`): `\frac{dP}{dt}`, `dP/dt`, `P'`, `P'(t)`, `\dot{P}` e as de segunda ordem viram uma marca. Sem nenhuma, a entrada é uma função explícita.
3. **Símbolos** (`tokenize`): passam só números, letras, operadores e os nomes da lista abaixo. O resto volta com 422 e a explicação.
4. **Árvore** (`Parser`): análise descendente, com limite de tamanho e de profundidade. Os limites são as constantes `MAX_…`, no começo do arquivo.
5. **SymPy** (`to_sympy`): recebe a árvore pronta, e não o texto. Serve para recusar contas sem valor, como 1/0, para isolar a derivada que está em um parêntese e para achar a solução exata.
6. **Saída** (`to_expression`): texto para o avaliador do cliente (`engine/evaluator.ts`), que aceita as mesmas funções.

O que se pode escrever: `+ - * / ^`, letras, letras gregas, `pi`, `e` e as funções `sin`, `cos`, `tan`, `exp`, `ln`, `log`, `sqrt`, `abs` e `step`.
- `sen`, `tg` e `degrau` valem o mesmo que `sin`, `tan` e `step`; a expressão devolvida usa sempre estes.
- Toda letra é um número real, que pode ser negativo (`real=True` no SymPy). Com `positive=True`, ele trocaria |x| e √(x²) por x, e a equação seria outra.
- Letras seguidas são um produto, exceto quando contêm o nome de uma função: `senu` retorna 422 com a explicação, em vez de virar s·e·n·u.
- `Gm/4x^2` também retorna 422: quem escreve põe o x² no denominador, e a precedência usual o deixaria fora. Com fração, parênteses ou `\cdot`, não há dúvida.

A resposta de `POST /math/parse`:
- `equation_type`: `ODE_1ST`, `ODE_2ND`, `SYSTEM` ou `EXPLICIT_FN`. Há ainda `PDE`, para gráficos salvos de calor e de corda, que não passam pelo leitor
- `dependent_var`: ex. `"P"` ou `"y"`
- `independent_var`: ex. `"t"` ou `"x"`
- `rhs_expression`: o lado direito, com a derivada mais alta isolada, ex. `"r * P * (1 - P / K)"`. Em segunda ordem, a velocidade de x se chama `x_dot`
- `second`: em um sistema, a outra função e o lado direito dela
- `analytic_closed_form`: a solução exata, com o valor inicial escrito como `P0`. Existe para as famílias linear, de duas raízes, logística e de Gompertz (`closed_form`); nas demais, é nula. A de segunda ordem é achada no cliente (`engine/secondOrder.ts`)
- `isolated_latex`: a equação com a derivada isolada, quando ela não foi escrita assim. A conta é feita sobre a AST (`_isolate`), para a tela mostrar os termos como a pessoa os escreveu; só com a derivada dentro de um parêntese ela passa pelo SymPy (`_solve`)
- `detected_parameters`: cada constante com valor didático (`r` 0,5; `K` 100; `h` 5; `a` 0,3; um valor inicial, 10; as demais, 1), mínimo, máximo e passo do controle

`POST /math/step` lê os passos de uma resolução, com integrais, diferenciais e várias igualdades (`step_parser.py`, sobre o mesmo leitor).

O SymPy só desfaz parênteses depois de `_is_expandable`, que estima o trabalho. Uma equação de poucos caracteres pode pedir milhões de parcelas. Além disso, ele roda em outro processo, com tempo e memória máximos: nenhuma rota chama `parse_equation` direto, e sim `read_latex` ou `math_processes.run` (`app/services/math_process.py`).

## 4. Golden Tests Obrigatórios
- Logística clássica (r=0.5, K=100, P0=10, t in [0, 20], dt=0.1):
  - `P(0) = 10`
  - Erro máximo RK4 vs analítica < 1e-4
  - Erro máximo Euler > Erro máximo RK4 (verifica ordem de convergência)
  - Ponto de inflexão detectado em `P = 50` com `dP/dt = 12.5`
- Instabilidade didática de Euler: com `dt = 4.5` e `r = 0.5`, Euler oscila/diverge enquanto RK4 com passo menor permanece estável.
- Segurança do parser: entradas como `__import__('os').system('ls')` ou strings com 2000 caracteres retornam HTTP 422 sem executar código.
