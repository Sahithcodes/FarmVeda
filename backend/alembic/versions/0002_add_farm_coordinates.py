"""Add latitude and longitude to farms table.

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-19
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing_columns = [col["name"] for col in insp.get_columns("farms")]

    if "latitude" not in existing_columns:
        op.add_column("farms", sa.Column("latitude", sa.Float(), nullable=True))
    if "longitude" not in existing_columns:
        op.add_column("farms", sa.Column("longitude", sa.Float(), nullable=True))


def downgrade():
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing_columns = [col["name"] for col in insp.get_columns("farms")]

    if "longitude" in existing_columns:
        op.drop_column("farms", "longitude")
    if "latitude" in existing_columns:
        op.drop_column("farms", "latitude")

