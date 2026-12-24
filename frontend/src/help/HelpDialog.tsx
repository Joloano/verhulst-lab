import type { Role } from "../api/classrooms";
import { Dialog } from "../ui/Dialog";

interface Task {
  title: string;
  steps: string;
}

const LEARN: Task = {
  title: "Aprender com as aulas",
  steps:
    "Na aba Aulas, escolha um percurso e responda uma etapa por vez. Errar faz parte: cada resposta traz um retorno, e há dicas. O que você descobre fica anotado no quadro ao lado.",
};

const ASK: Task = {
  title: "Tirar uma dúvida",
  steps:
    "Na aba Dúvidas, escreva ao professor; só vocês dois veem a conversa. Em um exercício do Mural, o botão Tirar dúvida já cita qual é.",
};

const ANSWER: Task = {
  title: "Responder dúvidas",
  steps:
    "O número na aba Dúvidas mostra as mensagens novas. Quem espera resposta aparece primeiro, e cada conversa é particular.",
};

const ROUND_STUDENT: Task = {
  title: "Participar de uma rodada",
  steps:
    "Na aba Rodadas, resolva cada problema até o prazo. Os colegas só veem a sua solução depois dele. Aí, clique em Apresentar e avance um passo por vez com as setas do teclado.",
};

const WRITE_PAPER: Task = {
  title: "Escrever um trabalho",
  steps:
    "Na aba Caderno, comece um trabalho e siga o roteiro de cada parte. Em Desenvolvimento, traga uma solução que você publicou; em Referências, use a bibliografia do projeto; em Autoria, registre coautores e orientação. Baixe em PDF ou LaTeX.",
};

const ROUND_TEACHER: Task = {
  title: "Conduzir uma rodada",
  steps:
    "Na aba Rodadas, crie a rodada com a teoria em foco, o prazo e o encontro, e adicione os problemas. Você acompanha quem já entregou; terminado o prazo, as soluções abrem juntas para apresentação.",
};

const TEACH: Task = {
  title: "Conduzir as aulas",
  steps:
    "Na aba Aulas, escolha um percurso, prepare a aula, com roteiro e respostas, e abra para a turma. Depois, veja em Como a turma está pensando os erros mais comuns e as previsões, com nomes ocultos para projetar.",
};

const NOTICES: Task = {
  title: "Receber avisos por e-mail",
  steps:
    "Em Minha conta, na aba Avisos, escolha o que quer receber: rodada nova, prazo perto do fim, dúvida respondida e devolutiva no caderno.",
};

const COMMON: readonly Task[] = [
  {
    title: "Transformar uma equação do PDF em gráfico",
    steps:
      "No Mural, abra o anexo e clique em Recortar equação. Arraste um retângulo sobre a fórmula, confira a leitura e salve.",
  },
  {
    title: "Resolver e publicar",
    steps:
      "No exercício, clique em Resolver no Estúdio. Ajuste os parâmetros, monte os passos e clique em Publicar no mural.",
  },
  {
    title: "Corrigir ou apagar o que publiquei",
    steps:
      "No Mural, abra a publicação e clique em Corrigir ou em Excluir. Em uma rodada, vale uma entrega por problema: até o prazo, corrija ou retire a sua na aba Rodadas. Depois, ela não muda mais.",
  },
  {
    title: "Escrever à mão e conferir os passos",
    steps:
      "No Estúdio, clique em Escrever conta à mão, escreva com dedo, caneta ou mouse e confira a leitura. Conferir testa uma conta contra a equação: a separação das variáveis, uma integral, uma relação como ln P = rt + C ou a solução, que também aparece no gráfico. Conferir todos os passos mostra onde a resolução deixa de valer.",
  },
  {
    title: "Estudar um sistema de duas equações",
    steps:
      "No Estúdio, clique em Segunda equação ou escolha um modelo em Sistemas de duas equações. Evolução mostra as duas funções no tempo; Plano de Fase, uma contra a outra, com as setas e o tipo de cada equilíbrio. Conferir aceita os equilíbrios e a relação que não muda ao longo da órbita.",
  },
  {
    title: "Usar uma força que liga e desliga",
    steps:
      "Digite degrau(t - 2), que vale 0 antes de t = 2 e 1 depois. A diferença entre dois degraus é uma força que só atua entre os dois instantes. O modelo Carga que chega e sai é um exemplo.",
  },
  {
    title: "Reaproveitar um gráfico",
    steps: "Na Biblioteca de Gráficos, filtre por exercício ou autor e clique em Abrir no Estúdio.",
  },
];

const LISTEN: Task = {
  title: "Usar com leitor de tela",
  steps:
    "As fórmulas são lidas em português, como “derivada de P em relação a t igual a r P”. No campo de conta, as setas percorrem a fórmula e dizem por onde o cursor passa. Uma letra só é anunciada como maiúscula se a minúscula também aparece na fórmula.",
};

const WRITE: Task = {
  title: "Criar um exercício",
  steps:
    "No Mural, clique em Novo exercício. O enunciado já aparece formatado enquanto você escreve; use Inserir conta ou Conta à mão para as fórmulas, e clique em uma delas para mudá-la.",
};

const PROFESSOR: Task = {
  title: "Trazer a turma",
  steps:
    "Na aba Turma, cadastre cada um pela matrícula e entregue a senha provisória. Ou envie o código EDO ao lado do nome da turma, para eles entrarem sozinhos. Se o código vazar, troque-o ali mesmo.",
};

const ARCHIVE: Task = {
  title: "Encerrar o semestre",
  steps:
    "Na aba Turma, clique em Arquivar: a turma sai da lista principal e fica só para leitura, para você e para os alunos. Dá para reabrir quando quiser.",
};

const SHORTCUTS = [
  ["S", "Recortar equação, com um documento aberto"],
  ["Esc", "Voltar uma etapa: recorte, painel, documento"],
  ["← →", "Trocar de aba, com o foco nas abas"],
] as const;

export function HelpDialog({ role, onClose }: { role: Role; onClose: () => void }) {
  const tasks = role === "PROFESSOR" ? [ROUND_TEACHER, TEACH, PROFESSOR, WRITE, ANSWER, ARCHIVE, ...COMMON, LISTEN] : [LEARN, ROUND_STUDENT, WRITE_PAPER, ASK, ...COMMON, NOTICES, LISTEN];
  return (
    <Dialog title="Como fazer" onClose={onClose}>
      <dl className="space-y-3 text-sm">
        {tasks.map(({ title, steps }) => (
          <div key={title}>
            <dt className="font-medium">{title}</dt>
            <dd className="text-muted">{steps}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-5 border-t border-border pt-3 text-sm font-medium">Atalhos</h3>
      <table className="mt-1 w-full text-sm">
        <tbody>
          {SHORTCUTS.map(([key, action]) => (
            <tr key={key}>
              <th scope="row" className="num w-16 py-1 text-left font-medium">
                {key}
              </th>
              <td className="py-1 text-muted">{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
