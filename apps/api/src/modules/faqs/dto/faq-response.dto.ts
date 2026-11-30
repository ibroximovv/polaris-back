import { ApiProperty } from '@nestjs/swagger';
import type { Faq } from '@nestjs-template/types';

export class FaqDto implements Faq {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() question!: string;
  @ApiProperty({ description: 'Markdown' }) answer!: string;
  @ApiProperty() position!: number;
  @ApiProperty() is_published!: boolean;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}
