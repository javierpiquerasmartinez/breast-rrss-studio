import { z } from 'zod';

export interface ContextDocumentSummary {
  name: string;
  title: string;
  updated_at: string;
  size: number;
}

export interface ContextDocument extends ContextDocumentSummary {
  content: string;
}

export const UpdateContextDocumentInputSchema = z.object({
  content: z.string(),
});

export type UpdateContextDocumentInput = z.infer<typeof UpdateContextDocumentInputSchema>;
