"""career_application_files: storage_id (Cloudinary) and optional data

Revision ID: f6c0d8e31a75
Revises: e5b9c7d20a14
Create Date: 2026-12-02 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f6c0d8e31a75'
down_revision: Union[str, None] = 'e5b9c7d20a14'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('career_application_files', sa.Column('storage_id', sa.String(), nullable=True))
    op.alter_column('career_application_files', 'data', existing_type=sa.LargeBinary(), nullable=True)


def downgrade() -> None:
    # Rows whose file only exists in Cloudinary would have no bytes here, so they are removed.
    op.execute("DELETE FROM career_application_files WHERE data IS NULL")
    op.alter_column('career_application_files', 'data', existing_type=sa.LargeBinary(), nullable=False)
    op.drop_column('career_application_files', 'storage_id')
