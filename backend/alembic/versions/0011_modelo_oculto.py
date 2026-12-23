"""modelo oculto

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # O que já foi publicado continua como a turma o viu; só os novos nascem ocultos.
    op.add_column(
        "exercises",
        sa.Column("shares_model", sa.Boolean(), server_default=sa.true(), nullable=False),
    )
    op.alter_column("exercises", "shares_model", server_default=sa.false())


def downgrade() -> None:
    op.drop_column("exercises", "shares_model")
