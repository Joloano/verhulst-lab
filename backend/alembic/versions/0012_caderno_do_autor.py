"""caderno do autor

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels = None
depends_on = None

FK = "fk_notebooks_classroom_id_classrooms"


def upgrade() -> None:
    op.alter_column("notebooks", "classroom_id", nullable=True)
    op.drop_constraint(op.f(FK), "notebooks", type_="foreignkey")
    op.create_foreign_key(
        op.f(FK), "notebooks", "classrooms", ["classroom_id"], ["id"], ondelete="SET NULL"
    )
    op.create_table(
        "notebook_images",
        sa.Column("notebook_id", sa.Uuid(), nullable=False),
        sa.Column("graph_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["notebook_id"],
            ["notebooks.id"],
            name=op.f("fk_notebook_images_notebook_id_notebooks"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("notebook_id", "graph_id", name=op.f("pk_notebook_images")),
    )
    op.create_index(op.f("ix_notebook_images_storage_key"), "notebook_images", ["storage_key"])
    # As figuras já escolhidas passam a ter a própria referência ao arquivo.
    op.execute("""
        INSERT INTO notebook_images (notebook_id, graph_id, title, storage_key)
        SELECT DISTINCT n.id, g.id, g.title, g.snapshot_storage_key
        FROM notebooks n
        CROSS JOIN LATERAL jsonb_array_elements(n.content -> 'figures') AS figure
        JOIN saved_graphs g
          ON g.id = (figure ->> 'graph_id')::uuid AND g.author_id = n.author_id
    """)


def downgrade() -> None:
    op.drop_table("notebook_images")
    op.drop_constraint(op.f(FK), "notebooks", type_="foreignkey")
    op.create_foreign_key(
        op.f(FK), "notebooks", "classrooms", ["classroom_id"], ["id"], ondelete="CASCADE"
    )
    # Falha se houver caderno sem turma: apagá-lo é decisão de quem administra.
    op.alter_column("notebooks", "classroom_id", nullable=False)
