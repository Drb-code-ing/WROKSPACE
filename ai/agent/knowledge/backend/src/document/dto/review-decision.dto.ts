import { IsOptional, IsString } from 'class-validator';
// import { Type } from 'class-transformer';

export class ReviewDecisionDto {
  @IsOptional()
  @IsString()
  reviewComment?: string;
}
