"""add manual and last GNSS location to devices

Revision ID: 00024
Revises: 00023
Create Date: 2026-12-30
"""

from alembic import op
import sqlalchemy as sa


revision = "00024"
down_revision = "00023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # No backfill: measurements is too large to scan, the next fix fills the position.
    op.add_column("devices", sa.Column("manual_lat", sa.Float(), nullable=True))
    op.add_column("devices", sa.Column("manual_lon", sa.Float(), nullable=True))
    op.add_column("devices", sa.Column("gps_lat", sa.Float(), nullable=True))
    op.add_column("devices", sa.Column("gps_lon", sa.Float(), nullable=True))
    op.add_column("devices", sa.Column("gps_alt", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("devices", "gps_alt")
    op.drop_column("devices", "gps_lon")
    op.drop_column("devices", "gps_lat")
    op.drop_column("devices", "manual_lon")
    op.drop_column("devices", "manual_lat")
