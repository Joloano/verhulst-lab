---
name: fastapi-backend
description: Use ao criar ou alterar endpoints, modelos, migrações, autenticação, autorização ou storage.
---
# Backend FastAPI
Leia antes: `docs/knowledge/02-backend-api-and-db.md`.

1. Rotas em `app/api/`, regra de negócio em `app/services/` (mypy strict), modelos em `app/db/`.
2. Toda mudança de modelo vem com migração Alembic testada em `upgrade` e `downgrade`.
3. Autorização em dependências reutilizáveis: membro da turma, professor dono, autor. Não membro recebe 403.
4. Conteúdo `PRIVATE` só é visível para o autor e o professor da turma, incluindo anexos e comentários.
5. Uploads: magic bytes, limite de tamanho durante a leitura e nome UUID no storage.
6. Todo endpoint tem teste do caso feliz e do acesso negado.

Pronto quando: ruff, mypy e pytest passam sem avisos críticos.
