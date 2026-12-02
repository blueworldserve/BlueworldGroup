"""add db_backups and backup_settings (superuser database admin + scheduled backups)

Revision ID: a1c4e8b27f93
Revises: f6c0d8e31a75
Create Date: 2026-12-02 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a1c4e8b27f93'
down_revision: Union[str, None] = 'f6c0d8e31a75'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'backup_settings',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('interval_days', sa.Integer(), nullable=False, server_default='14'),
        sa.Column('recipients', sa.JSON(), nullable=False, server_default='[]'),
        sa.Column('last_attempt_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('last_success_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('last_status', sa.String(length=16), nullable=True),
        sa.Column('last_error', sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_table(
        'db_backups',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('trigger', sa.String(length=16), nullable=False),
        sa.Column('created_by', sa.String(), nullable=True),
        sa.Column('filename', sa.String(), nullable=False),
        sa.Column('size_bytes', sa.BigInteger(), nullable=False),
        sa.Column('sha256', sa.String(length=64), nullable=False),
        sa.Column('table_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('row_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('asset_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('encrypted', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('emailed', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('email_error', sa.Text(), nullable=True),
        sa.Column('stored', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('storage_path', sa.String(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_db_backups_created_at'), 'db_backups', ['created_at'], unique=False)
    # The one settings row every backup reads. Recipients start empty: the superuser adds them in the CMS.
    op.execute("INSERT INTO backup_settings (id, enabled, interval_days, recipients) VALUES (1, true, 14, '[]')")


def downgrade() -> None:
    op.drop_index(op.f('ix_db_backups_created_at'), table_name='db_backups')
    op.drop_table('db_backups')
    op.drop_table('backup_settings')
