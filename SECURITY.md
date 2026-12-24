# Segurança

## Relatar uma falha

Use **Security > Report a vulnerability** neste repositório. O relato fica privado. Não abra uma issue pública nem inclua dados reais de alunos.

Informe o que é possível fazer, os passos para reproduzir e a versão testada.

## O que o sistema protege

| Ameaça | Proteção |
| --- | --- |
| Roubo de sessão por script | Token de renovação em cookie HttpOnly e SameSite=Strict; token de acesso só na memória, por 15 minutos |
| Uso de um token copiado | Troca a cada uso; o reuso encerra a sessão e invalida os acessos emitidos |
| Adivinhação de senha | Argon2, recusa de senhas óbvias e limites por IP, por conta e pela combinação dos dois |
| Abuso da recuperação de senha | Link de uso único por 30 minutos, guardado só como hash; mesma resposta exista a conta ou não; limites por IP e por conta |
| Falso professor | `PROFESSOR_SIGNUP_CODE`, obrigatório em produção |
| Tomada da conta de um aluno | O professor só altera contas que criou; matrícula existente não revela o dono |
| Leitura de dúvidas alheias | Só o aluno e o professor da turma abrem a conversa; colegas recebem 403 |
| Acesso a outra turma | Regras centralizadas em `app/services/access.py`, com testes para não membros |
| Código em fórmulas | Parser próprio com lista de permissões e limites; sem `eval`, `exec` ou `new Function` |
| Arquivo malicioso | Tipo conferido pelo conteúdo, limite de tamanho e resolução, nome aleatório no disco |
| Localização em fotos | Metadados removidos no envio |
| Script injetado na página | CSP sem `unsafe-inline` nem `unsafe-eval` para scripts |
| Sobrecarga | Limites de corpo, de envios e de cálculos |
| Dados pessoais nos registros | Só identificadores internos e IP, sem nomes, buscas nem tokens; até 50 MB por serviço |

## O que fica no navegador

| O quê | Até quando |
| --- | --- |
| Cookie da sessão, que os scripts não leem | Sair da conta ou 14 dias depois de entrar |
| Aviso de que há uma sessão e a turma escolhida | Sair da conta; a turma, até escolher outra |
| O que ainda não chegou ao servidor, do Estúdio e do caderno | O servidor confirmar que guardou |

Ao sair da conta, o sistema envia o que falta e só então apaga a cópia. Sem rede, ela fica para não perder o trabalho: a tela só a mostra à mesma pessoa, mas quem usa o mesmo perfil do navegador pode lê-la nos arquivos dele. Em um computador compartilhado, saia da conta com a rede funcionando ou use uma janela anônima.

## Limites conhecidos

- Em produção, os limites de tentativas ficam no PostgreSQL. Se ele não responder, cada processo passa a contar sozinho.
- Os limites por IP dependem de o proxy com HTTPS informar o IP de quem acessa, como explica o README. Sem isso, todos contam como uma só pessoa.
- O e-mail da conta não é confirmado no cadastro. Quem errar o próprio endereço pode entregar a recuperação a outra pessoa. Ela também receberia os avisos, que trazem só o nome da turma e o da rodada.
- O SIAPE e a matrícula são conferidos só no formato.
- As aulas são formativas: a correção acontece no navegador, e um aluno pode ver as respostas no código. Não as use como avaliação.
- As cópias de segurança não são cifradas: quem tem o arquivo lê os dados da turma. O README explica como guardá-las cifradas fora do servidor.
- Restaurar uma cópia traz de volta o que foi excluído depois dela, como contas e envios, e as senhas antigas.
- PDFs não passam por antivírus. Eles são exibidos por um leitor que não executa scripts.
- Com `OCR_PROVIDER=gemini`, os recortes são enviados ao Google. Avise a turma. Com uma chave gratuita, eles podem ser lidos por pessoas e usados para melhorar os produtos do Google ([termos](https://ai.google.dev/gemini-api/terms)).

## Alertas aceitos

- `CVE-2026-137940`, no Pillow: exige um TIFF e operações do `ImageMath`. O sistema não usa esse módulo e só decodifica PNG, JPEG e WebP. Será removido quando houver correção.
