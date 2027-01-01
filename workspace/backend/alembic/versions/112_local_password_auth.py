# -*- coding: utf-8 -*-
"""Local email+password accounts: users.password_hash.

Revision ID: 112
Revises: 111
Create Date: 2027-01-01

Self-hosted deployments often cannot reach Google (workspace sessions were
built for exactly that), and the hosted email+password account service is not
part of this repository. This adds the one column the open-source backend
needs to own accounts itself:

  - `users.password_hash` — scrypt hash (`scrypt$N$r$p$salt$hash`,
    app/local_auth.py). POST /v1/auth/register sets it; POST /v1/auth/login
    verifies it and mints a workspace session JWT.

Additive only, nullable: provider-identity users (Google/Apple) keep working
untouched. A row with a provider uid refuses to set a password, so a local
password can never take over a provider-owned account.
"""

from alembic import op
import sqlalchemy as sa


revision = "112"
down_revision = "111"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("password_hash", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "password_hash")
