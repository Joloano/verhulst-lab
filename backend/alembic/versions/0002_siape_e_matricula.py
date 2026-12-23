"""siape e matricula

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Fica nulo nas contas antigas, que seguem entrando por e-mail até informarem o número.
    op.add_column("users", sa.Column("registration", sa.String(20), nullable=True))
    op.create_unique_constraint(op.f("uq_users_registration"), "users", ["registration"])
    op.alter_column("users", "email", existing_type=sa.String(254), nullable=True)
    op.add_column("users", sa.Column("created_by_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_users_created_by_id_users"),
        "users",
        "users",
        ["created_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "users",
        sa.Column("must_change_password", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column(
        "users", sa.Column("token_version", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "deleted_at")
    op.drop_column("users", "token_version")
    op.drop_column("users", "must_change_password")
    op.drop_constraint(op.f("fk_users_created_by_id_users"), "users", type_="foreignkey")
    op.drop_column("users", "created_by_id")
    # O esquema anterior exige e-mail; o domínio .invalid nunca recebe mensagens.
    op.execute("UPDATE users SET email = id || '@sem-email.invalid' WHERE email IS NULL")
    op.alter_column("users", "email", existing_type=sa.String(254), nullable=False)
    op.drop_constraint(op.f("uq_users_registration"), "users", type_="unique")
    op.drop_column("users", "registration")
