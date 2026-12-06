import { type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { badRequest } from './errors';

/** Validates and parses a request part with a shared Zod schema. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw badRequest(
        'validation_failed',
        'Some fields are invalid',
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    return result.data;
  }
}

export const zod = <S extends z.ZodType>(schema: S) => new ZodPipe(schema);
