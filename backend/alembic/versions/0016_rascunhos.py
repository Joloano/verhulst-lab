"""rascunhos do Estúdio

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "drafts",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "classroom_id",
            sa.Uuid(),
            sa.ForeignKey("classrooms.id", ondelete="CASCADE"),
            primary_key=True,
            index=True,
        ),
        sa.Column("slot", sa.String(50), primary_key=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.clock_timestamp(),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_table("drafts")
