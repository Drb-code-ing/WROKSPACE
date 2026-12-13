import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

export enum ReviewResult {
  Approved = 1,
  Rejected = 2,
}

@Entity('kh_document_review')
export class DocumentReviewEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Column({
    name: 'document_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  documentId: string;

  @Column({
    name: 'reviewer_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  reviewerId?: string | null;

  @Column({ name: 'reviewer_name', type: 'varchar', nullable: true })
  reviewerName?: string | null;

  @Column({ name: 'review_result', type: 'smallint', nullable: true })
  reviewResult?: ReviewResult | null;

  @Column({ name: 'review_comment', type: 'varchar', nullable: true })
  reviewComment?: string | null;

  @Column({ name: 'before_status', type: 'smallint' })
  beforeStatus: number;

  @Column({ name: 'reviewed_at', type: 'timestamp', nullable: true })
  reviewedAt?: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
