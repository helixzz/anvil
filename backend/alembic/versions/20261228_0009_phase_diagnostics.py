"""add per-phase diagnostics columns to run_phases

Revision ID: 20261228_0009
Revises: 20261009_0008
Create Date: 2026-12-28
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "20261228_0009"
down_revision = "20261009_0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("run_phases", sa.Column("status", sa.String(length=32), nullable=True))
    op.add_column("run_phases", sa.Column("exit_code", sa.Integer(), nullable=True))
    op.add_column("run_phases", sa.Column("error_message", sa.Text(), nullable=True))
    op.add_column("run_phases", sa.Column("stderr", sa.Text(), nullable=True))
    op.execute("UPDATE run_phases SET status = 'complete' WHERE finished_at IS NOT NULL")


def downgrade() -> None:
    op.drop_column("run_phases", "stderr")
    op.drop_column("run_phases", "error_message")
    op.drop_column("run_phases", "exit_code")
    op.drop_column("run_phases", "status")
