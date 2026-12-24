"""sistema de equações

Revision ID: 0020
Revises: 0019
"""

from alembic import op

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE equation_type ADD VALUE 'SYSTEM' BEFORE 'PDE'")


def downgrade() -> None:
    # O PostgreSQL não remove valores de um enum: o tipo é refeito sem ele.
    op.execute("DELETE FROM saved_graphs WHERE equation_type = 'SYSTEM'")
    op.execute("ALTER TYPE equation_type RENAME TO equation_type_old")
    op.execute("CREATE TYPE equation_type AS ENUM ('ODE_1ST', 'ODE_2ND', 'EXPLICIT_FN', 'PDE')")
    op.execute(
        "ALTER TABLE saved_graphs ALTER COLUMN equation_type "
        "TYPE equation_type USING equation_type::text::equation_type"
    )
    op.execute("DROP TYPE equation_type_old")
