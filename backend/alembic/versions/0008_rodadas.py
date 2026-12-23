"""rodadas

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rounds",
        sa.Column("classroom_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("focus", sa.String(300), nullable=False),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=False),
        sa.Column("meeting_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("meeting_place", sa.String(300), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["classroom_id"],
            ["classrooms.id"],
            name=op.f("fk_rounds_classroom_id_classrooms"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_rounds")),
    )
    op.create_index(op.f("ix_rounds_classroom_id"), "rounds", ["classroom_id"])
    op.add_column("exercises", sa.Column("round_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_exercises_round_id_rounds"),
        "exercises",
        "rounds",
        ["round_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(op.f("ix_exercises_round_id"), "exercises", ["round_id"])
    op.add_column(
        "submissions", sa.Column("theory_md", sa.Text(), server_default="", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("submissions", "theory_md")
    op.drop_index(op.f("ix_exercises_round_id"), "exercises")
    op.drop_constraint(op.f("fk_exercises_round_id_rounds"), "exercises", type_="foreignkey")
    op.drop_column("exercises", "round_id")
    op.drop_table("rounds")
