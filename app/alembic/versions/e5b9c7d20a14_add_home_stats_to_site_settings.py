"""site_settings: founded_year and staff_count for the home page stats

Revision ID: e5b9c7d20a14
Revises: d4a8e6b13f20
Create Date: 2026-12-01 11:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e5b9c7d20a14'
down_revision: Union[str, None] = 'd4a8e6b13f20'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('site_settings', sa.Column('founded_year', sa.String(), nullable=True))
    op.add_column('site_settings', sa.Column('staff_count', sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column('site_settings', 'staff_count')
    op.drop_column('site_settings', 'founded_year')
