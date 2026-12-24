"""percursos de aulas

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels = None
depends_on = None

KEY = "pk_activity_responses"
TABLE = "activity_responses"


def upgrade() -> None:
    # As aulas que já existiam são o percurso da equação logística.
    op.execute("ALTER TABLE classrooms ALTER COLUMN released_lessons DROP DEFAULT")
    op.execute(
        "ALTER TABLE classrooms ALTER COLUMN released_lessons TYPE jsonb "
        "USING jsonb_build_object('logistica', released_lessons)"
    )
    op.alter_column("classrooms", "released_lessons", server_default='{"logistica": 1}')

    path = sa.Column("path", sa.String(20), nullable=False, server_default="logistica")
    op.add_column(TABLE, path)
    op.alter_column(TABLE, "path", server_default=None)
    op.drop_constraint(KEY, TABLE)
    op.create_primary_key(KEY, TABLE, ["classroom_id", "user_id", "path", "lesson", "step"])


def downgrade() -> None:
    op.execute("DELETE FROM activity_responses WHERE path <> 'logistica'")
    op.drop_constraint(KEY, TABLE)
    op.drop_column(TABLE, "path")
    op.create_primary_key(KEY, TABLE, ["classroom_id", "user_id", "lesson", "step"])

    op.execute("ALTER TABLE classrooms ALTER COLUMN released_lessons DROP DEFAULT")
    op.execute(
        "ALTER TABLE classrooms ALTER COLUMN released_lessons TYPE integer "
        "USING coalesce((released_lessons->>'logistica')::integer, 0)"
    )
    op.alter_column("classrooms", "released_lessons", server_default="1")
