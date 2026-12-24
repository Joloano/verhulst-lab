"""data da devolutiva e da leitura dela

Revision ID: 0017
Revises: 0016
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("notebooks", sa.Column("feedback_at", sa.DateTime(timezone=True)))
    op.add_column("notebooks", sa.Column("feedback_seen_at", sa.DateTime(timezone=True)))
    # Nada avisava o autor até aqui: as devolutivas que já existem aparecem como novas.
    op.execute("UPDATE notebooks SET feedback_at = clock_timestamp() WHERE feedback <> ''")


def downgrade() -> None:
    op.drop_column("notebooks", "feedback_seen_at")
    op.drop_column("notebooks", "feedback_at")
