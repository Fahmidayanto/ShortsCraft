"""001_core_pipeline_and_user_storage

Revision ID: 001_core_pipeline
Revises: 
Create Date: 2026-09-12 00:00:00.000000

Professional migration creating tables for:
- user_preferences (1:1 with users)
- user_api_keys (1:N with users, encrypted BYOK storage)
- jobs (video processing pipeline jobs)
- clips (rendered clips linked to jobs)
- job_logs (real-time job console logs)
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '001_core_pipeline'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. user_preferences
    op.create_table(
        'user_preferences',
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('sidebar_collapsed', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('theme', sa.String(length=20), nullable=False, server_default='dark'),
        sa.Column('hook_prefs', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('watermark_settings', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('editor_settings', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('onboarding_completed', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
    )

    # 2. user_api_keys
    op.create_table(
        'user_api_keys',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('provider', sa.String(length=50), nullable=False),
        sa.Column('key_encrypted', sa.Text(), nullable=False),
        sa.Column('base_url', sa.Text(), nullable=True),
        sa.Column('model_name', sa.String(length=100), nullable=True),
        sa.Column('extra_config', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.UniqueConstraint('user_id', 'provider', name='uq_user_provider_key'),
    )
    op.create_index('ix_user_api_keys_user_id', 'user_api_keys', ['user_id'])
    op.create_index('ix_user_api_keys_user_provider', 'user_api_keys', ['user_id', 'provider'])

    # 3. jobs
    op.create_table(
        'jobs',
        sa.Column('id', sa.String(length=64), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('status', sa.String(length=30), nullable=False, server_default='queued'),
        sa.Column('progress', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('source_type', sa.String(length=20), nullable=False, server_default='url'),
        sa.Column('source_url', sa.Text(), nullable=True),
        sa.Column('source_file_path', sa.Text(), nullable=True),
        sa.Column('options', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('cost_analysis', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('minio_bucket', sa.String(length=100), nullable=True, server_default='shortscraft'),
        sa.Column('minio_base_prefix', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_jobs_user_id', 'jobs', ['user_id'])
    op.create_index('ix_jobs_status', 'jobs', ['status'])
    op.create_index('ix_jobs_created_at', 'jobs', ['created_at'])
    op.create_index('ix_jobs_user_status_created', 'jobs', ['user_id', 'status', 'created_at'])

    # 4. clips
    op.create_table(
        'clips',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('job_id', sa.String(length=64), sa.ForeignKey('jobs.id', ondelete='CASCADE'), nullable=False),
        sa.Column('clip_index', sa.Integer(), nullable=False),
        sa.Column('title', sa.Text(), nullable=True),
        sa.Column('start_time', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('end_time', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('duration', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('hook_text', sa.Text(), nullable=True),
        sa.Column('virality_score', sa.Integer(), nullable=True),
        sa.Column('media_url', sa.Text(), nullable=True),
        sa.Column('thumbnail_url', sa.Text(), nullable=True),
        sa.Column('minio_s3_key', sa.Text(), nullable=True),
        sa.Column('metadata_payload', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.UniqueConstraint('job_id', 'clip_index', name='uq_job_clip_index'),
    )
    op.create_index('ix_clips_job_id', 'clips', ['job_id'])
    op.create_index('ix_clips_job_index', 'clips', ['job_id', 'clip_index'])

    # 5. job_logs
    op.create_table(
        'job_logs',
        sa.Column('id', sa.BigInteger(), autoincrement=True, primary_key=True),
        sa.Column('job_id', sa.String(length=64), sa.ForeignKey('jobs.id', ondelete='CASCADE'), nullable=False),
        sa.Column('level', sa.String(length=10), nullable=False, server_default='info'),
        sa.Column('message', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
    )
    op.create_index('ix_job_logs_job_id', 'job_logs', ['job_id'])
    op.create_index('ix_job_logs_created_at', 'job_logs', ['created_at'])
    op.create_index('ix_job_logs_job_created', 'job_logs', ['job_id', 'created_at'])


def downgrade() -> None:
    op.drop_table('job_logs')
    op.drop_table('clips')
    op.drop_table('jobs')
    op.drop_table('user_api_keys')
    op.drop_table('user_preferences')

